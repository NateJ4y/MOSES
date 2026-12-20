import { NextResponse } from 'next/server';
import { dbRequest, getAuthUserEmail, isSameOriginRequest, requirePlatformAdmin } from '@/lib/db/server';

export const dynamic = 'force-dynamic';

const PAGE_SIZE = 15;
const uuid = /^[a-f\d]{8}-(?:[a-f\d]{4}-){3}[a-f\d]{12}$/i;
interface Workspace { id: string; name: string; owner_id: string; personal_user_id: string; updated_at: string }
interface Member { workspace_id: string; user_id: string; role: string; status: string }
interface Approval { workspace_id: string; user_id: string; decided_at: string | null }

const reply = (data: unknown, status = 200) => NextResponse.json(data, {
  status, headers: { 'Cache-Control': 'private, no-store' },
});

export async function GET(request: Request) {
  try {
    const auth = await requirePlatformAdmin();
    if (!auth.user) return reply({ error: auth.error }, auth.status);
    const params = new URL(request.url).searchParams;
    const search = (params.get('name') ?? '').trim();
    const after = params.get('after');
    if (search.length > 120 || /[\u0000-\u001f]/.test(search) || (after !== null && !uuid.test(after))) {
      return reply({ error: 'Invalid workspace search.' }, 400);
    }
    const scope = new URLSearchParams({
      select: 'id,name,owner_id,personal_user_id,updated_at',
      personal_user_id: 'not.is.null', order: 'id.asc', limit: String(PAGE_SIZE + 1),
    });
    // A literal substring, not a user-supplied pattern or a logical filter.
    if (search) scope.set('name', 'imatch.' + search.replace(/[.*+?^$\u007b\u007d()|[\]\\]/g, '\\$&'));
    if (after) scope.set('id', 'gt.' + after);
    const candidates: Workspace[] = await dbRequest('workspaces?' + scope);
    if (!Array.isArray(candidates)) throw new Error('Incomplete workspace list');
    const rows = candidates.slice(0, PAGE_SIZE);
    if (!rows.length) return reply({ workspaces: [], nextCursor: null });

    const matchedIds = 'in.(' + rows.map(w => w.id).join(',') + ')';
    const [members, approvals]: [Member[], Approval[]] = await Promise.all([
      dbRequest('workspace_members?' + new URLSearchParams({ select: 'workspace_id,user_id,role,status', workspace_id: matchedIds, role: 'eq.owner' })),
      dbRequest('workspace_requests?' + new URLSearchParams({ select: 'workspace_id,user_id,decided_at', workspace_id: matchedIds, status: 'eq.approved' })),
    ]);
    if (!Array.isArray(members) || !Array.isArray(approvals)) throw new Error('Incomplete access details');
    const workspaces = await Promise.all(rows.map(async w => {
      const membership = members.find(m => m.workspace_id === w.id && m.user_id === w.personal_user_id && m.role === 'owner');
      const approved = approvals.find(a => a.workspace_id === w.id && a.user_id === w.personal_user_id);
      return {
        id: w.id, name: w.name, version: w.updated_at, ownerEmail: await getAuthUserEmail(w.personal_user_id),
        access: w.owner_id === w.personal_user_id && membership ? membership.status : 'check',
        approvedAt: approved?.decided_at ?? null,
      };
    }));
    return reply({ workspaces, nextCursor: candidates.length > PAGE_SIZE ? rows[rows.length - 1].id : null });
  } catch {
    return reply({ error: 'Could not load private workspaces.' }, 503);
  }
}

const timestamp = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,6})?(?:Z|[+-]\d{2}:\d{2})$/;

export async function PATCH(request: Request) {
  if (!isSameOriginRequest(request)) return reply({ error: 'Cross-origin request rejected.' }, 403);
  try {
    const auth = await requirePlatformAdmin();
    if (!auth.user) return reply({ error: auth.error }, auth.status);
    const body = await request.json().catch(() => null);
    const { id, version } = body ?? {};
    const name = typeof body?.name === 'string' ? body.name.trim() : '';
    if (typeof id !== 'string' || !uuid.test(id) || typeof version !== 'string' ||
        !timestamp.test(version) || !Number.isFinite(Date.parse(version)) ||
        !name || name.length > 120 || /[\u0000-\u001f\u007f]/.test(name)) {
      return reply({ error: 'Enter a workspace name between 1 and 120 characters and use a current workspace version.' }, 400);
    }

    const scope = new URLSearchParams({ select: 'id,name,updated_at', id: 'eq.' + id, personal_user_id: 'not.is.null' });
    const versioned = new URLSearchParams(scope);
    versioned.set('updated_at', 'eq.' + version);
    const rows = await dbRequest('workspaces?' + versioned, {
      method: 'PATCH', headers: { Prefer: 'return=representation' }, body: JSON.stringify({ name }),
    });
    if (!Array.isArray(rows)) throw new Error('Unconfirmed workspace update');
    if (rows.length === 0) {
      const latest = (await dbRequest('workspaces?' + scope))?.[0];
      return reply({
        error: latest ? 'This workspace changed after you opened it. Review its current name before saving.' : 'This private workspace is no longer available.',
        latest: latest ? { name: latest.name, version: latest.updated_at } : null,
      }, latest ? 409 : 404);
    }
    const row = rows[0];
    if (rows.length !== 1 || row.id !== id.toLowerCase() || row.name !== name ||
        typeof row.updated_at !== 'string' || !timestamp.test(row.updated_at) || row.updated_at === version) {
      throw new Error('Unconfirmed workspace update');
    }
    return reply({ workspace: { id: row.id, name: row.name, version: row.updated_at } });
  } catch {
    return reply({ error: 'Could not confirm the rename. Your draft is still open. Refresh the directory before trying again.' }, 503);
  }
}

import { NextResponse } from 'next/server';
import { validCreators } from '../../../admin/membership-state';
import { isId } from '../../../admin/queue-state';
import { dbRequest, findAuthUserIdByEmail, getAuthUserEmail, isSameOriginRequest, requirePlatformAdmin } from '@/lib/db/server';

export const dynamic = 'force-dynamic';
const headers = { 'Cache-Control': 'private, no-store' };

// Approved workspace owners may create workspaces. Platform admins manage the list.
export async function GET() {
  const auth = await requirePlatformAdmin();
  if (!auth.user) return NextResponse.json({ error: auth.error }, { status: auth.status, headers });
  try {
    const rows = await dbRequest('workspace_creators?select=user_id,created_at&order=created_at.desc', { method: 'GET' });
    if (!Array.isArray(rows) || rows.length >= 1000 || !rows.every(r => r && isId(r.user_id))) throw new Error('Incomplete owner list.');
    const creators = await Promise.all(rows.map(async (r: { user_id: string; created_at: string }) => ({
      userId: r.user_id, email: await getAuthUserEmail(r.user_id), createdAt: r.created_at
    })));
    const snapshot = { adminId: auth.user.id, creators };
    if (!validCreators(snapshot)) throw new Error('Incomplete owner list.');
    return NextResponse.json(snapshot, { headers });
  } catch (error) {
    return NextResponse.json({ error: 'Could not load approved owners. Please retry.' }, { status: 500, headers });
  }
}

export async function PUT(request: Request) {
  if (!isSameOriginRequest(request)) return NextResponse.json({ error: 'Cross-origin request rejected.' }, { status: 403, headers });
  const auth = await requirePlatformAdmin();
  if (!auth.user) return NextResponse.json({ error: auth.error }, { status: auth.status, headers });

  let body: { email?: unknown; approved?: unknown; expectedAdminId?: unknown };
  try { body = await request.json(); } catch { return NextResponse.json({ error: 'Request body must be valid JSON.' }, { status: 400, headers }); }
  if (body?.expectedAdminId !== auth.user.id) return NextResponse.json({ error: 'Refresh admin access before making changes.' }, { status: 409, headers });
  const email = typeof body.email === 'string' ? body.email.trim() : '';
  if (!email || typeof body.approved !== 'boolean') return NextResponse.json({ error: 'email and approved are required.' }, { status: 400, headers });

  try {
    const userId = await findAuthUserIdByEmail(email);
    if (!userId) return NextResponse.json({ error: 'No account with that email has signed up yet.' }, { status: 404, headers });
    if (body.approved) {
      await dbRequest('workspace_creators?on_conflict=user_id', {
        method: 'POST',
        headers: { Prefer: 'resolution=merge-duplicates,return=minimal' },
        body: JSON.stringify({ user_id: userId, approved_by: auth.user.id })
      });
    } else {
      await dbRequest('workspace_creators?user_id=eq.' + encodeURIComponent(userId), { method: 'DELETE', headers: { Prefer: 'return=minimal' } });
    }
    return NextResponse.json({ ok: true });
  } catch (error) {
    return NextResponse.json({ error: 'Could not update approved owners.' }, { status: 500, headers });
  }
}

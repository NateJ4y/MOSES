import { NextResponse } from 'next/server';
import { dbConfigured, getAuthenticatedUser, getWorkspaceMembership, resolveWorkspaceForUser, listRecords, upsertRecords, findWorkspaceRecord, isSameOriginRequest, WorkspaceAuthorizationError } from '@/lib/db/server';
import { suggestFollowUpTitle } from '@/lib/ai/follow-up-title';
import { parseFollowUpFields, recordId, type FollowUp } from '../../../lib/follow-up';

export const dynamic = 'force-dynamic';
const error = (message: string, status: number) => NextResponse.json({ error: message }, { status });

async function workspace(write = false) {
  if (!dbConfigured) return { response: error('The database is not connected.', 503) } as const;
  const user = await getAuthenticatedUser();
  if (!user) return { response: error('Sign in to MOSES first.', 401) } as const;
  const workspaceId = await resolveWorkspaceForUser(user.id);
  const membership = await getWorkspaceMembership(user.id, workspaceId);
  if (!membership || (write && !['OWNER', 'ADMIN', 'MEMBER'].includes(membership.role))) {
    return { response: error('Your workspace role does not permit this action.', 403) } as const;
  }
  return { user, workspaceId, role: membership.role } as const;
}

function handleError(cause: unknown) {
  return cause instanceof WorkspaceAuthorizationError
    ? error('This workspace is not available to this account.', 403)
    : error('MOSES could not confirm the database operation. Please retry.', 500);
}

export async function GET() {
  try {
    const scope = await workspace();
    if (scope.response) return scope.response;
    const rows = await listRecords('tasks', scope.workspaceId) as FollowUp[];
    return NextResponse.json({ records: rows.filter(row => row?.kind === 'lead-follow-up'), viewerId: scope.user.id, canManage: ['OWNER', 'ADMIN'].includes(scope.role) }, { headers: { 'Cache-Control': 'no-store' } });
  } catch (cause) { return handleError(cause); }
}

export async function POST(req: Request) {
  if (!isSameOriginRequest(req)) return error('Cross-origin request rejected.', 403);
  try {
    const scope = await workspace(true);
    if (scope.response) return scope.response;
    const { user, workspaceId, role } = scope;
    const input = await req.json().catch(() => null);
    if (input?.action === 'suggest') {
      if (!recordId(input.leadId)) return error('Choose a lead from this workspace.', 400);
      const lead = await findWorkspaceRecord('leads', workspaceId, input.leadId);
      if (!lead || lead.archivedAt || typeof lead.business !== 'string') return error('That active lead is not available in this workspace.', 404);
      if (['OPT_OUT', 'DO_NOT_CONTACT', 'OPTED_OUT'].includes(lead.contactRestriction)) return error('This lead is marked do not contact.', 409);
      const title = await suggestFollowUpTitle(lead).catch(() => null);
      return title ? NextResponse.json({ title }) : error('AI could not suggest a title. You can enter one yourself.', 503);
    }
    if (!input || typeof input !== 'object' || !recordId(input.id) || !input.id.startsWith('follow-up-')) return error('Invalid task.', 400);
    const existing = await findWorkspaceRecord('tasks', workspaceId, input.id) as FollowUp | null;
    if (existing && (existing.kind !== 'lead-follow-up' || (existing.ownerId !== user.id && !['OWNER', 'ADMIN'].includes(role)))) return error('You cannot change this task.', 403);

    let task: FollowUp;
    if (input.action === 'create') {
      if (!recordId(input.leadId)) return error('Choose a lead from this workspace.', 400);
      const fields = parseFollowUpFields(input);
      if (!fields) return error('Enter a title and a valid due date.', 400);
      if (existing) {
        if (existing.leadId !== input.leadId || existing.ownerId !== user.id) return error('This task ID already belongs to another task.', 409);
        return NextResponse.json({ record: existing });
      }
      const lead = await findWorkspaceRecord('leads', workspaceId, input.leadId);
      if (!lead || lead.archivedAt || typeof lead.business !== 'string') return error('That active lead is not available in this workspace.', 404);
      if (['OPT_OUT', 'DO_NOT_CONTACT', 'OPTED_OUT'].includes(lead.contactRestriction)) return error('This lead is marked do not contact.', 409);
      const displayName = user.user_metadata?.moses_name;
      task = { ...fields, id: input.id, kind: 'lead-follow-up', leadId: input.leadId, business: lead.business, ownerId: user.id, ownerName: typeof displayName === 'string' && displayName.trim() ? displayName.trim().slice(0, 80) : 'Workspace member', status: 'OPEN', createdAt: new Date().toISOString() };
    } else {
      if (!existing) return error('Task not found.', 404);
      if (input.action === 'edit') {
        const fields = parseFollowUpFields(input);
        if (!fields) return error('Enter a title and a valid due date.', 400);
        task = { ...existing, ...fields };
      } else if (input.action === 'status' && ['OPEN', 'DONE', 'ARCHIVED'].includes(input.status)) {
        task = { ...existing, status: input.status };
      } else return error('Unsupported task action.', 400);
    }
    const saved = await upsertRecords('tasks', workspaceId, [task]);
    const record = Array.isArray(saved) ? saved.find(row => row.record_key === task.id)?.data : null;
    return record ? NextResponse.json({ record }) : error('The database did not confirm the save.', 502);
  } catch (cause) { return handleError(cause); }
}

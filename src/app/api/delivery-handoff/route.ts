import { NextRequest, NextResponse } from 'next/server';
import type { ClientDNA, Lead } from '@/types';
import {
  dbConfigured, getAuthenticatedUser, getWorkspaceMembership, isSameOriginRequest,
  dbRequest, prepareDeliveryHandoff, readDeliveryRecord, resolveWorkspaceForUser,
  WorkspaceAuthorizationError
} from '@/lib/db/server';
import { buildDeliveryHandoff } from '../../../lib/skeem/delivery-handoff';

import { deliveryProfilePage, DELIVERY_PROFILE_PAGE_SIZE } from '../../../lib/skeem/delivery-profile-page';

export const dynamic = 'force-dynamic';
const message = (error: string, status: number) => NextResponse.json({ error }, { status });
const validId = (value: unknown): value is string => typeof value === 'string' && /^[a-z0-9_-]{1,200}$/i.test(value);
const ready = (lead: Lead | null) => !!lead && !lead.archivedAt && lead.status === 'WON' && lead.paymentVerificationStatus === 'VERIFIED';

async function session() {
  if (!dbConfigured) return { error: message('The project database is not connected.', 503) } as const;
  const user = await getAuthenticatedUser();
  if (!user) return { error: message('Sign in before preparing delivery.', 401) } as const;
  const workspaceId = await resolveWorkspaceForUser(user.id);
  const membership = await getWorkspaceMembership(user.id, workspaceId);
  if (!membership || !['OWNER','ADMIN'].includes(membership.role)) {
    return { error: message('Only workspace owners and admins can prepare delivery.', 403) } as const;
  }
  const name = [user.user_metadata?.moses_name, user.user_metadata?.full_name, user.user_metadata?.name]
    .find(value => typeof value === 'string' && value.trim());
  return { workspaceId, owner: { id: user.id, name: name?.trim().slice(0, 100) || 'Confirming workspace admin' } } as const;
}

function failure(error: unknown) {
  if (error instanceof WorkspaceAuthorizationError) return message('Select an authorized workspace first.', 403);
  return message('Could not confirm delivery. Check the connection and try again.', 503);
}

export async function GET(request: NextRequest) {
  const leadId = request.nextUrl.searchParams.get('leadId');
  if (!validId(leadId)) return message('Select a valid lead.', 400);
  try {
    const auth = await session();
    if (auth.error) return auth.error;
    const lead = await readDeliveryRecord<Lead>('leads', auth.workspaceId, leadId);
    if (!ready(lead)) return message('Save the lead as Won after verifying payment before preparing delivery.', 409);
    const cursor = request.nextUrl.searchParams.get('cursor');
    if (cursor !== null && (!cursor || cursor.length > 500 || request.nextUrl.searchParams.get('workspaceId') !== auth.workspaceId)) {
      return message('The profile list changed. Reopen the preview.', 409);
    }
    const query = new URLSearchParams({
      select: 'record_key,data', collection: 'eq.client_dna', workspace_id: 'eq.' + auth.workspaceId,
      order: 'record_key.asc', limit: String(DELIVERY_PROFILE_PAGE_SIZE + 1),
    });
    if (cursor !== null) query.set('record_key', 'gt.' + cursor);
    const rows = await dbRequest('moses_records?' + query.toString(), { method: 'GET', signal: request.signal });
    if (!Array.isArray(rows)) return failure(null);
    return NextResponse.json({
      workspaceId: auth.workspaceId, leadName: lead?.business, ownerName: auth.owner.name, ...deliveryProfilePage(rows),
    });
  } catch (error) { return failure(error); }
}

export async function POST(request: NextRequest) {
  if (!isSameOriginRequest(request)) return message('Cross-origin request rejected.', 403);
  const body = await request.json().catch(() => null);
  if (!body || !validId(body.leadId) || !validId(body.profileId) || typeof body.profileName !== 'string' || body.confirmed !== true) {
    return message('Preview and confirm a lead and client profile first.', 400);
  }
  try {
    const auth = await session();
    if (auth.error) return auth.error;
    if (auth.workspaceId !== body.workspaceId) return message('The active workspace changed. Reopen the preview.', 409);
    const lead = await readDeliveryRecord<Lead>('leads', auth.workspaceId, body.leadId);
    if (!lead || !ready(lead)) return message('Save the lead as Won after verifying payment before preparing delivery.', 409);
    const client = await readDeliveryRecord<ClientDNA>('client_dna', auth.workspaceId, body.profileId);
    if (client?.archivedAt || client?.businessName?.trim() !== body.profileName) return message('The selected client profile changed. Reopen the preview.', 409);
    const handoff = buildDeliveryHandoff({ workspaceId: auth.workspaceId, owner: auth.owner, lead, client });
    if (handoff.ok === false) return message(handoff.reason, 409);
    const result = await prepareDeliveryHandoff(auth.workspaceId, auth.owner.id, lead.id, body.profileId, handoff.project);
    if (result?.state === 'forbidden') return message('Only active workspace owners and admins can prepare delivery.', 403);
    if (result?.state === 'already_linked') return message('This lead already has a project linked to a different client profile. Check Digital Operations before making changes.', 409);
    if (!['created','existing'].includes(result?.state)) return message('The lead or client profile changed, or the save could not be confirmed. Reopen the preview.', 409);
    if (result.project?.id !== handoff.project.id ||
        result.project?.sourceLeadId !== lead.id || result.project?.clientProfileId !== body.profileId ||
        typeof result.project?.client !== 'string' || !result.project.client.trim()) return failure(null);
    return NextResponse.json({
      projectId: result.project.id, existing: result.state === 'existing',
      clientProfileId: result.project.clientProfileId, clientName: result.project.client,
    });
  } catch (error) { return failure(error); }
}

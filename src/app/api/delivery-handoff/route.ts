import { NextRequest, NextResponse } from 'next/server';
import type { ClientDNA, Lead } from '@/types';
import {
  dbConfigured, getAuthenticatedUser, getWorkspaceMembership, isSameOriginRequest,
  listRecords, prepareDeliveryHandoff, readDeliveryRecord, resolveWorkspaceForUser,
  WorkspaceAuthorizationError
} from '@/lib/db/server';
import { buildDeliveryHandoff } from '../../../lib/skeem/delivery-handoff';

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
    const profiles = (await listRecords('client_dna', auth.workspaceId, 250) as ClientDNA[])
      .filter(profile => profile && !profile.archivedAt && validId(profile.id) && typeof profile.businessName === 'string' && profile.businessName.trim())
      .map(profile => ({ id: profile.id, name: profile.businessName.trim() }));
    return NextResponse.json({ workspaceId: auth.workspaceId, leadName: lead?.business, ownerName: auth.owner.name, profiles });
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
    if (result.project?.id !== handoff.project.id) return failure(null);
    return NextResponse.json({ projectId: result.project.id, existing: result.state === 'existing' });
  } catch (error) { return failure(error); }
}

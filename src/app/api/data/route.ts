import { isDeepStrictEqual } from 'node:util';
import { NextRequest, NextResponse } from 'next/server';
import type { DigitalOpsProject } from '@/types';
import { applyDeliveryFlow, isManagedDeliveryTask } from '../../../lib/workspace/delivery-flow';
import {
  dbConfigured,
  resolveWorkspaceForUser,
  getAuthenticatedUser,
  getWorkspaceMembership,
  listRecords,
  listProjects,
  listLeadRows,
  listTimelineRows,
  writeTimelineRow,
  readTimelineRow,
  readLeadRow,
  writeLeadRow,
  listClientProfiles,
  writeClientProfile,
  readDeliveryRecord,
  writeProject,
  listCommandMessages,
  replaceRecords,
  upsertRecords,
  deleteRecord,
  isPlatformAdmin,
  WorkspaceAuthorizationError,
  isSameOriginRequest
} from '@/lib/db/server';

import { validCommandChatId } from '../../../lib/command-chats';
import { conceptChangeAllowed } from '@/lib/skeem';
import { hasDoNotContactInstruction } from '../../../lib/lead-priority';

export const dynamic = 'force-dynamic';

// Only the super admin may approve a concept or set its turnaround. This is
// checked here, on the server, so it cannot be bypassed from the browser.
async function leadApprovalViolation(userId: string, role: string | null, prev: Record<string, unknown> | null, record: Record<string, unknown>): Promise<string | null> {
  if (record.status === 'WON' && prev?.status !== 'WON' &&
      (prev?.paymentVerificationStatus !== 'VERIFIED' || record.paymentVerificationStatus !== 'VERIFIED')) {
    return 'Save verified payment in Outreach before marking this lead won.';
  }
  if ((prev && hasDoNotContactInstruction(prev)) || hasDoNotContactInstruction(record)) {
    if (typeof record.followUpDate === 'string' && record.followUpDate.trim() && record.followUpDate !== prev?.followUpDate) {
      return 'This lead is marked do not contact. New outreach follow-up dates are paused.';
    }
    if (['REQUESTED', 'APPROVED'].includes(String(record.conceptStatus)) && record.conceptStatus !== prev?.conceptStatus) {
      return 'This lead is marked do not contact. New concept requests and approvals are paused.';
    }
  }
  const platformAdmin = await isPlatformAdmin(userId);
  if (record.paymentVerificationStatus === 'VERIFIED' && prev?.paymentVerificationStatus !== 'VERIFIED' &&
      !platformAdmin && role !== 'OWNER' && role !== 'ADMIN') {
    return 'Only a workspace owner or admin can record verified payment.';
  }
  const verdict = conceptChangeAllowed(
    (prev ?? undefined) as Parameters<typeof conceptChangeAllowed>[0],
    record as Parameters<typeof conceptChangeAllowed>[1],
    platformAdmin
  );
  return verdict.ok ? null : verdict.reason || 'Not allowed.';
}

const allowed = new Set([
  'companies', 'contacts', 'leads', 'clients', 'client_dna', 'projects', 'tasks',
  'services', 'offers', 'outreach', 'messages', 'emails', 'research', 'knowledge',
  'memory', 'workflows', 'workflow_runs', 'activities', 'goals_kpis', 'documents',
  'integrations', 'settings'
]);

function getCollection(request: NextRequest) {
  const value = request.nextUrl.searchParams.get('collection');
  return value && allowed.has(value) ? value : null;
}

async function authenticatedWorkspace() {
  const user = await getAuthenticatedUser();
  if (!user) return { user: null, workspaceId: null, role: null };

  const workspaceId = await resolveWorkspaceForUser(user.id);
  const membership = await getWorkspaceMembership(user.id, workspaceId);
  if (!membership) {
    throw new WorkspaceAuthorizationError('You do not have an active membership in this MOSES workspace.');
  }

  return { user, workspaceId, role: membership.role };
}

function recordsFromBody(body: unknown): unknown[] {
  if (Array.isArray(body)) return body;
  if (body && typeof body === 'object') return [body];
  throw new Error('Request body must be a record or an array of records.');
}

function workspaceErrorResponse(error: unknown, fallback: string) {
  if (error instanceof WorkspaceAuthorizationError) {
    return NextResponse.json({ error: error.message, code: error.code }, { status: 403 });
  }
  return NextResponse.json({
    error: error instanceof Error ? error.message : fallback
  }, { status: 500 });
}

function canWrite(role: string | null) {
  return role === 'OWNER' || role === 'ADMIN' || role === 'MEMBER';
}

export async function GET(request: NextRequest) {
  const collection = getCollection(request);
  if (!collection) return NextResponse.json({ error: 'Invalid collection.' }, { status: 400 });
  if (!dbConfigured) {
    return NextResponse.json({ configured: false, records: [], error: 'Database is not connected.' }, { status: 503 });
  }

  try {
    const { user, workspaceId } = await authenticatedWorkspace();
    if (!user || !workspaceId) return NextResponse.json({ error: 'Authentication required.' }, { status: 401 });
    if (collection === 'leads') return NextResponse.json({ configured: true, workspaceId, records: await listLeadRows(workspaceId) });
    if (collection === 'projects') return NextResponse.json({ configured: true, workspaceId, records: await listProjects(workspaceId) });
    if (collection === 'client_dna') return NextResponse.json({ configured: true, workspaceId, records: await listClientProfiles(workspaceId) });
    if (collection === 'outreach' || collection === 'activities') return NextResponse.json({ configured: true, workspaceId, records: await listTimelineRows(collection, workspaceId) });
    return NextResponse.json({ configured: true, records: collection === 'messages' ? await listCommandMessages(workspaceId, user.id) : await listRecords(collection, workspaceId) });
  } catch (error) {
    return workspaceErrorResponse(error, 'Database read failed.');
  }
}

function isVaultCollection(collection: string | null): collection is 'knowledge' | 'memory' {
  return collection === 'knowledge' || collection === 'memory';
}

export async function PUT(request: NextRequest) {
  if (!isSameOriginRequest(request)) return NextResponse.json({ error: 'Cross-origin request rejected.' }, { status: 403 });
  const collection = getCollection(request);
  if (!collection) return NextResponse.json({ error: 'Invalid collection.' }, { status: 400 });
  if (collection === 'tasks') return NextResponse.json({ error: 'Use the follow-up task workspace.' }, { status: 405 });
  if (collection === 'messages') return NextResponse.json({ error: 'Refresh MOSES to save individual Command messages.' }, { status: 405 });
  if (collection === 'outreach' || collection === 'activities') return NextResponse.json({ error: 'Refresh MOSES to save individual Outreach and Activity entries.' }, { status: 405 });
  if (isVaultCollection(collection)) return NextResponse.json({ error: 'Refresh MOSES to use individual record saves.' }, { status: 405 });
  if (!dbConfigured) return NextResponse.json({ configured: false, error: 'Database is not connected.' }, { status: 503 });

  try {
    const { user, workspaceId, role } = await authenticatedWorkspace();
    if (!user || !workspaceId) return NextResponse.json({ error: 'Authentication required.' }, { status: 401 });
    if (!canWrite(role)) return NextResponse.json({ error: 'Your workspace role does not allow changes.' }, { status: 403 });

    // These collections only support individual writes. The workspace reset was retired.
    if (collection === 'leads' || collection === 'emails' || collection === 'projects' || collection === 'client_dna') {
      return NextResponse.json({ error: 'Refresh MOSES to save individual ' + (collection === 'leads' ? 'leads.' : collection === 'projects' ? 'projects.' : collection === 'client_dna' ? 'client profiles.' : 'email records.') }, { status: 405 });
    }
    const body: unknown = await request.json();
    const records = recordsFromBody(body);
    const result = await replaceRecords(collection, workspaceId, records);
    return NextResponse.json({ configured: true, result });
  } catch (error) {
    return workspaceErrorResponse(error, 'Database replacement failed.');
  }
}

function validRecordVersion(value: unknown): value is string {
  return typeof value === 'string' &&
    /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,6})?(?:Z|[+-]\d{2}:\d{2})$/.test(value) &&
    Number.isFinite(Date.parse(value));
}

const clientProfileFields = ['clientId','position','usp','targetAudience','brandVoice','visualSystem','goals','offers','proof','constraints','notes'] as const;

export async function POST(request: NextRequest) {
  if (!isSameOriginRequest(request)) return NextResponse.json({ error: 'Cross-origin request rejected.' }, { status: 403 });
  const collection = getCollection(request);
  if (!collection) return NextResponse.json({ error: 'Invalid collection.' }, { status: 400 });
  if (collection === 'tasks') return NextResponse.json({ error: 'Use the follow-up task workspace.' }, { status: 405 });
  if (!dbConfigured) return NextResponse.json({ configured: false, error: 'Database is not connected.' }, { status: 503 });

  try {
    const { user, workspaceId, role } = await authenticatedWorkspace();
    if (!user || !workspaceId) return NextResponse.json({ error: 'Authentication required.' }, { status: 401 });
    if (!canWrite(role)) return NextResponse.json({ error: 'Your workspace role does not allow changes.' }, { status: 403 });

    const payload: unknown = await request.json();
    if (collection === 'outreach' || collection === 'activities') {
      const input = payload as { workspaceId?: unknown; record?: Record<string, unknown>; version?: unknown } | null;
      const row = input?.record;
      const version = input?.version;
      if (!row || Array.isArray(row) || typeof row.id !== 'string' || !/^[a-z0-9_-]{1,200}$/i.test(row.id) ||
          (version !== null && (!validRecordVersion(version) || collection === 'activities'))) {
        return NextResponse.json({ error: 'Enter a valid timeline entry or reload MOSES before editing.' }, { status: 400 });
      }
      if (input?.workspaceId !== workspaceId) {
        return NextResponse.json({ error: 'The active workspace changed. Keep your draft and reload MOSES.' }, { status: 409 });
      }
      const { recordVersion: _version, ...fields } = row;
      const record = { ...fields, id: row.id };
      const saved = await writeTimelineRow(collection, workspaceId, record, typeof version === 'string' ? version : null);
      if (saved) return NextResponse.json({ configured: true, record: saved });
      const current = await readTimelineRow(collection, workspaceId, record.id);
      if (current) {
        const { recordVersion: _currentVersion, ...stored } = current;
        if (isDeepStrictEqual(stored, record)) return NextResponse.json({ configured: true, record: current });
      }
      return NextResponse.json({ error: 'This entry changed in another tab or is no longer available. Keep your draft and reload before trying again.' }, { status: 409 });
    }
    if (collection === 'leads') {
      const input = payload as { workspaceId?: unknown; lead?: Record<string, unknown>; version?: unknown } | null;
      const row = input?.lead;
      const version = input?.version;
      if (!row || Array.isArray(row) || typeof row.id !== 'string' || !/^[a-z0-9_-]{1,200}$/i.test(row.id) ||
          typeof row.business !== 'string' || !row.business.trim() || row.business.length > 250 ||
          typeof row.status !== 'string' || !['NEW','QUALIFIED','CONTACTED','CONVERSATION','OPPORTUNITY','PROPOSAL','WON','LOST'].includes(row.status) ||
          (row.archivedAt != null && !validRecordVersion(row.archivedAt)) ||
          (version !== null && !validRecordVersion(version))) {
        return NextResponse.json({ error: 'Enter a valid lead or reload MOSES before editing.' }, { status: 400 });
      }
      if (input?.workspaceId !== workspaceId) {
        return NextResponse.json({ error: 'The active workspace changed. Copy any unsaved notes, then reload MOSES.' }, { status: 409 });
      }
      const stale = () => NextResponse.json({ error: 'The lead changed in another tab or is no longer available. Copy any edits, then reload before retrying.' }, { status: 409 });
      const prior = await readLeadRow(workspaceId, row.id);
      if (version === null ? prior !== null : prior?.leadVersion !== version) return stale();
      const { leadVersion: _version, workspaceId: _workspace, ...data } = row;
      const lead = { ...data, id: row.id, business: row.business.trim() };
      const violation = await leadApprovalViolation(user.id, role, prior, lead);
      if (violation) return NextResponse.json({ error: violation }, { status: 403 });
      const record = await writeLeadRow(workspaceId, lead, version as string | null);
      if (!record) return stale();
      return NextResponse.json({ configured: true, record }, { headers: { 'Cache-Control': 'no-store' } });
    }
    if (collection === 'client_dna') {
      const input = payload as { workspaceId?: unknown; profile?: Record<string, unknown>; version?: unknown } | null;
      const profile = input?.profile;
      const version = input?.version;
      if (!profile || Array.isArray(profile) || typeof profile.id !== 'string' || !/^[a-z0-9_-]{1,200}$/i.test(profile.id) ||
          typeof profile.businessName !== 'string' || !profile.businessName.trim() || profile.businessName.length > 250 ||
          (version !== null && !validRecordVersion(version)) ||
          (profile.archivedAt != null && !validRecordVersion(profile.archivedAt)) ||
          clientProfileFields.some(field => profile[field] != null && (typeof profile[field] !== 'string' || String(profile[field]).length > 20000))) {
        return NextResponse.json({ error: 'Enter a valid client profile.' }, { status: 400 });
      }
      if (input?.workspaceId !== workspaceId) {
        return NextResponse.json({ error: 'The active workspace changed. Copy any unsaved notes, then reload MOSES.' }, { status: 409 });
      }
      const { profileVersion: _version, workspaceId: _workspace, ...data } = profile;
      const record = await writeClientProfile(workspaceId, {
        ...data, id: profile.id, businessName: profile.businessName.trim(), updatedAt: new Date().toISOString(),
      }, version as string | null);
      if (!record) return NextResponse.json({ error: 'This profile changed in another tab. Your draft is still here. Copy your edits, then reload before retrying.' }, { status: 409 });
      return NextResponse.json({ configured: true, record });
    }
    if (collection === 'projects') {
      const input = payload as { workspaceId?: unknown; project?: Record<string, unknown>; version?: unknown } | null;
      const row = input?.project;
      const version = input?.version;
      if (!row || Array.isArray(row) || typeof row.id !== 'string' || !/^[a-z0-9_-]{1,200}$/i.test(row.id) ||
          typeof row.client !== 'string' || !row.client.trim() ||
          typeof row.serviceName !== 'string' || !row.serviceName.trim() ||
          typeof row.status !== 'string' || typeof row.serviceCategory !== 'string' ||
          (row.tasks != null && (!Array.isArray(row.tasks) || row.tasks.some(task => !task ||
            typeof task.id !== 'string' || typeof task.title !== 'string' || typeof task.completed !== 'boolean'))) ||
          (version !== null && !validRecordVersion(version))) {
        return NextResponse.json({ error: 'Invalid project. Reload MOSES before editing.' }, { status: 400 });
      }
      if (input?.workspaceId !== workspaceId) {
        return NextResponse.json({ error: 'The active workspace changed. Copy any unsaved notes, then reload MOSES.' }, { status: 409 });
      }
      const { projectVersion: _version, workspaceId: _workspace, ...data } = row;
      let projectData = { ...data, id: row.id };
      // Only the paid handoff action may create or relink a handoff project.
      if (row.id.startsWith('skeem-handoff-')) {
        if (version === null) return NextResponse.json({ error: 'Create handoffs from Outreach.' }, { status: 409 });
        const previous = await readDeliveryRecord<DigitalOpsProject>('projects', workspaceId, row.id);
        const managed = previous?.tasks?.filter(task => isManagedDeliveryTask(task.id)) || [];
        const updates = Array.isArray(row.tasks) ? row.tasks.filter(task => isManagedDeliveryTask(task.id)) : [];
        if (!previous?.sourceLeadId || !previous.clientProfileId ||
            row.sourceLeadId !== previous.sourceLeadId || row.clientProfileId !== previous.clientProfileId ||
            !managed.some(task => task.id.startsWith('kickoff-')) || updates.length !== managed.length ||
            managed.some(task => !updates.some(update => update.id === task.id && update.title === task.title &&
              update.ownerId === task.ownerId && update.ownerName === task.ownerName))) {
          return NextResponse.json({ error: 'Keep the handoff links and their assigned delivery tasks.' }, { status: 409 });
        }
        projectData = applyDeliveryFlow(previous, projectData as unknown as DigitalOpsProject);
      } else if (row.sourceLeadId || row.clientProfileId) {
        return NextResponse.json({ error: 'Link a paid lead through the Outreach handoff.' }, { status: 409 });
      }
      const record = await writeProject(workspaceId, projectData, version as string | null);
      if (!record) return NextResponse.json({ error: 'This project changed in another tab or is no longer available. Copy any unsaved notes, then reload before trying again.' }, { status: 409 });
      return NextResponse.json({ configured: true, record });
    }
    if (collection === 'messages') {
      const row = payload as Record<string, unknown> | null;
      if (Array.isArray(row) || !row || !validCommandChatId(row.threadId) ||
          typeof row.id !== 'string' || !/^(usr|moses)-[a-f0-9-]{36}$/i.test(row.id) ||
          typeof row.text !== 'string' || !row.text.trim() || row.text.length > 20000 ||
          (row.sender !== 'NATE' && row.sender !== 'MOSES')) {
        return NextResponse.json({ error: 'Invalid Command message.' }, { status: 400 });
      }
      const id = user.id + '-' + row.id;
      const result = await upsertRecords(collection, workspaceId, [{ ...row, id, ownerId: user.id, createdAt: new Date().toISOString() }]);
      return NextResponse.json({ configured: true, result, recordKey: id });
    }
    const records = recordsFromBody(payload);
    const result = await upsertRecords(collection, workspaceId, records);
    return NextResponse.json({ configured: true, result });
  } catch (error) {
    if ((collection === 'projects' || collection === 'client_dna' || collection === 'leads' || collection === 'outreach' || collection === 'activities') && !(error instanceof WorkspaceAuthorizationError)) {
      return NextResponse.json({ error: 'Could not confirm the save. Check your connection and try again.' }, { status: 500 });
    }
    return workspaceErrorResponse(error, 'Database write failed.');
  }
}

export async function DELETE(request: NextRequest) {
  if (!isSameOriginRequest(request)) return NextResponse.json({ error: 'Cross-origin request rejected.' }, { status: 403 });
  const collection = getCollection(request);
  const id = request.nextUrl.searchParams.get('id');
  if (!isVaultCollection(collection) || !id || !/^[a-z0-9_-]{1,200}$/i.test(id)) {
    return NextResponse.json({ error: 'Invalid record.' }, { status: 400 });
  }
  if (!dbConfigured) return NextResponse.json({ error: 'Database is not connected.' }, { status: 503 });

  try {
    const { user, workspaceId, role } = await authenticatedWorkspace();
    if (!user || !workspaceId) return NextResponse.json({ error: 'Authentication required.' }, { status: 401 });
    if (!canWrite(role)) return NextResponse.json({ error: 'Your workspace role does not allow changes.' }, { status: 403 });
    const result = await deleteRecord(collection, workspaceId, id);
    return NextResponse.json({ configured: true, result });
  } catch (error) {
    return workspaceErrorResponse(error, 'Database delete failed.');
  }
}

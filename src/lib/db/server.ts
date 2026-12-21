import type { MosesCollection } from '../ai/types';
import { SEARCHABLE_RECORD_FIELDS } from '../ai/workspace-retrieval';
import { randomUUID } from 'node:crypto';
import { cookies } from 'next/headers';
import { createClient as createSupabaseServerClient } from '@/lib/supabase/server';

const url = process.env.SUPABASE_URL || process.env.NEXT_PUBLIC_SUPABASE_URL;
const key = process.env.SUPABASE_SECRET_KEY || process.env.SUPABASE_SERVICE_ROLE_KEY;
export const dbConfigured = Boolean(url && key);

const allowedTables = new Set(['workspaces', 'workspace_members', 'moses_records', 'platform_admins', 'workspace_creators', 'workspace_requests']);

export const WORKSPACE_COOKIE = 'moses_workspace';
export type MembershipStatus = 'pending' | 'active' | 'rejected' | 'suspended';
export const MEMBERSHIP_STATUSES: MembershipStatus[] = ['pending', 'active', 'rejected', 'suspended'];
export const WORKSPACE_ROLES = ['owner', 'admin', 'member', 'viewer'] as const;

export function isSameOriginRequest(request: Request) {
  const expectedOrigin = new URL(request.url).origin;
  const origin = request.headers.get('origin');
  if (origin) {
    try { return new URL(origin).origin === expectedOrigin; } catch { return false; }
  }
  const referer = request.headers.get('referer');
  if (referer) {
    try { return new URL(referer).origin === expectedOrigin; } catch { return false; }
  }
  return false;
}

export function workspaceCookieOptions() {
  return { httpOnly: true, sameSite: 'lax' as const, secure: process.env.NODE_ENV === 'production', path: '/', maxAge: 60 * 60 * 24 * 30 };
}

export type WorkspaceErrorCode =
  | 'NO_ACTIVE_WORKSPACE'
  | 'ACCESS_PENDING'
  | 'WORKSPACE_SELECTION_REQUIRED'
  | 'NOT_A_MEMBER'
  | 'FORBIDDEN';

export class WorkspaceAuthorizationError extends Error {
  code: WorkspaceErrorCode;
  constructor(message: string, code: WorkspaceErrorCode = 'FORBIDDEN') {
    super(message);
    this.name = 'WorkspaceAuthorizationError';
    this.code = code;
  }
}

function check(table: string) {
  const base = table.split('?')[0];
  if (!allowedTables.has(base) && base !== 'rpc/replace_moses_collection' && base !== 'rpc/decide_personal_workspace' && base !== 'rpc/prepare_moses_delivery_handoff' && base !== 'rpc/command_lead_next_action' && base !== 'rpc/read_own_moses_workspace_name' && base !== 'rpc/rename_own_moses_workspace') throw new Error('Unsupported database table or RPC.');
  if (!dbConfigured) throw new Error('MOSES database is not configured.');
}

export async function dbRequest(table: string, init: RequestInit = {}) {
  check(table);
  const response = await fetch(url + '/rest/v1/' + table, {
    ...init,
    headers: {
      apikey: key!,
      Authorization: 'Bearer ' + key!,
      'Content-Type': 'application/json',
      ...(init.headers || {})
    },
    cache: 'no-store'
  });
  if (!response.ok) throw new Error('Supabase ' + response.status + ': ' + (await response.text()).slice(0, 500));
  if (response.status === 204) return null;
  const text = await response.text();
  return text ? JSON.parse(text) : null;
}

export async function listRecords(collection: string, workspaceId: string, limit?: number, signal?: AbortSignal) {
  const limitQuery = Number.isInteger(limit) && (limit ?? 0) > 0
    ? '&limit=' + Math.min(limit as number, 500)
    : '';
  const rows = await dbRequest(
    'moses_records?select=data&collection=eq.' + encodeURIComponent(collection) +
    '&workspace_id=eq.' + encodeURIComponent(workspaceId) + '&order=updated_at.desc' + limitQuery,
    { method: 'GET', signal }
  );
  if (!Array.isArray(rows)) throw new Error('Unexpected database response while reading ' + collection + '.');
  return rows.map((row: { data: unknown }) => row.data);
}

// The workspace is resolved by the caller from the authenticated session.
export async function listCommandMessages(workspaceId: string, userId: string, threadId?: string, limit?: number, signal?: AbortSignal) {
  const query = new URLSearchParams({
    select: 'data', collection: 'eq.messages', workspace_id: 'eq.' + workspaceId,
    or: '(data->>ownerId.is.null,data->>ownerId.eq.' + userId + ')',
    order: 'updated_at.desc,record_key.desc',
  });
  if (threadId === 'previous-command-history') {
    query.set('and', '(or(data->>threadId.is.null,data->>threadId.eq.previous-command-history))');
  } else if (threadId) query.set('data->>threadId', 'eq.' + threadId);
  const size = Math.min(limit ?? 500, 500);
  query.set('limit', String(size));
  const records: unknown[] = [];
  for (let offset = 0; ; offset += size) {
    query.set('offset', String(offset));
    const rows = await dbRequest('moses_records?' + query.toString(), { method: 'GET', signal });
    if (!Array.isArray(rows)) throw new Error('Unexpected Command history response.');
    records.push(...rows.map((row: { data: unknown }) => row.data));
    if (limit || rows.length < size) return records;
  }
}

export async function searchWorkspaceRecords(collection: MosesCollection, workspaceId: string, terms: string[], limit = 9) {
  if (!Object.prototype.hasOwnProperty.call(SEARCHABLE_RECORD_FIELDS, collection)) return [];
  const fields = SEARCHABLE_RECORD_FIELDS[collection as keyof typeof SEARCHABLE_RECORD_FIELDS];
  const safeTerms = terms.filter(term => /^[a-z0-9 ]{3,70}$/.test(term)).slice(0, 2);
  if (!safeTerms.length) return [];
  const clauses = safeTerms.flatMap(term => fields.map(field => `data->>${field}.ilike.*${term}*`));
  const params = new URLSearchParams({
    select: 'data', collection: 'eq.' + collection, workspace_id: 'eq.' + workspaceId,
    or: '(' + clauses.join(',') + ')', order: 'updated_at.desc', limit: String(Math.max(1, Math.min(limit, 9))),
  });
  const rows = await dbRequest('moses_records?' + params.toString(), { method: 'GET', signal: AbortSignal.timeout(6500) });
  if (!Array.isArray(rows)) throw new Error('Unexpected workspace search response.');
  return rows.map(row => row.data);
}

export async function getWorkspaceDisplayName(workspaceId: string) {
  const params = new URLSearchParams({ select: 'name', id: 'eq.' + workspaceId, limit: '1' });
  const rows = await dbRequest('workspaces?' + params.toString(), { method: 'GET', signal: AbortSignal.timeout(6500) });
  return Array.isArray(rows) && typeof rows[0]?.name === 'string' ? rows[0].name.trim().slice(0, 100) : null;
}

function normalizeRecords(records: unknown[], workspaceId: string, collection: string) {
  return records.map((record) => {
    if (!record || typeof record !== 'object' || Array.isArray(record)) {
      throw new Error('Every database record must be a JSON object.');
    }
    const data = { ...(record as Record<string, unknown>) };
    const id = typeof data.id === 'string' && data.id.trim() ? data.id : randomUUID();
    data.id = id;
    return { workspace_id: workspaceId, collection, record_key: id, data };
  });
}

export async function upsertRecords(collection: string, workspaceId: string, records: unknown[]) {
  const normalized = normalizeRecords(records, workspaceId, collection);
  if (!normalized.length) return [];
  return dbRequest('moses_records?on_conflict=workspace_id,collection,record_key', {
    method: 'POST',
    headers: { Prefer: 'resolution=merge-duplicates,return=representation' },
    body: JSON.stringify(normalized)
  });
}

export async function insertCommandFollowUp(workspaceId: string, task: Record<string, unknown> & { id: string }) {
  const rows = await dbRequest('moses_records?on_conflict=workspace_id,collection,record_key&select=record_key,data', {
    method:'POST',
    headers:{ Prefer:'resolution=ignore-duplicates,return=representation' },
    body:JSON.stringify({ workspace_id:workspaceId, collection:'tasks', record_key:task.id, data:task }),
  });
  if (!Array.isArray(rows) || rows.length > 1) throw new Error('Unexpected follow-up response.');
  return rows[0]?.record_key === task.id ? rows[0].data : null;
}

type VersionedRow = { record_key: string; data: Record<string, unknown>; updated_at: string };
function versionedFromRow(row: VersionedRow, field: 'projectVersion' | 'profileVersion' | 'leadVersion' | 'recordVersion') {
  if (!row || typeof row.record_key !== 'string' || typeof row.updated_at !== 'string' ||
      !row.data || typeof row.data !== 'object' || Array.isArray(row.data)) {
    throw new Error('Unexpected versioned record response.');
  }
  return { ...row.data, id: row.record_key, [field]: row.updated_at };
}

async function listVersionedRows(collection: 'projects' | 'client_dna' | 'leads' | 'outreach' | 'activities', workspaceId: string, field: 'projectVersion' | 'profileVersion' | 'leadVersion' | 'recordVersion') {
  const query = new URLSearchParams({
    collection: 'eq.' + collection, workspace_id: 'eq.' + workspaceId,
    select: 'record_key,data,updated_at', order: 'updated_at.desc,record_key.desc', limit: '500',
  });
  const records = [];
  for (let offset = 0; ; offset += 500) {
    query.set('offset', String(offset));
    const rows = await dbRequest('moses_records?' + query, { method: 'GET' });
    if (!Array.isArray(rows)) throw new Error('Unexpected versioned list response.');
    records.push(...rows.map(row => versionedFromRow(row, field)));
    if (rows.length < 500) return records;
  }
}

async function writeVersionedRow(collection: 'projects' | 'client_dna' | 'leads' | 'outreach' | 'activities', workspaceId: string, record: Record<string, unknown> & { id: string }, version: string | null, field: 'projectVersion' | 'profileVersion' | 'leadVersion' | 'recordVersion') {
  const query = new URLSearchParams({ select: 'record_key,data,updated_at' });
  if (version === null) {
    query.set('on_conflict', 'workspace_id,collection,record_key');
  } else {
    query.set('workspace_id', 'eq.' + workspaceId);
    query.set('collection', 'eq.' + collection);
    query.set('record_key', 'eq.' + record.id);
    // The previous version is part of the atomic UPDATE predicate.
    query.set('updated_at', 'eq.' + version);
  }
  const rows = await dbRequest('moses_records?' + query, {
    method: version === null ? 'POST' : 'PATCH',
    headers: { Prefer: version === null ? 'resolution=ignore-duplicates,return=representation' : 'return=representation' },
    body: JSON.stringify(version === null
      ? { workspace_id: workspaceId, collection, record_key: record.id, data: record }
      : { data: record, updated_at: new Date(Math.max(Date.now(), Date.parse(version) + 1)).toISOString() }),
  });
  if (!Array.isArray(rows) || rows.length > 1) throw new Error('Unexpected versioned save response.');
  return rows.length === 1 ? versionedFromRow(rows[0], field) : null;
}

type TimelineCollection = 'outreach' | 'activities';
export const listTimelineRows = (collection: TimelineCollection, workspaceId: string) =>
  listVersionedRows(collection, workspaceId, 'recordVersion');
export const writeTimelineRow = (collection: TimelineCollection, workspaceId: string, record: Record<string, unknown> & { id: string }, version: string | null) =>
  writeVersionedRow(collection, workspaceId, record, version, 'recordVersion');

export async function readTimelineRow(collection: TimelineCollection, workspaceId: string, id: string) {
  const query = new URLSearchParams({
    workspace_id: 'eq.' + workspaceId, collection: 'eq.' + collection,
    record_key: 'eq.' + id, select: 'record_key,data,updated_at', limit: '1',
  });
  const rows = await dbRequest('moses_records?' + query, { method: 'GET' });
  if (!Array.isArray(rows) || rows.length > 1) throw new Error('Unexpected timeline record response.');
  return rows.length ? versionedFromRow(rows[0], 'recordVersion') : null;
}

export const listLeadRows = (workspaceId: string) => listVersionedRows('leads', workspaceId, 'leadVersion');
export const writeLeadRow = (workspaceId: string, lead: Record<string, unknown> & { id: string }, version: string | null) =>
  writeVersionedRow('leads', workspaceId, lead, version, 'leadVersion');

export async function readLeadRow(workspaceId: string, id: string) {
  const params = new URLSearchParams({
    collection: 'eq.leads', workspace_id: 'eq.' + workspaceId,
    record_key: 'eq.' + id, select: 'record_key,data,updated_at', limit: '1',
  });
  const rows = await dbRequest('moses_records?' + params, { method: 'GET' });
  if (!Array.isArray(rows) || rows.length > 1) throw new Error('Unexpected lead read response.');
  return rows.length === 1 ? versionedFromRow(rows[0], 'leadVersion') : null;
}

export async function commandLeadNextAction(input: {
  workspaceId: string; actorId: string; operationId: string; hash: string;
  target?: { id: string; version: string; nextAction: string };
}): Promise<{ state: string; leadId?: string; nextAction?: string; changed?: boolean; replayed?: boolean }> {
  return dbRequest('rpc/command_lead_next_action', { method: 'POST', body: JSON.stringify({
    p_workspace_id: input.workspaceId, p_actor_id: input.actorId, p_operation_id: input.operationId,
    p_request_hash: input.hash, p_lead_id: input.target?.id ?? null,
    p_expected_version: input.target?.version ?? null, p_next_action: input.target?.nextAction ?? null,
  }) });
}

export const listProjects = (workspaceId: string) => listVersionedRows('projects', workspaceId, 'projectVersion');
export const listClientProfiles = (workspaceId: string) => listVersionedRows('client_dna', workspaceId, 'profileVersion');
export const writeProject = (workspaceId: string, project: Record<string, unknown> & { id: string }, version: string | null) =>
  writeVersionedRow('projects', workspaceId, project, version, 'projectVersion');
export const writeClientProfile = (workspaceId: string, profile: Record<string, unknown> & { id: string }, version: string | null) =>
  writeVersionedRow('client_dna', workspaceId, profile, version, 'profileVersion');

export async function readDeliveryRecord<T>(collection: 'leads' | 'client_dna' | 'projects', workspaceId: string, id: string): Promise<T | null> {
  const params = new URLSearchParams({
    collection: 'eq.' + collection, workspace_id: 'eq.' + workspaceId,
    record_key: 'eq.' + id, select: 'data', limit: '1',
  });
  const rows = await dbRequest('moses_records?' + params, { method: 'GET' });
  if (!Array.isArray(rows)) throw new Error('Unexpected delivery record response.');
  return rows[0]?.data ? { ...rows[0].data, id } as T : null;
}

export async function prepareDeliveryHandoff(
  workspaceId: string, actorId: string, leadId: string, profileId: string, project: unknown
) {
  return dbRequest('rpc/prepare_moses_delivery_handoff', {
    method: 'POST',
    body: JSON.stringify({ p_workspace_id: workspaceId, p_actor_id: actorId, p_lead_id: leadId, p_profile_id: profileId, p_project: project }),
  });
}

export async function deleteRecord(collection: 'knowledge' | 'memory', workspaceId: string, id: string) {
  const query = new URLSearchParams({
    collection: 'eq.' + collection,
    workspace_id: 'eq.' + workspaceId,
    record_key: 'eq.' + id
  });
  return dbRequest('moses_records?' + query.toString(), {
    method: 'DELETE',
    headers: { Prefer: 'return=representation' }
  });
}

export async function replaceRecords(collection: string, workspaceId: string, records: unknown[]) {
  const response = await dbRequest('rpc/replace_moses_collection', {
    method: 'POST',
    body: JSON.stringify({
      p_workspace_id: workspaceId,
      p_collection: collection,
      p_records: normalizeRecords(records, workspaceId, collection).map((record) => ({
        id: record.record_key,
        data: record.data
      }))
    })
  });
  return response ?? [];
}

export async function getAuthenticatedUser() {
  const supabase = await createSupabaseServerClient();
  const { data: { user }, error } = await supabase.auth.getUser();
  if (error || !user) return null;
  return user;
}

export async function getWorkspaceMembership(userId: string, workspaceId: string) {
  const rows = await dbRequest(
    'workspace_members?select=workspace_id,role&user_id=eq.' + encodeURIComponent(userId) +
    '&workspace_id=eq.' + encodeURIComponent(workspaceId) + '&status=eq.active&limit=1',
    { method: 'GET' }
  );
  if (!Array.isArray(rows) || !rows[0]) return null;
  return {
    workspaceId: rows[0].workspace_id as string,
    role: typeof rows[0].role === 'string' ? rows[0].role.toUpperCase() : ''
  };
}

export interface UserWorkspace {
  id: string;
  name: string;
  role: string;
  status: MembershipStatus;
}

export async function listUserWorkspaces(userId: string): Promise<UserWorkspace[]> {
  const memberships = await dbRequest(
    'workspace_members?select=workspace_id,role,status&user_id=eq.' + encodeURIComponent(userId) + '&order=created_at.asc',
    { method: 'GET' }
  );
  if (!Array.isArray(memberships) || !memberships.length) return [];
  const ids = memberships.map((row: { workspace_id: string }) => row.workspace_id);
  const workspaces = await dbRequest(
    'workspaces?select=id,name&id=in.(' + ids.map(encodeURIComponent).join(',') + ')',
    { method: 'GET' }
  );
  const names = new Map<string, string>(
    (Array.isArray(workspaces) ? workspaces : []).map((w: { id: string; name: string }) => [w.id, w.name])
  );
  return memberships.map((row: { workspace_id: string; role: string; status: MembershipStatus }) => ({
    id: row.workspace_id,
    name: names.get(row.workspace_id) || 'Workspace',
    role: String(row.role || '').toUpperCase(),
    status: row.status
  }));
}

export async function isPlatformAdmin(userId: string) {
  const rows = await dbRequest(
    'platform_admins?select=user_id&user_id=eq.' + encodeURIComponent(userId) + '&limit=1',
    { method: 'GET' }
  );
  return Array.isArray(rows) && rows.length > 0;
}

export async function isApprovedWorkspaceCreator(userId: string) {
  const rows = await dbRequest(
    'workspace_creators?select=user_id&user_id=eq.' + encodeURIComponent(userId) + '&limit=1',
    { method: 'GET' }
  );
  return Array.isArray(rows) && rows.length > 0;
}

export async function requirePlatformAdmin() {
  const user = await getAuthenticatedUser();
  if (!user) return { user: null, error: 'Authentication required.', status: 401 as const };
  if (!dbConfigured) return { user: null, error: 'Database is not connected.', status: 503 as const };
  if (!(await isPlatformAdmin(user.id))) return { user: null, error: 'Platform administrator access required.', status: 403 as const };
  return { user, error: null, status: 200 as const };
}

/**
 * Resolve the workspace for this request. READ-ONLY: it never creates a
 * workspace or a membership. The selected workspace comes from the
 * `moses_workspace` cookie and is only honoured when the signed-in user has an
 * ACTIVE membership in it; otherwise it is ignored. With no valid selection, a
 * user with exactly one active membership uses it; several require an explicit
 * choice; none means access has not been granted yet.
 */
export async function resolveWorkspaceForUser(userId: string): Promise<string> {
  if (!dbConfigured) throw new Error('MOSES database is not configured.');
  const workspaces = await listUserWorkspaces(userId);
  const active = workspaces.filter((w) => w.status === 'active');

  const selected = (await cookies()).get(WORKSPACE_COOKIE)?.value;
  if (selected && active.some((w) => w.id === selected)) return selected;

  if (active.length === 1) return active[0].id;
  if (active.length > 1) {
    throw new WorkspaceAuthorizationError('Choose which workspace to open.', 'WORKSPACE_SELECTION_REQUIRED');
  }
  if (workspaces.some((w) => w.status === 'pending')) {
    throw new WorkspaceAuthorizationError('Your access request is waiting for approval.', 'ACCESS_PENDING');
  }
  throw new WorkspaceAuthorizationError(
    'You do not have access to a workspace yet. A platform administrator must approve your account.',
    'NO_ACTIVE_WORKSPACE'
  );
}

async function authAdminFetch(path: string) {
  if (!url || !key) throw new Error('MOSES database is not configured.');
  const response = await fetch(url + '/auth/v1/admin/' + path, {
    headers: { apikey: key, Authorization: 'Bearer ' + key },
    cache: 'no-store'
  });
  if (!response.ok) throw new Error('Supabase auth ' + response.status);
  return response.json();
}

export async function getAuthUserEmail(userId: string): Promise<string | null> {
  try {
    const user = await authAdminFetch('users/' + encodeURIComponent(userId));
    return typeof user?.email === 'string' ? user.email : null;
  } catch {
    return null;
  }
}

export async function findAuthUserIdByEmail(email: string): Promise<string | null> {
  const wanted = email.trim().toLowerCase();
  for (let page = 1; page <= 10; page++) {
    const body = await authAdminFetch('users?page=' + page + '&per_page=200');
    const users: Array<{ id: string; email?: string }> = Array.isArray(body?.users) ? body.users : [];
    const match = users.find((u) => (u.email || '').toLowerCase() === wanted);
    if (match) return match.id;
    if (users.length < 200) break;
  }
  return null;
}

// Read only lead records referenced by follow-ups, without relying on a workspace-wide page limit.
export async function readFollowUpLeads(workspaceId: string, leadIds: string[]) {
  const unique = [...new Set(leadIds.filter(id => typeof id === 'string' && /^[a-z0-9_-]{1,200}$/i.test(id)))];
  const leads = new Map<string, { business?: unknown; archivedAt?: unknown; contactRestriction?: unknown }>();
  for (let i = 0; i < unique.length; i += 25) {
    const ids = unique.slice(i, i + 25);
    const params = new URLSearchParams({ select: 'record_key,data', collection: 'eq.leads', workspace_id: 'eq.' + workspaceId, record_key: 'in.(' + ids.join(',') + ')' });
    const rows = await dbRequest('moses_records?' + params.toString(), { method: 'GET' });
    if (!Array.isArray(rows)) throw new Error('Unexpected follow-up lead response.');
    for (const row of rows) if (row?.data && typeof row.data === 'object') leads.set(row.record_key, row.data);
  }
  return leads;
}

async function readLeadPriorityEvidence(workspaceId: string, leadId: string, collection: 'outreach' | 'tasks') {
  if (!/^[a-z0-9_-]{1,200}$/i.test(leadId)) throw new Error('Invalid lead record.');
  const signal = AbortSignal.timeout(5_000);
  const pageSize = 200;
  const records = [];
  let cursor: string | undefined;
  for (let page = 0; page < 25; page++) {
    const params = new URLSearchParams({
      select: 'record_key,data', collection: 'eq.' + collection, workspace_id: 'eq.' + workspaceId,
      'data->>leadId': 'eq.' + leadId, order: 'record_key.asc', limit: String(pageSize),
    });
    if (collection === 'outreach') {
      params.set('data->>direction', 'eq.INBOUND');
      params.set('data->>status', 'eq.RECEIVED');
    } else {
      params.set('data->>kind', 'eq.lead-follow-up');
      params.set('data->>status', 'eq.OPEN');
    }
    if (cursor) params.set('record_key', 'gt.' + cursor);
    const rows = await dbRequest('moses_records?' + params, { method: 'GET', signal });
    if (!Array.isArray(rows)) throw new Error('Unexpected lead priority evidence response.');
    for (const row of rows) {
      const data = row?.data;
      if (data?.leadId !== leadId) continue;
      if (collection === 'outreach' ? data.direction === 'INBOUND' && data.status === 'RECEIVED'
        : data.kind === 'lead-follow-up' && data.status === 'OPEN' && typeof data.dueDate === 'string') records.push(data);
    }
    if (rows.length < pageSize) return records;
    const next = rows.at(-1)?.record_key;
    if (typeof next !== 'string' || !next || cursor === next) throw new Error('The lead priority evidence cursor did not advance.');
    cursor = next;
  }
  throw new Error('The lead priority evidence exceeded its read budget.');
}

export async function listOpenLeadFollowUps(workspaceId: string, leadId: string) {
  return (await readLeadPriorityEvidence(workspaceId, leadId, 'tasks')).map((row): string => row.dueDate);
}

// The board only needs eligible open reminders, not the task history.
export async function listOpenPipelineFollowUps(workspaceId: string, signal?: AbortSignal) {
  const pageSize = 200;
  const reminders: { leadId: string; dueDate: string; status: 'OPEN' }[] = [];
  let cursor: string | undefined;
  for (let page = 0; page < 25; page += 1) {
    const params = new URLSearchParams({
      select: 'record_key,data', collection: 'eq.tasks', workspace_id: 'eq.' + workspaceId,
      'data->>kind': 'eq.lead-follow-up', 'data->>status': 'eq.OPEN',
      order: 'record_key.asc', limit: String(pageSize),
    });
    if (cursor) params.set('record_key', 'gt.' + cursor);
    const rows = await dbRequest('moses_records?' + params.toString(), { method: 'GET', signal });
    if (!Array.isArray(rows)) throw new Error('Unexpected pipeline follow-up response.');
    for (const { data } of rows) {
      if (data?.kind !== 'lead-follow-up' || data.status !== 'OPEN' ||
          typeof data.leadId !== 'string' || !/^[a-z0-9_-]{1,200}$/i.test(data.leadId) ||
          typeof data.dueDate !== 'string') continue;
      reminders.push({ leadId: data.leadId, dueDate: data.dueDate, status: 'OPEN' });
    }
    if (rows.length < pageSize) return reminders;
    const next = rows.at(-1)?.record_key;
    if (typeof next !== 'string' || !next || cursor === next) throw new Error('The pipeline follow-up cursor did not advance.');
    cursor = next;
  }
  // Fall back visibly rather than showing a partial count for an unusually large active queue.
  throw new Error('The open calendar summary exceeded its read budget.');
}

export async function listInboundLeadReplies(workspaceId: string, leadId: string) {
  return readLeadPriorityEvidence(workspaceId, leadId, 'outreach');
}

export async function findWorkspaceRecord(collection: 'leads' | 'tasks', workspaceId: string, id: string) {
  if (!/^[a-z0-9_-]{1,200}$/i.test(id)) return null;
  const params = new URLSearchParams({ select: 'data', collection: 'eq.' + collection, workspace_id: 'eq.' + workspaceId, record_key: 'eq.' + id, limit: '1' });
  const rows = await dbRequest('moses_records?' + params.toString(), { method: 'GET' });
  if (!Array.isArray(rows)) throw new Error('Unexpected database response.');
  return rows[0]?.data ?? null;
}

/** Keep the coach's cadence checks independent of recent writes to unrelated leads. */
export async function listSkeemLeadHistory(collection: 'outreach' | 'activities', workspaceId: string, leadId: string) {
  if (!/^[a-z0-9_-]{1,200}$/i.test(leadId)) throw new Error('Invalid lead record.');
  const pageSize = 200;
  const records = [];
  let cursor: string | undefined;
  for (let page = 0; page < 25; page++) {
    const params = new URLSearchParams({
      select: 'record_key,data', collection: 'eq.' + collection, workspace_id: 'eq.' + workspaceId,
      'data->>leadId': 'eq.' + leadId, order: 'record_key.asc', limit: String(pageSize),
    });
    if (cursor) params.set('record_key', 'gt.' + cursor);
    const rows = await dbRequest('moses_records?' + params.toString(), { method: 'GET' });
    if (!Array.isArray(rows)) throw new Error('Unexpected SKEEM lead history response.');
    for (const row of rows) if (row?.data?.leadId === leadId) records.push(row.data);
    if (rows.length < pageSize) return records;
    const next = rows.at(-1)?.record_key;
    if (typeof next !== 'string' || !next || next === cursor) throw new Error('SKEEM history pagination did not advance.');
    cursor = next;
  }
  // Incomplete cadence history must not produce a draft as if no touch happened.
  throw new Error('The SKEEM lead history exceeded its read budget.');
}

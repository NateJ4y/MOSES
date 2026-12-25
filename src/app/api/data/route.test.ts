import { NextRequest } from 'next/server';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const db = vi.hoisted(() => ({
  dbConfigured: true,
  getAuthenticatedUser: vi.fn(),
  getWorkspaceMembership: vi.fn(),
  resolveWorkspaceForUser: vi.fn(),
  listRecords: vi.fn(),
  listProjects: vi.fn(),
  listLeadRows: vi.fn(),
  listTimelineRows: vi.fn(),
  writeTimelineRow: vi.fn(),
  readTimelineRow: vi.fn(),
  readLeadRow: vi.fn(),
  writeLeadRow: vi.fn(),
  listClientProfiles: vi.fn(),
  writeClientProfile: vi.fn(),
  readDeliveryRecord: vi.fn(),
  writeProject: vi.fn(),
  listCommandMessages: vi.fn(),
  replaceRecords: vi.fn(),
  upsertRecords: vi.fn(),
  deleteRecord: vi.fn(),
  isPlatformAdmin: vi.fn(),
  isSameOriginRequest: vi.fn(),
  WorkspaceAuthorizationError: class extends Error {}
}));
vi.mock('@/lib/db/server', () => db);
vi.mock('@/lib/skeem', () => ({ conceptChangeAllowed: vi.fn() }));
import { GET, POST, PUT } from './route';
import { conceptChangeAllowed } from '@/lib/skeem';

const request = (method: 'PUT' | 'POST', body: unknown, reset = false) =>
  new NextRequest('https://qa.example.test/api/data?collection=emails', {
    method, body: JSON.stringify(body),
    headers: { 'Content-Type': 'application/json', ...(reset ? { 'X-Moses-Reset-Intent': 'workspace-record-reset' } : {}) }
  });

beforeEach(() => {
  vi.resetAllMocks();
  db.getAuthenticatedUser.mockResolvedValue({ id: 'qa-user' });
  db.resolveWorkspaceForUser.mockResolvedValue('qa-workspace');
  db.getWorkspaceMembership.mockResolvedValue({ role: 'OWNER' });
  db.isSameOriginRequest.mockReturnValue(true);
  db.upsertRecords.mockImplementation(async (_collection: string, _workspace: string, records: { id: string }[]) =>
    records.map(record => ({ record_key: record.id })));
  db.replaceRecords.mockResolvedValue([]);
});

describe('manual email persistence', () => {
  it('upserts separate entries into the same authenticated workspace', async () => {
    const records = [{ id: 'tab-one' }, { id: 'tab-two' }];
    const results = await Promise.all(records.map(record => POST(request('POST', record))));
    expect(results.map(result => result.status)).toEqual([200, 200]);
    expect(db.upsertRecords.mock.calls).toEqual(records.map(record => ['emails', 'qa-workspace', [record]]));
    expect(db.replaceRecords).not.toHaveBeenCalled();
  });

  it('does not replace the email collection with a regular save from an old tab', async () => {
    for (const [body, reset] of [[[{ id: 'stale' }], false], [[], false], [[{ id: 'stale' }], true]] as const) {
      expect((await PUT(request('PUT', body, reset))).status).toBe(405);
    }
    expect(db.replaceRecords).not.toHaveBeenCalled();
  });

  it.each(['leads', 'projects', 'client_dna', 'emails'])('retires the legacy Settings reset for %s', async (collection) => {
    const oldClient = new NextRequest('https://qa.example.test/api/data?collection=' + collection, {
      method: 'PUT',
      headers: { 'X-Moses-Reset-Intent': 'workspace-record-reset' },
      body: '[]',
    });
    expect((await PUT(oldClient)).status).toBe(405);
    expect(db.replaceRecords).not.toHaveBeenCalled();
  });

  it('does not allow a read-only member to write or reset', async () => {
    db.getWorkspaceMembership.mockResolvedValue({ role: 'VIEWER' });
    expect((await POST(request('POST', { id: 'from-viewer' }))).status).toBe(403);
    expect((await PUT(request('PUT', [], true))).status).toBe(403);
    expect(db.replaceRecords).not.toHaveBeenCalled();
    expect(db.upsertRecords).not.toHaveBeenCalled();
  });
});

describe('Command messages', () => {
  const message = { id: 'usr-f42972cf-3584-4cc7-b122-50516a5078ec', threadId: 'f42972cf-3584-4cc7-b122-50516a5078ec', sender: 'NATE', text: 'Fictional new chat' };
  const url = 'https://qa.example.test/api/data?collection=messages';
  const write = (method: 'POST' | 'PUT', body: unknown) =>
    new NextRequest(url, { method, body: JSON.stringify(body) });
  it('uses server workspace and sender ownership rather than submitted ownership', async () => {
    const response = await POST(write('POST', { ...message, ownerId: 'other', workspaceId: 'other' }));
    expect(response.status).toBe(200);
    expect(db.upsertRecords).toHaveBeenCalledWith('messages', 'qa-workspace', [
      expect.objectContaining({ id: 'qa-user-' + message.id, threadId: message.threadId, ownerId: 'qa-user' }),
    ]);
  });
  it('does not let outdated tabs bulk-replace chat history', async () => {
    expect((await PUT(write('PUT', []))).status).toBe(405);
    expect(db.replaceRecords).not.toHaveBeenCalled();
  });
  it('uses the signed-in user when listing chats', async () => {
    db.listCommandMessages.mockResolvedValue([]);
    expect((await GET(new NextRequest(url))).status).toBe(200);
    expect(db.listCommandMessages).toHaveBeenCalledWith('qa-workspace', 'qa-user');
  });
});

describe('individual projects', () => {
  const url = 'https://qa.example.test/api/data?collection=projects';
  const version = '2026-12-13T08:20:00.123456+00:00';
  const next = '2026-12-13T08:20:01.123456+00:00';
  const first = { id: 'qa-first-project', client: 'Fictional First', serviceName: 'Test website', status: 'DISCOVERY', serviceCategory: 'WEBSITES' };
  const second = { id: 'qa-second-project', client: 'Fictional Second', serviceName: 'Test portal', status: 'DISCOVERY', serviceCategory: 'WEBSITES' };
  const req = (method: 'PUT' | 'POST', body: unknown, reset = false) => new NextRequest(url, {
    method, body: JSON.stringify(body),
    headers: reset ? { 'X-Moses-Reset-Intent': 'workspace-record-reset' } : {},
  });
  const edit = (project: typeof first, base: string | null, workspaceId = 'qa-workspace') =>
    POST(req('POST', { project, version: base, workspaceId }));

  it('returns project versions and the authenticated workspace', async () => {
    db.listProjects.mockResolvedValue([{ ...first, projectVersion: version }]);
    const response = await GET(new NextRequest(url));
    expect(await response.json()).toMatchObject({ workspaceId: 'qa-workspace', records: [{ ...first, projectVersion: version }] });
    expect(db.listProjects).toHaveBeenCalledWith('qa-workspace');
  });

  it('saves two projects independently and rejects an outdated edit to the same project', async () => {
    const rows = new Map([[first.id, { ...first, projectVersion: version }]]);
    db.writeProject.mockImplementation(async (_workspace: string, record: typeof first, previous: string | null) => {
      const current = rows.get(record.id);
      if (previous === null ? current : current?.projectVersion !== previous) return null;
      const updated = { ...record, projectVersion: next };
      rows.set(record.id, updated);
      return updated;
    });
    const results = await Promise.all([edit({ ...first, client: 'Fictional first updated' }, version), edit(second, null)]);
    expect(results.map(r => r.status)).toEqual([200, 200]);
    expect((await edit(first, version)).status).toBe(409);
    expect([...rows.values()]).toEqual([
      { ...first, client: 'Fictional first updated', projectVersion: next },
      { ...second, projectVersion: next },
    ]);
    expect(db.replaceRecords).not.toHaveBeenCalled();
  });

  it('blocks legacy array writes', async () => {
    expect((await PUT(req('PUT', [first]))).status).toBe(405);
    expect((await PUT(req('PUT', []))).status).toBe(405);
    expect((await PUT(req('PUT', [first], true))).status).toBe(405);
    expect((await POST(req('POST', [first]))).status).toBe(400);
    expect(db.replaceRecords).not.toHaveBeenCalled();
  });

  it('keeps the linked owned task while allowing completion on the project card', async () => {
    const task = { id: 'kickoff-qa', title: 'Confirm scope and agree kickoff', ownerId: 'qa-owner', ownerName: 'QA Owner', completed: false };
    const project = { ...first, id: 'skeem-handoff-qa', sourceLeadId: 'qa-lead', clientProfileId: 'qa-profile', nextAction: task.title, progress: 0, tasks: [task] };
    expect((await edit(project, null)).status).toBe(409);
    db.readDeliveryRecord.mockResolvedValue(project);
    const moved = { ...project, clientProfileId: 'qa-other' };
    const removed = { ...project, tasks: [] };
    expect((await edit(moved, version)).status).toBe(409);
    expect((await edit(removed, version)).status).toBe(409);
    expect(db.writeProject).not.toHaveBeenCalled();
    db.writeProject.mockResolvedValue({ ...project, projectVersion: next });
    const completed = { ...project, tasks: [{ ...task, completed: true }] };
    expect((await edit(completed, version)).status).toBe(200);
    expect(db.writeProject).toHaveBeenCalledExactlyOnceWith('qa-workspace', {
      ...completed, nextAction: 'Plan the first delivery milestone', tasks: [
        { ...task, completed: true },
        { id: 'first-milestone-qa', title: 'Plan the first delivery milestone', ownerId: task.ownerId, ownerName: task.ownerName, completed: false },
      ],
    }, version);
  });

  it('requires the loaded workspace, the previous revision, and a writer membership', async () => {
    expect((await edit(first, version, 'a-different-workspace')).status).toBe(409);
    expect((await edit(first, 'not-a-version')).status).toBe(400);
    expect((await POST(req('POST', { workspaceId: 'qa-workspace', project: first }))).status).toBe(400);
    db.getWorkspaceMembership.mockResolvedValue({ role: 'VIEWER' });
    expect((await edit(first, version)).status).toBe(403);
    expect(db.writeProject).not.toHaveBeenCalled();
  });
});

describe('versioned Client DNA', () => {
  const url = 'https://qa.example.test/api/data?collection=client_dna';
  const version = '2026-12-13T11:20:00.123456+00:00';
  const profile = { id: 'dna-fixture', businessName: 'Fictional client', notes: 'Original' };
  const req = (method: 'POST' | 'PUT', body: unknown, reset = false) => new NextRequest(url, {
    method, body: JSON.stringify(body),
    headers: reset ? { 'X-Moses-Reset-Intent': 'workspace-record-reset' } : {},
  });
  const save = (row: typeof profile, prior: string | null, workspaceId = 'qa-workspace') =>
    POST(req('POST', { workspaceId, profile: row, version: prior }));

  it('loads versioned profiles in the authenticated workspace', async () => {
    db.listClientProfiles.mockResolvedValue([{ ...profile, profileVersion: version }]);
    const response = await GET(new NextRequest(url));
    expect(await response.json()).toEqual({ configured: true, workspaceId: 'qa-workspace', records: [{ ...profile, profileVersion: version }] });
    expect(db.listClientProfiles).toHaveBeenCalledExactlyOnceWith('qa-workspace');
  });

  it('rejects stale full-list saves', async () => {
    expect((await PUT(req('PUT', [profile]))).status).toBe(405);
    expect((await PUT(req('PUT', []))).status).toBe(405);
    expect((await PUT(req('PUT', [profile], true))).status).toBe(405);
    expect(db.replaceRecords).not.toHaveBeenCalled();
  });

  it('passes one scoped record and refuses stale or authorization-mismatched saves', async () => {
    expect((await save(profile, version, 'wrong-workspace')).status).toBe(409);
    expect((await save(profile, 'invalid-version')).status).toBe(400);
    db.getWorkspaceMembership.mockResolvedValueOnce({ role: 'VIEWER' });
    expect((await save(profile, version)).status).toBe(403);
    expect(db.writeClientProfile).not.toHaveBeenCalled();
    db.writeClientProfile.mockResolvedValueOnce(null);
    expect((await save(profile, version)).status).toBe(409);
    expect(db.writeClientProfile).toHaveBeenCalledExactlyOnceWith('qa-workspace',
      expect.objectContaining({ ...profile, updatedAt: expect.any(String) }), version);
  });
});

describe('versioned lead persistence', () => {
  const url = 'https://qa.example.test/api/data?collection=leads';
  const version = '2026-12-13T12:00:00.000Z';
  const lead = { id: 'fictional-lead', business: 'Fictional Studio', status: 'NEW' };
  const write = (body: unknown) => POST(new NextRequest(url, { method: 'POST', body: JSON.stringify(body) }));
  const payload = { workspaceId: 'qa-workspace', lead, version };
  beforeEach(() => {
    db.readLeadRow.mockResolvedValue({ ...lead, leadVersion: version });
    db.writeLeadRow.mockImplementation(async (_workspace, record) => ({ ...record, leadVersion: '2026-12-13T12:01:00.000Z' }));
    vi.mocked(conceptChangeAllowed).mockReturnValue({ ok: true });
  });
  it('pins the previous version and persists a real saved record', async () => {
    const result = await write(payload);
    expect(result.status).toBe(200);
    expect((await result.json()).record.leadVersion).not.toBe(version);
    expect(db.writeLeadRow).toHaveBeenCalledExactlyOnceWith('qa-workspace', lead, version);
  });
  it('refuses a stale version, another workspace and legacy list writes', async () => {
    expect((await write({ ...payload, version: '2026-12-12T12:00:00.000Z' })).status).toBe(409);
    expect((await write({ ...payload, workspaceId: 'other' })).status).toBe(409);
    expect((await write([lead])).status).toBe(400);
    expect((await PUT(new NextRequest(url, { method: 'PUT', body: JSON.stringify([lead]) }))).status).toBe(405);
    expect(db.writeLeadRow).not.toHaveBeenCalled();
    expect(db.replaceRecords).not.toHaveBeenCalled();
  });
  it('does not allow recording verified payment and Won in one request', async () => {
    expect((await write({ ...payload, lead: { ...lead, status: 'WON', paymentVerificationStatus: 'VERIFIED' } })).status).toBe(403);
    expect(db.writeLeadRow).not.toHaveBeenCalled();
  });
  it.each([
    { contactRestriction: 'OPT_OUT', nextAction: 'Do not contact — opt-out recorded' },
    { notes: 'Do not contact this prospect.' },
    { nextAction: 'Do not contact until invited.' },
  ])('refuses new concept requests, approvals and follow-up dates while contact is restricted', async restriction => {
    const held = { ...lead, ...restriction, conceptStatus: 'NONE', followUpDate: '' };
    db.readLeadRow.mockResolvedValue({ ...held, leadVersion: version });
    for (const patch of [{ conceptStatus: 'REQUESTED' }, { conceptStatus: 'APPROVED' }, { followUpDate: '2026-12-30' }]) {
      expect((await write({ ...payload, lead: { ...held, ...patch } })).status).toBe(403);
    }
    // Clearing a restriction and scheduling contact must be separate writes.
    expect((await write({ ...payload, lead: { ...lead, contactRestriction: 'NONE', followUpDate: '2026-12-30' } })).status).toBe(403);
    expect(db.writeLeadRow).not.toHaveBeenCalled();
    expect((await write({ ...payload, lead: { ...held, business: 'Renamed fictional studio' } })).status).toBe(200);
  });
  it('allows recording an opt-out and clearing an old follow-up date without altering concept history', async () => {
    const existing = { ...lead, conceptStatus: 'REQUESTED', followUpDate: '2026-12-30' };
    db.readLeadRow.mockResolvedValue({ ...existing, leadVersion: version });
    expect((await write({ ...payload, lead: { ...existing, contactRestriction: 'OPT_OUT', nextAction: 'Do not contact — opt-out recorded', followUpDate: '' } })).status).toBe(200);
  });
  it('keeps workspace role and concept checks on a versioned write', async () => {
    db.getWorkspaceMembership.mockResolvedValue({ role: 'MEMBER' });
    expect((await write({ ...payload, lead: { ...lead, paymentVerificationStatus: 'VERIFIED' } })).status).toBe(403);
    vi.mocked(conceptChangeAllowed).mockReturnValue({ ok: false, reason: 'Concept approval requires the platform admin.' });
    expect((await write({ ...payload, lead: { ...lead, conceptStatus: 'APPROVED' } })).status).toBe(403);
    expect(db.writeLeadRow).not.toHaveBeenCalled();
  });
});

describe('targeted Outreach and Activity persistence', () => {
  const url = (collection: string) => 'https://qa.example.test/api/data?collection=' + collection;
  const req = (collection: string, method: 'GET' | 'PUT' | 'POST', body?: unknown) =>
    new NextRequest(url(collection), { method, ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
  const workspaceId = 'qa-workspace';
  const row = { id: 'qa-draft', status: 'DRAFT', content: 'Fictional' };
  const recordVersion = '2026-12-14T19:28:45.123456Z';
  const stored = { ...row, recordVersion };
  it('loads exact workspace versions and rejects old bulk saves on both lists', async () => {
    db.listTimelineRows.mockResolvedValue([stored]);
    for (const collection of ['outreach','activities']) {
      expect(await (await GET(req(collection, 'GET'))).json()).toMatchObject({ workspaceId, records: [stored] });
      expect(db.listTimelineRows).toHaveBeenLastCalledWith(collection, workspaceId);
      expect((await PUT(req(collection, 'PUT', [row]))).status).toBe(405);
    }
    expect(db.replaceRecords).not.toHaveBeenCalled();
  });
  it('uses a versioned save and preserves the server revision', async () => {
    db.writeTimelineRow.mockResolvedValue(stored);
    expect(await (await POST(req('outreach', 'POST', { workspaceId, record: stored, version: recordVersion }))).json()).toMatchObject({ record: stored });
    expect(db.writeTimelineRow).toHaveBeenCalledWith('outreach', workspaceId, row, recordVersion);
  });
  it('acknowledges an exact retry but never treats a different stored value as saved', async () => {
    db.writeTimelineRow.mockResolvedValue(null);
    db.readTimelineRow.mockResolvedValue(stored);
    const post = (record: object) => POST(req('outreach', 'POST', { workspaceId, record, version: null }));
    expect((await post(row)).status).toBe(200);
    expect((await post({ ...row, content: 'Different' })).status).toBe(409);
    expect(db.readTimelineRow).toHaveBeenLastCalledWith('outreach', workspaceId, row.id);
  });
  it('refuses activity edits and saves after a workspace switch', async () => {
    expect((await POST(req('activities','POST',{workspaceId,record:row,version:recordVersion}))).status).toBe(400);
    expect((await POST(req('outreach','POST',{workspaceId:'changed',record:row,version:null}))).status).toBe(409);
    expect(db.writeTimelineRow).not.toHaveBeenCalled();
  });
});

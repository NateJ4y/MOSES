import { beforeEach, describe, expect, it, vi } from 'vitest';
const db = vi.hoisted(() => ({
  dbConfigured: true,
  getAuthenticatedUser: vi.fn(),
  getWorkspaceMembership: vi.fn(),
  resolveWorkspaceForUser: vi.fn(),
  listRecords: vi.fn(),
  listOpenPipelineFollowUps: vi.fn(),
  readFollowUpLeads: vi.fn(),
  upsertRecords: vi.fn(),
  findWorkspaceRecord: vi.fn(),
  isSameOriginRequest: vi.fn(),
  WorkspaceAuthorizationError: class extends Error {}
}));
vi.mock('@/lib/db/server', () => db);
const suggest = vi.hoisted(() => vi.fn());
vi.mock('@/lib/ai/follow-up-title', () => ({ suggestFollowUpTitle: suggest }));
import { POST, GET } from './route';
const host = 'https://example.test';
const task = { action: 'create', id: 'follow-up-1', leadId: 'lead-1', title: 'Follow up', dueDate: '2028-02-29' };
const post = (payload: object) => POST(new Request(host + '/api/follow-ups', { method: 'POST', body: JSON.stringify(payload) }));
beforeEach(() => {
  vi.resetAllMocks();
  db.getAuthenticatedUser.mockResolvedValue({ id: 'qa-owner', user_metadata: { moses_name: 'QA' } });
  db.resolveWorkspaceForUser.mockResolvedValue('workspace-a');
  db.getWorkspaceMembership.mockResolvedValue({ role: 'OWNER' });
  db.isSameOriginRequest.mockReturnValue(true);
  db.readFollowUpLeads.mockResolvedValue(new Map([[task.leadId, { business: 'QA Lead' }]]));
  db.findWorkspaceRecord.mockImplementation(async (collection: string) => collection === 'leads' ? { business: 'QA Lead' } : null);
  db.upsertRecords.mockImplementation(async (_collection, _workspace, records) => records.map((data: {id: string}) => ({ record_key: data.id, data })));
});
describe('confirmed lead follow-up actions', () => {
  it('uses the authenticated workspace and owner, not browser claims', async () => {
    const result = await post({ ...task, ownerId: 'other', workspaceId: 'other' });
    expect(result.status).toBe(200);
    expect(db.findWorkspaceRecord).toHaveBeenCalledWith('leads', 'workspace-a', task.leadId);
    expect(db.upsertRecords).toHaveBeenCalledWith('tasks', 'workspace-a', [expect.objectContaining({ ownerId: 'qa-owner', business: 'QA Lead', status: 'OPEN' })]);
  });
  it.each([{ archivedAt: 'today', business: 'QA' }, null, { business: 'QA', contactRestriction: 'OPT_OUT' }])(
    'does not create a task for an unavailable or opted-out lead', async lead => {
      db.findWorkspaceRecord.mockImplementation(async col => col === 'leads' ? lead : null);
      expect((await post(task)).status).toBe(lead?.contactRestriction ? 409 : 404);
      expect(db.upsertRecords).not.toHaveBeenCalled();
    });
  it.each([{ notes: 'Inbound note. Do not contact until further notice.' }, { nextAction: 'Do not contact' }])(
    'keeps a recorded do-not-contact instruction consistent across task actions', async entry => {
      const lead = { business: 'QA Lead', ...entry };
      const saved = { ...task, kind: 'lead-follow-up', ownerId: 'qa-owner', status: 'OPEN' };
      db.findWorkspaceRecord.mockImplementation(async col => col === 'leads' ? lead : null);
      expect((await post(task)).status).toBe(409);
      expect((await post({ action: 'suggest', leadId: task.leadId })).status).toBe(409);
      expect(suggest).not.toHaveBeenCalled();
      db.findWorkspaceRecord.mockImplementation(async col => col === 'leads' ? lead : saved);
      expect((await post({ ...task, action: 'edit' })).status).toBe(409);
      expect((await post({ id: task.id, action: 'status', status: 'OPEN' })).status).toBe(409);
      db.listRecords.mockResolvedValue([saved]);
      db.readFollowUpLeads.mockResolvedValue(new Map([[task.leadId, lead]]));
      expect((await (await GET()).json()).records).toEqual([{ ...saved, hold: 'DO_NOT_CONTACT' }]);
      expect(db.upsertRecords).not.toHaveBeenCalled();
    });
  it('denies viewer writes and cross-origin writes', async () => {
    db.getWorkspaceMembership.mockResolvedValue({ role: 'VIEWER' });
    expect((await post(task)).status).toBe(403);
    db.isSameOriginRequest.mockReturnValue(false);
    expect((await post(task)).status).toBe(403);
    expect(db.upsertRecords).not.toHaveBeenCalled();
  });
  it('prevents a member editing someone else’s task and keeps repeated confirmations idempotent', async () => {
    const saved = { ...task, kind: 'lead-follow-up', ownerId: 'qa-owner', status: 'OPEN' };
    db.getWorkspaceMembership.mockResolvedValue({ role: 'MEMBER' });
    db.findWorkspaceRecord.mockResolvedValue(saved);
    expect((await post(task)).status).toBe(200);
    db.findWorkspaceRecord.mockResolvedValue({ ...saved, ownerId: 'different-user' });
    expect((await post({ id: task.id, action: 'status', status: 'DONE' })).status).toBe(403);
    expect(db.upsertRecords).not.toHaveBeenCalled();
  });
  it('suggests an AI title without performing a write', async () => {
    suggest.mockResolvedValue('Confirm owner for quote requests');
    const result = await post({ action: 'suggest', leadId: task.leadId });
    expect((await result.json()).title).toBe('Confirm owner for quote requests');
    expect(db.upsertRecords).not.toHaveBeenCalled();
  });
  it('returns only eligible scoped dates for the board, without exposing task bodies', async () => {
    db.listOpenPipelineFollowUps.mockResolvedValue([
      { ...task, kind: 'lead-follow-up', status: 'OPEN', dueDate: '2028-02-28' },
      { ...task, kind: 'lead-follow-up', status: 'DONE', dueDate: '2028-02-27' },
      { ...task, kind: 'lead-follow-up', status: 'OPEN' },
      { ...task, leadId: 'other', kind: 'lead-follow-up', status: 'OPEN' },
    ]);
    const request = new Request(host + '/api/follow-ups?priorityWorkspace=workspace-a');
    const response = await GET(request);
    expect(response.headers.get('Cache-Control')).toBe('no-store');
    expect(await response.json()).toEqual({ workspaceId: 'workspace-a', calendarDates: [[task.leadId, '2028-02-28']] });
    expect(db.listOpenPipelineFollowUps).toHaveBeenCalledWith('workspace-a', request.signal);
    expect(db.listRecords).not.toHaveBeenCalled();
    db.listOpenPipelineFollowUps.mockClear();
    expect((await GET(new Request(host + '/api/follow-ups?priorityWorkspace=other'))).status).toBe(409);
    expect(db.listOpenPipelineFollowUps).not.toHaveBeenCalled();
    db.listOpenPipelineFollowUps.mockRejectedValue(new Error('Unexpected page interruption'));
    expect((await GET(request)).status).toBe(500);
    expect(db.upsertRecords).not.toHaveBeenCalled();
  });
  it('lists only follow-ups in the resolved workspace', async () => {
    db.listRecords.mockResolvedValue([{ kind: 'lead-follow-up', id: task.id, leadId: task.leadId }, { kind: 'other' }]);
    const result = await GET();
    expect(db.listRecords).toHaveBeenCalledWith('tasks', 'workspace-a');
    expect((await result.json()).records).toEqual([{ kind: 'lead-follow-up', id: task.id, leadId: task.leadId }]);
  });
  it('keeps history, and returns a hold for archived, opted-out and missing lead records', async () => {
    const rows = ['lead-1', 'lead-2', 'lead-3', 'lead-4'].map(leadId => ({ kind: 'lead-follow-up', leadId, status: 'OPEN' }));
    db.listRecords.mockResolvedValue(rows);
    db.readFollowUpLeads.mockResolvedValue(new Map([
      ['lead-1', { business: 'Active' }],
      ['lead-2', { business: 'Archived', archivedAt: '2026-12-13' }],
      ['lead-3', { business: 'Opted out', contactRestriction: 'OPT_OUT' }],
    ]));
    const records = (await (await GET()).json()).records;
    expect(db.readFollowUpLeads).toHaveBeenCalledWith('workspace-a', rows.map(row => row.leadId));
    expect(records.map((row: {hold?: string}) => row.hold)).toEqual([undefined, 'LEAD_ARCHIVED', 'DO_NOT_CONTACT', 'LEAD_UNAVAILABLE']);
    expect(records.every((row: {status: string}) => row.status === 'OPEN')).toBe(true);
    expect(db.upsertRecords).not.toHaveBeenCalled();
  });
  it.each([
    [{ business: 'Archived', archivedAt: '2026-12-13' }, 404],
    [{ business: 'Opted out', contactRestriction: 'OPT_OUT' }, 409],
    [null, 404],
  ])('blocks reopen and reschedule while allowing completion or archive', async (lead, code) => {
    const saved = { ...task, kind: 'lead-follow-up', ownerId: 'qa-owner', status: 'OPEN' };
    db.findWorkspaceRecord.mockImplementation(async col => col === 'leads' ? lead : saved);
    expect((await post({ id: task.id, action: 'status', status: 'OPEN' })).status).toBe(code);
    expect((await post({ ...task, action: 'edit' })).status).toBe(code);
    expect(db.upsertRecords).not.toHaveBeenCalled();
    expect((await post({ id: task.id, action: 'status', status: 'DONE' })).status).toBe(200);
    expect((await post({ id: task.id, action: 'status', status: 'ARCHIVED' })).status).toBe(200);
  });

});

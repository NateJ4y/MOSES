import { beforeEach, describe, expect, it, vi } from 'vitest';
const db = vi.hoisted(() => ({
  dbConfigured: true,
  getAuthenticatedUser: vi.fn(),
  getWorkspaceMembership: vi.fn(),
  resolveWorkspaceForUser: vi.fn(),
  listRecords: vi.fn(),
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
  it('lists only follow-ups in the resolved workspace', async () => {
    db.listRecords.mockResolvedValue([{ kind: 'lead-follow-up', id: task.id }, { kind: 'other' }]);
    const result = await GET();
    expect(db.listRecords).toHaveBeenCalledWith('tasks', 'workspace-a');
    expect((await result.json()).records).toEqual([{ kind: 'lead-follow-up', id: task.id }]);
  });
});

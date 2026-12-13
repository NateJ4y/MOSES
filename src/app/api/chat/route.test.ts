import { beforeEach, describe, expect, it, vi } from 'vitest';
const state = vi.hoisted(() => ({
  dbConfigured: true, getAuthenticatedUser: vi.fn(), getWorkspaceMembership: vi.fn(), resolveWorkspaceForUser: vi.fn(),
  listRecords: vi.fn(), listCommandMessages: vi.fn(), searchWorkspaceRecords: vi.fn(), getWorkspaceDisplayName: vi.fn(), isSameOriginRequest: vi.fn(),
  WorkspaceAuthorizationError: class extends Error {}, generate: vi.fn()
}));
vi.mock('@/lib/db/server', () => state);
vi.mock('@/lib/ai', async () => ({
  ...await import('../../../lib/ai/context'),
  ...await import('../../../lib/ai/types'),
  generateMosesResponse: state.generate
}));
import { POST } from './route';
const ask = (payload: object) => POST(new Request('https://qa.example/api/chat', {method:'POST', body: JSON.stringify(payload)}));
beforeEach(() => {
  vi.resetAllMocks();
  state.isSameOriginRequest.mockReturnValue(true);
  state.getAuthenticatedUser.mockResolvedValue({id:'qa1',user_metadata:{moses_name:'Nate QA'}});
  state.resolveWorkspaceForUser.mockResolvedValue('own-workspace');
  state.getWorkspaceMembership.mockResolvedValue({role:'OWNER'});
  state.listRecords.mockImplementation(async (collection: string, workspaceId: string) => {
    if (workspaceId !== 'own-workspace') return [{id:'bad',title:'Other workspace record'}];
    return collection === 'memory' ? [{id:'m1',rule:'Short answers'}, {id:'m2', ownerId:'different-person', rule:'A different person’s preference'}] : [];
  });
  state.listCommandMessages.mockResolvedValue([]);
  state.searchWorkspaceRecords.mockResolvedValue([]);
  state.getWorkspaceDisplayName.mockResolvedValue('QA Workspace');
  state.generate.mockResolvedValue({reply:'QA'});
});
describe('workspace Command route', () => {
  it('gets all collections for a broad request, only in the authenticated workspace', async () => {
    const response = await ask({message:'Give me an entire workspace overview of Atlas Studio',workspaceId:'other-workspace',records:[{title:'Injected data'}]});
    expect(response.status).toBe(200);
    expect(state.resolveWorkspaceForUser).toHaveBeenCalledWith('qa1');
    const ctx = state.generate.mock.calls[0][1];
    expect(ctx.workspace).toEqual({name:'QA Workspace',role:'OWNER'});
    expect(ctx.collections.memory.records[0].rule).toBe('Short answers');
    expect(ctx.collections.memory.records).toHaveLength(1);
    expect(Object.keys(ctx.collections)).toHaveLength(22);
    expect((await response.json()).contextDiagnostics.queriedCollections).toHaveLength(22);
    expect(state.listRecords.mock.calls.every(call=>call[1] === 'own-workspace')).toBe(true);
    expect(state.searchWorkspaceRecords.mock.calls.every(call=>call[1] === 'own-workspace')).toBe(true);
    expect(JSON.stringify(ctx)).not.toContain('Injected data');
  });
  it('touches no workspace records and does not call the model without membership', async () => {
    state.getWorkspaceMembership.mockResolvedValue(null);
    expect((await ask({message:'show all records'})).status).toBe(403);
    expect(state.listRecords).not.toHaveBeenCalled();
    expect(state.searchWorkspaceRecords).not.toHaveBeenCalled();
    expect(state.generate).not.toHaveBeenCalled();
  });
});

it('reads chat history for the authenticated user and selected chat, without searching every chat', async () => {
  const id = 'f42972cf-3584-4cc7-b122-50516a5078ec';
  state.listCommandMessages.mockResolvedValue([{ id: 'mine', text: 'Only in this chat' }]);
  const response = await ask({ message: 'Review this chat conversation', threadId: id, workspaceId: 'another', userId: 'another' });
  expect(response.status).toBe(200);
  expect(state.listCommandMessages).toHaveBeenCalledWith('own-workspace', 'qa1', id, expect.any(Number), expect.anything());
  expect(state.listRecords.mock.calls.every(call => call[0] !== 'messages')).toBe(true);
  expect(state.searchWorkspaceRecords.mock.calls.every(call => call[0] !== 'messages')).toBe(true);
  expect(state.generate.mock.calls[0][1].collections.messages.records[0].text).toBe('Only in this chat');
});

it('does not silently load legacy messages for missing or malformed thread IDs', async () => {
  await ask({ message: 'Fresh question' });
  await ask({ message: 'Another fresh question', threadId: 'not-a-chat-id' });
  const threads = state.listCommandMessages.mock.calls.map(call => call[2]);
  expect(new Set(threads).size).toBe(2);
  for (const thread of threads) expect(thread).toMatch(/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i);
});

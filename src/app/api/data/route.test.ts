import { NextRequest } from 'next/server';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const db = vi.hoisted(() => ({
  dbConfigured: true,
  getAuthenticatedUser: vi.fn(),
  getWorkspaceMembership: vi.fn(),
  resolveWorkspaceForUser: vi.fn(),
  listRecords: vi.fn(),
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

  it('preserves the existing explicit Settings reset', async () => {
    expect((await PUT(request('PUT', [], true))).status).toBe(200);
    expect(db.replaceRecords).toHaveBeenCalledExactlyOnceWith('emails', 'qa-workspace', []);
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

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
const db = vi.hoisted(() => ({
  dbConfigured: true,
  getAuthenticatedUser: vi.fn(),
  resolveWorkspaceForUser: vi.fn(),
  getWorkspaceMembership: vi.fn(),
  isSameOriginRequest: vi.fn(),
  WorkspaceAuthorizationError: class extends Error {},
}));
vi.mock('@/lib/db/server', () => db);
import { POST } from './route';

const fetchStub = vi.fn();
const request = () => POST(new Request('https://moses.example.test/api/workflows/execute', {
  method: 'POST', body: JSON.stringify({ nodes: [], edges: [] }),
}));

beforeEach(() => {
  vi.resetAllMocks();
  vi.stubGlobal('fetch', fetchStub);
  vi.stubEnv('N8N_WEBHOOK_URL', 'https://workflow.example.test/fixture');
  db.isSameOriginRequest.mockReturnValue(true);
  db.getAuthenticatedUser.mockResolvedValue({ id: 'fixture-user' });
  db.resolveWorkspaceForUser.mockResolvedValue('fixture-workspace');
  db.getWorkspaceMembership.mockResolvedValue({ role: 'OWNER' });
});
afterEach(() => { vi.unstubAllGlobals(); vi.unstubAllEnvs(); });

describe('workflow request status', () => {
  it.each([200, 202, 204])('reports HTTP %s as accepted, not executed', async code => {
    fetchStub.mockResolvedValue(new Response(null, { status: code }));
    const result = await request();
    expect(result.status).toBe(200);
    expect(await result.json()).toMatchObject({ status: 'ACCEPTED', upstreamStatus: code });
    expect(fetchStub).toHaveBeenCalledTimes(1);
  });
  it('does not report upstream failure as acceptance', async () => {
    fetchStub.mockResolvedValue(new Response(null, { status: 500 }));
    const result = await request();
    expect(result.status).toBe(502);
    expect(await result.json()).toMatchObject({ status: 'ERROR' });
  });
  it('does not make a request when unconfigured', async () => {
    vi.stubEnv('N8N_WEBHOOK_URL', '');
    const result = await request();
    expect(result.status).toBe(503);
    expect(await result.json()).toMatchObject({ status: 'NOT CONNECTED' });
    expect(fetchStub).not.toHaveBeenCalled();
  });
});

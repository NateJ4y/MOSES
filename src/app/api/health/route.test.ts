import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const state = vi.hoisted(() => ({ configured: true, dbRequest: vi.fn() }));
vi.mock('@/lib/db/server', () => ({
  get dbConfigured() { return state.configured; },
  dbRequest: state.dbRequest
}));
import { GET } from './route';

beforeEach(() => {
  state.configured = true;
  state.dbRequest.mockReset().mockResolvedValue([]);
  vi.stubEnv('GROQ_API_KEY', 'fixture-only');
});
afterEach(() => vi.unstubAllEnvs());

describe('public liveness and core checks', () => {
  it('reports bounded successful checks without claiming live AI connectivity', async () => {
    const response = await GET();
    expect(response.status).toBe(200);
    expect(response.headers.get('cache-control')).toBe('no-store');
    expect(await response.json()).toMatchObject({
      status: 'ONLINE', coreChecks: 'PASS', aiCore: 'CONFIGURED',
      aiConnectivity: 'NOT_TESTED', database: 'CONNECTED'
    });
    expect(state.dbRequest).toHaveBeenCalledWith('workspaces?select=id&limit=1', {
      method: 'GET', signal: expect.any(AbortSignal)
    });
    expect(state.dbRequest.mock.calls[0][1].signal.aborted).toBe(false);
  });

  it.each(['', '  ', 'MY_GROQ_API_KEY', 'YOUR_GROQ_API_KEY', ' YOUR_GROQ_API_KEY '])(
    'treats missing or placeholder key as unconfigured (%s)', async (key) => {
      vi.stubEnv('GROQ_API_KEY', key);
      expect(await (await GET()).json()).toMatchObject({
        coreChecks: 'INCOMPLETE', aiCore: 'NOT_CONFIGURED', aiConnectivity: 'NOT_TESTED'
      });
    }
  );

  it('does not probe absent database configuration', async () => {
    state.configured = false;
    expect(await (await GET()).json()).toMatchObject({
      status: 'ONLINE', coreChecks: 'INCOMPLETE', database: 'NOT_CONFIGURED'
    });
    expect(state.dbRequest).not.toHaveBeenCalled();
  });

  it('keeps provider diagnostics out of the public response on DB failure', async () => {
    state.dbRequest.mockRejectedValue(new Error('fixture-secret-detail'));
    const response = await GET();
    expect(response.status).toBe(200);
    const body = await response.text();
    expect(JSON.parse(body)).toMatchObject({ coreChecks: 'INCOMPLETE', database: 'ERROR' });
    expect(body).not.toContain('fixture-secret-detail');
  });

  it('rejects an unexpected successful transport payload', async () => {
    state.dbRequest.mockResolvedValue({ invalid: true });
    expect(await (await GET()).json()).toMatchObject({
      coreChecks: 'INCOMPLETE', database: 'ERROR'
    });
  });
});

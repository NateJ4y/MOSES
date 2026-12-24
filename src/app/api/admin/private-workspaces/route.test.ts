import { beforeEach, describe, expect, it, vi } from 'vitest';

const { authorize, db, email } = vi.hoisted(() => ({
  authorize: vi.fn(), db: vi.fn(), email: vi.fn(),
}));
vi.mock('@/lib/db/server', () => ({ requirePlatformAdmin: authorize, isSameOriginRequest: (r: Request) => r.headers.get("Origin") === new URL(r.url).origin, dbRequest: db, getAuthUserEmail: email }));
import { GET, PATCH } from './route';

const uuid = (n: number) => '10000000-0000-0000-0000-' + String(n).padStart(12, '0');
const workspace = (n: number) => ({ id: uuid(n), name: 'QA Studio', personal_user_id: uuid(n + 30), owner_id: uuid(n + 30), updated_at:'2026-12-20T09:00:00.123456+00:00' });
const fetchDirectory = (query = '') => GET(new Request('https://moses.invalid/api/admin/private-workspaces' + query));

beforeEach(() => {
  vi.resetAllMocks();
  authorize.mockResolvedValue({ user: { id: uuid(99) } });
});

describe('private workspace directory', () => {
  it.each([401, 403])('denies ordinary access (%d) before loading any workspace or email', async status => {
    authorize.mockResolvedValue({ status, error: 'Admin required' });
    const response = await fetchDirectory();
    expect(response.status).toBe(status);
    expect(db).not.toHaveBeenCalled();
    expect(email).not.toHaveBeenCalled();
    expect(response.headers.get('Cache-Control')).toBe('private, no-store');
  });

  it('reports access and approvals only for each private workspace’s exact owner, even for identical names', async () => {
    const one = workspace(1), two = workspace(2), three = workspace(3);
    const date = '2026-12-15T11:00:00Z';
    db.mockResolvedValueOnce([one, two, { ...three, owner_id: uuid(90) }])
      .mockResolvedValueOnce([
        { workspace_id: one.id, user_id: two.personal_user_id, role: 'owner', status: 'active' },
        { workspace_id: one.id, user_id: one.personal_user_id, role: 'owner', status: 'suspended' },
        { workspace_id: two.id, user_id: two.personal_user_id, role: 'owner', status: 'active' },
        { workspace_id: three.id, user_id: three.personal_user_id, role: 'owner', status: 'active' },
      ])
      .mockResolvedValueOnce([
        { workspace_id: one.id, user_id: two.personal_user_id, decided_at: date },
        { workspace_id: two.id, user_id: two.personal_user_id, decided_at: date },
      ]);
    email.mockResolvedValueOnce(null).mockResolvedValueOnce('qa@example.invalid').mockResolvedValueOnce(null);
    const response = await fetchDirectory();
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ adminId:uuid(99),nextCursor: null, workspaces: [
      { id: one.id, name: one.name, version:one.updated_at,access: 'suspended', ownerEmail: null, approvedAt: null },
      { id: two.id, name: two.name, version:two.updated_at,access: 'active', ownerEmail: 'qa@example.invalid', approvedAt: date },
      { id: three.id, name: three.name, version:three.updated_at,access: 'check', ownerEmail: null, approvedAt: null },
    ] });
    expect(new URLSearchParams(db.mock.calls[0][0].split('?')[1]).get('personal_user_id')).toBe('not.is.null');
    expect(db.mock.calls.every(call => call.length === 1)).toBe(true);
  });

  it('paginates on stable IDs, limits owner lookups, and searches by literal name', async () => {
    db.mockResolvedValueOnce(Array.from({ length: 16 }, (_, i) => workspace(i + 1)))
      .mockResolvedValueOnce([]).mockResolvedValueOnce([]);
    email.mockResolvedValue(null);
    const query = new URLSearchParams({ name: 'QA [North]*', after: uuid(0) });
    const response = await fetchDirectory('?' + query);
    const data = await response.json();
    expect(data.workspaces).toHaveLength(15);
    expect(data.nextCursor).toBe(uuid(15));
    expect(email).toHaveBeenCalledTimes(15);
    const params = new URLSearchParams(db.mock.calls[0][0].split('?')[1]);
    expect(params.get('id')).toBe('gt.' + uuid(0));
    expect(params.get('name')).toBe('imatch.QA \\[North\\]\\*');
  });

  it('distinguishes empty results from lookup failures', async () => {
    db.mockResolvedValueOnce([]);
    expect(await (await fetchDirectory()).json()).toEqual({ adminId:uuid(99),workspaces: [], nextCursor: null });
    db.mockResolvedValueOnce([workspace(1)]).mockRejectedValueOnce(new Error('internal provider details')).mockResolvedValueOnce([]);
    const failed = await fetchDirectory();
    expect(failed.status).toBe(503);
    expect(await failed.json()).toEqual({ error: 'Could not load private workspaces.' });
    expect(email).not.toHaveBeenCalled();
  });
});

const version = '2026-12-20T09:00:00.123456+00:00';
const current = '2026-12-20T09:00:00.123458+00:00';
const rename = (origin = 'https://moses.invalid', fields = {}) => PATCH(new Request('https://moses.invalid/api/admin/private-workspaces', {
  method: 'PATCH', headers: { Origin: origin, 'Content-Type': 'application/json' },
  body: JSON.stringify({ id: uuid(1), name: '  Sample Workshop  ', version,expectedAdminId:uuid(99), ...fields }),
}));

describe('rename private workspace', () => {
  it('keeps same-origin and platform-admin checks before the write', async () => {
    expect((await rename('https://other.invalid')).status).toBe(403);
    authorize.mockResolvedValue({ user: null, status: 403, error: 'Admin only' });
    expect((await rename()).status).toBe(403);
    expect(db).not.toHaveBeenCalled();
  });

  it('changes only the name, with exact ID, private scope and unrounded version', async () => {
    db.mockResolvedValueOnce([{ id: uuid(1), name: 'Sample Workshop', updated_at: current }]);
    const response = await rename();
    expect(await response.json()).toEqual({ adminId:uuid(99),workspace: { id: uuid(1), name: 'Sample Workshop', version: current } });
    expect(response.status).toBe(200);
    const [url, init] = db.mock.calls[0];
    const filters = new URLSearchParams(url.split('?')[1]);
    expect(filters.get('id')).toBe('eq.' + uuid(1));
    expect(filters.get('personal_user_id')).toBe('not.is.null');
    expect(filters.get('updated_at')).toBe('eq.' + version);
    expect(init).toEqual({ method: 'PATCH', headers: { Prefer: 'return=representation' }, body: '{"name":"Sample Workshop"}' });
    expect(db).toHaveBeenCalledTimes(1);
  });

  it('returns the latest name on a stale edit without retrying the mutation', async () => {
    db.mockResolvedValueOnce([]).mockResolvedValueOnce([{ id: uuid(1), name: 'Other admin’s name', updated_at: current }]);
    const response = await rename();
    expect(response.status).toBe(409);
    expect((await response.json()).latest).toEqual({ name: 'Other admin’s name', version: current });
    expect(db.mock.calls[1]).toHaveLength(1);
    expect(new URLSearchParams(db.mock.calls[1][0].split('?')[1]).get('personal_user_id')).toBe('not.is.null');
  });

  it('does not treat missing or unconfirmed rows as a save', async () => {
    db.mockResolvedValueOnce([]).mockResolvedValueOnce([]);
    expect((await rename()).status).toBe(404);
    db.mockResolvedValueOnce([{ id: uuid(1), name: 'Sample Workshop', updated_at: version }]);
    expect((await rename()).status).toBe(503);
  });

  it('rejects empty names and invalid versions without touching data', async () => {
    expect((await rename(undefined, { name: ' ' })).status).toBe(400);
    expect((await rename(undefined, { version: 'obsolete' })).status).toBe(400);
    expect(db).not.toHaveBeenCalled();
  });
});

it('blocks stale or unbound administrator before any mutation',async()=>{
 for(const expectedAdminId of [undefined,uuid(98)])expect((await rename(undefined,{expectedAdminId})).status).toBe(409);
 expect(db).not.toHaveBeenCalled();
});
it('rejects malformed directory records and duplicate membership rows instead of false empty',async()=>{
 db.mockResolvedValueOnce([{...workspace(1),updated_at:null}]);
 expect((await fetchDirectory()).status).toBe(503);
 const w=workspace(1),m={workspace_id:w.id,user_id:w.personal_user_id,role:'owner',status:'active'};
 db.mockResolvedValueOnce([w]).mockResolvedValueOnce([m,m]).mockResolvedValueOnce([]);
 expect((await fetchDirectory()).status).toBe(503);
 expect(email).not.toHaveBeenCalled();
});
it('does not expose malformed current rows as a retryable conflict',async()=>{
 db.mockResolvedValueOnce([]).mockResolvedValueOnce([{id:uuid(2),name:'wrong',updated_at:current}]);
 expect((await rename()).status).toBe(503);
 expect(db).toHaveBeenCalledTimes(2);
});

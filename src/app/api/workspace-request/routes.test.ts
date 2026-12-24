import { beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  dbRequest: vi.fn(), getAuthenticatedUser: vi.fn(), getAuthUserEmail: vi.fn(),
  isSameOriginRequest: vi.fn(), requirePlatformAdmin: vi.fn(),
}));
vi.mock('@/lib/db/server', () => ({ ...mocks, dbConfigured: true }));
import { GET as readRequest, POST as submit } from './route';
import { GET as listRequests, POST as decide } from '../admin/workspace-requests/route';

const userId = '00000000-0000-0000-0000-000000000001';
const adminId = '00000000-0000-0000-0000-000000000002';
function post(body: unknown) {
  return new Request('https://example.test/api/workspace-request', {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body),
  });
}

beforeEach(() => {
  vi.resetAllMocks();
  mocks.isSameOriginRequest.mockReturnValue(true);
  mocks.getAuthenticatedUser.mockResolvedValue({ id: userId, email_confirmed_at: '2026-12-04', user_metadata: { moses_name: '  Chosen  Name ' } });
});

describe('private workspace requests', () => {
  it('only reads the signed-in user request', async () => {
    mocks.dbRequest.mockResolvedValue([]);
    expect((await readRequest()).status).toBe(200);
    expect(mocks.dbRequest).toHaveBeenCalledWith(expect.stringContaining('user_id=eq.' + userId));
  });

  it('uses the signup name, ties ownership to the session, and does not overwrite previous requests', async () => {
    mocks.dbRequest.mockResolvedValueOnce(undefined).mockResolvedValueOnce([{ requested_name: 'Chosen Name', status: 'pending' }]);
    expect((await submit(post({ expectedUserId:userId,name: 'Ignore override', userId: adminId, status: 'approved' }))).status).toBe(200);
    const [, init] = mocks.dbRequest.mock.calls[0];
    expect(init.headers.Prefer).toContain('ignore-duplicates');
    expect(JSON.parse(init.body)).toEqual({ user_id: userId, requested_name: 'Chosen Name' });
  });

  it('accepts an explicit name if the Google account has no MOSES signup name', async () => {
    mocks.getAuthenticatedUser.mockResolvedValue({ id: userId, email_confirmed_at: '2026-12-04', user_metadata: { full_name: 'Google profile' } });
    mocks.dbRequest.mockResolvedValueOnce(null).mockResolvedValueOnce([{ requested_name: 'Private name', status: 'pending' }]);
    expect((await submit(post({expectedUserId:userId, name: 'Private name' }))).status).toBe(200);
    expect(JSON.parse(mocks.dbRequest.mock.calls[0][1].body).requested_name).toBe('Private name');
  });

  it('blocks unverified and cross-origin requests before writes', async () => {
    mocks.getAuthenticatedUser.mockResolvedValue({ id: userId });
    expect((await submit(post({ name: 'Private' }))).status).toBe(403);
    mocks.isSameOriginRequest.mockReturnValue(false);
    expect((await submit(post({ name: 'Private' }))).status).toBe(403);
    expect(mocks.dbRequest).not.toHaveBeenCalled();
  });

  it('blocks non-admins from both the approval queue and decisions', async () => {
    mocks.requirePlatformAdmin.mockResolvedValue({ user: null, status: 403, error: 'Admin only' });
    expect((await listRequests()).status).toBe(403);
    expect((await decide(post({ userId, decision: 'approve' }))).status).toBe(403);
    expect(mocks.dbRequest).not.toHaveBeenCalled();
  });

  it('binds the decision actor to the platform-admin session', async () => {
    mocks.requirePlatformAdmin.mockResolvedValue({ user: { id: adminId }, status: 200 });
    mocks.dbRequest.mockResolvedValue({ status: 'approved', workspaceId: userId });
    expect((await decide(post({ userId, decision: 'approve', p_actor: userId, expectedAdminId: adminId }))).status).toBe(200);
    expect(mocks.dbRequest.mock.calls[0][0]).toBe('rpc/decide_personal_workspace');
    expect(JSON.parse(mocks.dbRequest.mock.calls[0][1].body)).toEqual({ p_actor: adminId, p_user: userId, p_decision: 'approve' });
  });
});

it('rejects an account changed in another tab and an old unbound form before any database write',async()=>{
 expect((await submit(post({expectedUserId:adminId,name:'Wrong account'}))).status).toBe(409);
 expect((await submit(post({name:'Old form'}))).status).toBe(409);
 expect(mocks.dbRequest).not.toHaveBeenCalled();
});
it('returns only the verified subject and non-cacheable request state',async()=>{
 mocks.dbRequest.mockResolvedValue([]);
 const r=await readRequest();expect(r.headers.get('cache-control')).toBe('private, no-store');
 expect(await r.json()).toEqual({userId,request:null,signupName:'Chosen Name',emailVerified:true});
});
it('rejects malformed reads and does not treat missing receipt as successful submission',async()=>{
 mocks.dbRequest.mockResolvedValueOnce({unexpected:true});
 expect((await readRequest()).status).toBe(503);
 mocks.dbRequest.mockResolvedValueOnce(null).mockResolvedValueOnce([]);
 expect((await submit(post({expectedUserId:userId,name:'Private'}))).status).toBe(503);
});
it('returns the original request if already approved, even if a stale form submits',async()=>{
 mocks.dbRequest.mockResolvedValueOnce(null).mockResolvedValueOnce([{requested_name:'Prior Approved',status:'approved'}]);
 const r=await submit(post({expectedUserId:userId,name:'Stale'}));expect(r.status).toBe(200);
 expect(await r.json()).toEqual({userId,request:{requested_name:'Prior Approved',status:'approved'}});
 expect(mocks.dbRequest.mock.calls[0][1].headers.Prefer).toContain('ignore-duplicates');
});

it('checks the actual admin account against the queue before calling the decision RPC',async()=>{
 mocks.requirePlatformAdmin.mockResolvedValue({user:{id:adminId},status:200});
 for(const expectedAdminId of [undefined,userId]) {
   const r=await decide(post({userId,decision:'approve',expectedAdminId}));
   expect(r.status).toBe(409);
 }
 expect(mocks.dbRequest).not.toHaveBeenCalled();
});
it('returns a private, verified empty queue and refuses malformed backend results',async()=>{
 mocks.requirePlatformAdmin.mockResolvedValue({user:{id:adminId},status:200});
 mocks.dbRequest.mockResolvedValueOnce([]);
 const r=await listRequests();expect(r.headers.get('cache-control')).toBe('private, no-store');
 expect(await r.json()).toEqual({adminId,requests:[],hasMore:false});
 mocks.dbRequest.mockResolvedValueOnce(null);
 expect((await listRequests()).status).toBe(503);
});
it('binds a confirmed receipt to the decision actor and requester',async()=>{
 mocks.requirePlatformAdmin.mockResolvedValue({user:{id:adminId},status:200});
 mocks.dbRequest.mockResolvedValueOnce({status:'approved',workspaceId:userId});
 const r=await decide(post({userId,decision:'approve',expectedAdminId:adminId}));
 expect(await r.json()).toEqual({status:'approved',workspaceId:userId,adminId,userId});
 mocks.dbRequest.mockResolvedValueOnce({status:'approved'});
 expect((await decide(post({userId,decision:'approve',expectedAdminId:adminId}))).status).toBe(503);
});

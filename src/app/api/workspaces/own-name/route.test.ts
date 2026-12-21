import { afterEach, expect, it, vi } from 'vitest';
import { GET, PATCH } from './route';
import { dbRequest } from '@/lib/db/server';

vi.mock('@/lib/db/server',()=>({
  dbConfigured:true, dbRequest:vi.fn(), getAuthenticatedUser:vi.fn(async()=>({id:'signed-in-owner'})),
  isSameOriginRequest:(r:Request)=>r.headers.get('origin')==='https://moses.invalid'
}));
const id='aaaaaaaa-aaaa-4aaa-aaaa-aaaaaaaaaaaa';
const version='2026-12-21T04:01:02Z';
const write=(origin='https://moses.invalid',extra={})=>PATCH(new Request('https://moses.invalid/api/workspaces/own-name',{
  method:'PATCH',headers:{origin,'Content-Type':'application/json'},
  body:JSON.stringify({id,version,name:'My studio',actor:'someone else',...extra})
}));
afterEach(()=>{vi.clearAllMocks();vi.unstubAllEnvs();});

it('is disabled by default and rejects other origins before the database',async()=>{
  vi.stubEnv('MOSES_OWNER_WORKSPACE_RENAME','');
  expect((await write()).status).toBe(404);
  expect((await GET()).status).toBe(404);
  vi.stubEnv('MOSES_OWNER_WORKSPACE_RENAME','enabled');
  expect((await write('https://outside.invalid')).status).toBe(403);
  expect(dbRequest).not.toHaveBeenCalled();
});

it('uses the authenticated actor and shares only confirmed current name on a conflict',async()=>{
  vi.stubEnv('MOSES_OWNER_WORKSPACE_RENAME','enabled');
  vi.mocked(dbRequest).mockResolvedValueOnce({state:'stale',workspace:{id,name:'New name',version:'2026-12-21T05:01:02Z',notPublic:'private'}});
  const result=await write();
  expect(result.status).toBe(409);
  expect(result.headers.get('Cache-Control')).toBe('private, no-store');
  expect(await result.json()).toMatchObject({latest:{id,name:'New name'}});
  expect(JSON.parse(String(vi.mocked(dbRequest).mock.calls[0][1]?.body))).toEqual({p_actor:'signed-in-owner',p_workspace:id,p_version:version,p_name:'My studio'});
});

it('does not leak an unavailable workspace or treat a partial response as a rename',async()=>{
  vi.stubEnv('MOSES_OWNER_WORKSPACE_RENAME','enabled');
  vi.mocked(dbRequest).mockResolvedValueOnce({state:'unavailable',workspace:{name:'Not mine'}});
  const unavailable=await write();
  expect(unavailable.status).toBe(404);
  expect(JSON.stringify(await unavailable.json())).not.toContain('Not mine');
  vi.mocked(dbRequest).mockResolvedValueOnce({state:'renamed'});
  expect((await write()).status).toBe(503);
});

it('reads only the signed-in owner projection, independently of the active workspace selection',async()=>{
  vi.stubEnv('MOSES_OWNER_WORKSPACE_RENAME','enabled');
  vi.mocked(dbRequest).mockResolvedValueOnce({id,name:'Private QA',version,internal:'hidden'});
  const result=await GET();
  expect(result.status).toBe(200);
  expect(result.headers.get('Cache-Control')).toBe('private, no-store');
  expect(await result.json()).toEqual({workspace:{id,name:'Private QA',version}});
  expect(vi.mocked(dbRequest).mock.calls[0][0]).toBe('rpc/read_own_moses_workspace_name');
  expect(JSON.parse(String(vi.mocked(dbRequest).mock.calls[0][1]?.body))).toEqual({p_actor:'signed-in-owner'});
});

it('hides the name card without an eligible private workspace and rejects malformed results',async()=>{
  vi.stubEnv('MOSES_OWNER_WORKSPACE_RENAME','enabled');
  vi.mocked(dbRequest).mockResolvedValueOnce(null).mockResolvedValueOnce({id,name:'Private QA',version:'invalid'});
  expect(await (await GET()).json()).toEqual({workspace:null});
  expect((await GET()).status).toBe(503);
});

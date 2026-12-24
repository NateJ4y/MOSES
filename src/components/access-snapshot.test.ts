import { afterEach, expect, it, vi } from 'vitest';
import { parseAccessSnapshot, readAccess } from './access-snapshot';
const w = {id:'private-a', name:'Private A',role:'OWNER',status:'active'};
const ready = {authenticated:true,user:{id:'user-a',email:'fixture@example.invalid'},workspaces:[w],workspaceId:w.id,isPlatformAdmin:false,canCreateWorkspaces:false};
afterEach(()=>vi.unstubAllGlobals());
it('accepts the verified active membership and exact name',()=>{
 expect(parseAccessSnapshot(ready)).toEqual(ready);
});
it.each([
 {authenticated:false}, {user:null}, {workspaceId:'some-other-workspace'}, {workspaces:[]},
 {workspaces:[{...w,status:'pending'}]}, {workspaces:[{...w,role:''}]},
 {workspaces:[w,w]}, {error:'lookup failed'}, {isPlatformAdmin:'true'}, {canCreateWorkspaces:undefined},
 {workspaceId:null,code:'ACCESS_PENDING'}, {workspaceId:null,code:'WORKSPACE_SELECTION_REQUIRED'},
])('rejects inconsistent access snapshot %j',patch=>expect(parseAccessSnapshot({...ready,...patch})).toBeNull());
it('preserves the current legacy workspace chooser and no-access states',()=>{
 const second={...w,id:'shared-b',role:'MEMBER'};
 expect(parseAccessSnapshot({...ready,workspaces:[w,second],workspaceId:null,code:'WORKSPACE_SELECTION_REQUIRED'})).not.toBeNull();
 expect(parseAccessSnapshot({...ready,workspaces:[],workspaceId:null,code:'NO_ACTIVE_WORKSPACE'})).not.toBeNull();
 expect(parseAccessSnapshot({...ready,workspaces:[{...w,status:'pending'}],workspaceId:null,code:'ACCESS_PENDING'})).not.toBeNull();
});
it.each([401,403,500,503])('does not accept a success-shaped body from HTTP %s',async status=>{
 const fetcher=vi.fn(async()=>new Response(JSON.stringify(ready),{status}));
 vi.stubGlobal('fetch',fetcher);
 expect(await readAccess(new AbortController().signal)).toEqual({status:status===401?'signed-out':'error'});
});
it('passes cancellation to fetch and rejects malformed JSON',async()=>{
 const fetcher=vi.fn(async()=>new Response('not-json'));
 vi.stubGlobal('fetch',fetcher);
 const signal=new AbortController().signal;
 await expect(readAccess(signal)).rejects.toThrow();
 expect(fetcher).toHaveBeenCalledWith('/api/auth/me',{cache:'no-store',signal});
});

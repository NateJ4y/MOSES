import {beforeEach,expect,it,vi} from 'vitest';
const mocks=vi.hoisted(()=>({dbRequest:vi.fn(),requirePlatformAdmin:vi.fn(),getAuthUserEmail:vi.fn(),findAuthUserIdByEmail:vi.fn(),isSameOriginRequest:vi.fn(),MEMBERSHIP_STATUSES:['active','pending','rejected','suspended'],WORKSPACE_ROLES:['owner','admin','member','viewer']}));
vi.mock('@/lib/db/server',()=>mocks);
import {GET as members,POST as grant,PATCH as status} from './members/route';
import {GET as creators,PUT as creator} from './creators/route';
const adminId='00000000-0000-0000-0000-000000000001';
const other='00000000-0000-0000-0000-000000000002';
const workspaceId='00000000-0000-0000-0000-000000000003';
beforeEach(()=>{vi.resetAllMocks();mocks.requirePlatformAdmin.mockResolvedValue({user:{id:adminId},status:200});mocks.isSameOriginRequest.mockReturnValue(true);mocks.getAuthUserEmail.mockResolvedValue(null)});
const req=(method:string,body:unknown)=>new Request('https://example.invalid/api/admin/members',{method,body:JSON.stringify(body)});
it('refuses stale/missing administrator binding on legacy writes',async()=>{
 for(const expectedAdminId of [undefined,other]) {
   expect((await grant(req('POST',{expectedAdminId,email:'fixture@example.invalid',workspaceId,role:'member'}))).status).toBe(409);
   expect((await status(req('PATCH',{expectedAdminId,workspaceId,userId:other,status:'active'}))).status).toBe(409);
   expect((await creator(req('PUT',{expectedAdminId,email:'fixture@example.invalid',approved:true}))).status).toBe(409);
 }
 expect(mocks.dbRequest).not.toHaveBeenCalled();
 expect(mocks.findAuthUserIdByEmail).not.toHaveBeenCalled();
});
it('returns verified empty lists and refuses malformed backend responses',async()=>{
 mocks.dbRequest.mockResolvedValue([]);
 const m=await members(),c=await creators();
 expect(m.headers.get('cache-control')).toBe('private, no-store');
 expect(await m.json()).toEqual({adminId,members:[],workspaces:[]});
 expect(await c.json()).toEqual({adminId,creators:[]});
 mocks.dbRequest.mockResolvedValue(null);
 expect((await members()).status).toBe(500);
 expect((await creators()).status).toBe(500);
});
it('excludes private destinations but retains membership records',async()=>{
 mocks.dbRequest.mockResolvedValueOnce([{workspace_id:workspaceId,user_id:other,role:'owner',status:'active'}]).mockResolvedValueOnce([{id:workspaceId,name:'Private fictional',personal_user_id:other}]);
 const r=await members();expect(r.status).toBe(200);
 expect(await r.json()).toMatchObject({adminId,workspaces:[],members:[{userId:other,workspaceId,workspaceName:'Private fictional'}]});
});
it('rejects nonadmin before database reads or writes',async()=>{
 mocks.requirePlatformAdmin.mockResolvedValue({user:null,status:403,error:'Admin only'});
 expect((await members()).status).toBe(403);expect((await creators()).status).toBe(403);
 expect((await grant(req('POST',{expectedAdminId:adminId}))).status).toBe(403);
 expect(mocks.dbRequest).not.toHaveBeenCalled();
});

import {expect,it} from 'vitest';
import {parseMembershipLists} from './membership-state';
const adminId='00000000-0000-0000-0000-000000000001';
const userId='00000000-0000-0000-0000-000000000002';
const workspaceId='00000000-0000-0000-0000-000000000003';
const member={workspaceId,workspaceName:'Fictional',userId,email:null,role:'owner',status:'active'};
const m={adminId,members:[member],workspaces:[]};
const c={adminId,creators:[{userId,email:null}]};
it('accepts complete matching snapshots, including private memberships and verified empty lists',()=>{
 expect(parseMembershipLists(m,c)).not.toBeNull();
 expect(parseMembershipLists({...m,members:[]},{...c,creators:[]})).not.toBeNull();
});
it.each([{members:null},{members:[member,member]},{members:[{...member,status:'unknown'}]},{members:[{...member,workspaceName:null}]},{workspaces:null}])('rejects invalid membership list %j',patch=>expect(parseMembershipLists({...m,...patch},c)).toBeNull());
it('rejects mismatched admin subject and malformed creator lists',()=>{
 expect(parseMembershipLists(m,{...c,adminId:userId})).toBeNull();
 expect(parseMembershipLists(m,{...c,creators:null})).toBeNull();
 expect(parseMembershipLists(m,{...c,creators:[c.creators[0],c.creators[0]]})).toBeNull();
});

import {expect,it} from 'vitest';
import {parseDirectory,renameConfirmed,staleName} from './private-directory-state';
const id=(n:number)=>'10000000-0000-0000-0000-'+String(n).padStart(12,'0');
const admin=id(99),stamp='2026-12-20T09:00:00.123456+00:00',later='2026-12-20T09:00:00.123457+00:00';
const row=(n:number)=>({id:id(n),name:'Same name',version:stamp,ownerEmail:null,approvedAt:null,access:'active'});
it('validates ordered exact IDs, versions, cursor and admin identity even for duplicate names',()=>{
 const valid={adminId:admin,workspaces:[row(1),row(2)],nextCursor:null};
 expect(parseDirectory(valid,null)).toEqual(valid);
 for(const bad of [{...valid,adminId:undefined},{...valid,workspaces:[row(1),row(1)]},{...valid,workspaces:[row(2),row(1)]},{...valid,workspaces:[{...row(1),version:null}]},{...valid,nextCursor:id(2)},{...valid,workspaces:[{...row(1),access:'unknown'}]}])expect(parseDirectory(bad,null)).toBeNull();
 expect(parseDirectory(valid,id(1))).toBeNull();
 expect(parseDirectory({adminId:admin,workspaces:[],nextCursor:null},null)).not.toBeNull();
 const full=Array.from({length:15},(_,i)=>row(i+1));expect(parseDirectory({adminId:admin,workspaces:full,nextCursor:id(15)},null)).not.toBeNull();
});
it('never accepts an unbound receipt or stale rename conflict as a success',()=>{
 const v={adminId:admin,workspace:{id:id(1),name:'New name',version:later}};
 expect(renameConfirmed(v,admin,id(1),'New name',stamp)).toBe(true);
 for(const bad of [{...v,adminId:id(98)},{...v,workspace:{...v.workspace,id:id(2)}},{...v,workspace:{...v.workspace,version:stamp}}])expect(renameConfirmed(bad,admin,id(1),'New name',stamp)).toBe(false);
 const conflict={adminId:admin,workspaceId:id(1),latest:{name:'Current',version:later}};
 expect(staleName(conflict,admin,id(1),stamp)).toEqual(conflict.latest);
 expect(staleName({...conflict,adminId:id(98)},admin,id(1),stamp)).toBeNull();
 expect(staleName({...conflict,workspaceId:id(2)},admin,id(1),stamp)).toBeNull();
});

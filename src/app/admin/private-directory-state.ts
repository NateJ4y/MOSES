import { isId, isName } from './queue-state';
export const DIRECTORY_PAGE_SIZE=15;
const obj=(v:unknown):v is Record<string,unknown>=>!!v&&typeof v==='object'&&!Array.isArray(v);
export const isVersion=(v:unknown):v is string=>typeof v==='string'&&/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,6})?(?:Z|[+-]\d{2}:\d{2})$/.test(v)&&Number.isFinite(Date.parse(v));
export interface Row {id:string;name:string;version:string;ownerEmail:string|null;access:string;approvedAt:string|null}
export interface Page {adminId:string;workspaces:Row[];nextCursor:string|null}
export const isAccess=(v:unknown):v is string=>typeof v==='string'&&['active','pending','rejected','suspended','check'].includes(v);
export function parseDirectory(v:unknown,after:string|null):Page|null {
 if(!obj(v)||!isId(v.adminId)||!Array.isArray(v.workspaces)||v.workspaces.length>DIRECTORY_PAGE_SIZE||
    !(v.nextCursor===null||isId(v.nextCursor)))return null;
 const rows=v.workspaces;
 if(!rows.every((r,i)=>obj(r)&&isId(r.id)&&isName(r.name)&&isVersion(r.version)&&isAccess(r.access)&&
    (r.ownerEmail===null||(typeof r.ownerEmail==='string'&&!!r.ownerEmail.trim()))&&
    (r.approvedAt===null||isVersion(r.approvedAt))&&(!after||r.id>after)&&(!i||r.id>rows[i-1].id)))return null;
 if(v.nextCursor!==null&&(rows.length!==DIRECTORY_PAGE_SIZE||v.nextCursor!==rows[rows.length-1].id))return null;
 return {adminId:v.adminId,workspaces:rows.map(r=>({id:r.id,name:r.name,version:r.version,ownerEmail:r.ownerEmail,access:r.access,approvedAt:r.approvedAt})),nextCursor:typeof v.nextCursor==="string"?v.nextCursor:null};
}
export function renameConfirmed(v:unknown,adminId:string,id:string,name:string,version:string){
 return obj(v)&&v.adminId===adminId&&obj(v.workspace)&&v.workspace.id===id&&v.workspace.name===name&&
   isVersion(v.workspace.version)&&v.workspace.version!==version;
}
export function staleName(v:unknown,adminId:string,id:string,version:string):{name:string;version:string}|null{
 if(!obj(v)||v.adminId!==adminId||v.workspaceId!==id||!obj(v.latest)||!isName(v.latest.name)||!isVersion(v.latest.version)||v.latest.version===version)return null;
 return {name:v.latest.name,version:v.latest.version};
}

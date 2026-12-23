export type RequestState={requested_name:string;status:'pending'|'approved'|'rejected'};
export type RequestSnapshot={userId:string;signupName:string;emailVerified:boolean;request:RequestState|null};
const obj=(value:unknown):value is Record<string,unknown>=>!!value&&typeof value==='object'&&!Array.isArray(value);
export const normalizeRequestName=(value:unknown)=>typeof value==='string'?value.trim().replace(/\s+/g,' '):'';
export function isRequestState(value:unknown):value is RequestState{
 return obj(value)&&typeof value.requested_name==='string'&&!!normalizeRequestName(value.requested_name)&&value.requested_name.length<=120&&
  typeof value.status==='string'&&['pending','approved','rejected'].includes(value.status);
}
export function parseRequestSnapshot(value:unknown):RequestSnapshot|null{
 if(!obj(value)||typeof value.userId!=='string'||!value.userId||typeof value.signupName!=='string'||typeof value.emailVerified!=='boolean'||
    (value.request!==null&&!isRequestState(value.request)))return null;
 return {userId:value.userId,signupName:value.signupName,emailVerified:value.emailVerified,request:isRequestState(value.request)?value.request:null};
}
export function requestPayload(snapshot:RequestSnapshot,draft:string){
 if(snapshot.request||!snapshot.emailVerified)return null;
 const name=normalizeRequestName(snapshot.signupName||draft);
 return name&&name.length<=120?{expectedUserId:snapshot.userId,name}:null;
}
export function confirmedRequest(value:unknown,expectedUserId:string):RequestState|null{
 return obj(value)&&value.userId===expectedUserId&&isRequestState(value.request)?value.request:null;
}
export function refreshedDraft(prior:RequestSnapshot|null,current:RequestSnapshot,draft:string){
 return current.signupName||(prior?.userId===current.userId?draft:'');
}

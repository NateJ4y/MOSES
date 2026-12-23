import {expect,it} from 'vitest';
import {parseRequestSnapshot,requestPayload,confirmedRequest,refreshedDraft} from './request-state';
const current={userId:'qa-owner',signupName:'Chosen  Name',emailVerified:true,request:null};
it('requires explicit null or known status, verified identity and email state',()=>{
 expect(parseRequestSnapshot(current)).toEqual(current);
 expect(parseRequestSnapshot({...current,request:undefined})).toBeNull();
 expect(parseRequestSnapshot({...current,request:{requested_name:'Old',status:'unknown'}})).toBeNull();
 expect(parseRequestSnapshot({...current,userId:''})).toBeNull();
});
it('only permits a verified account with no prior request to submit its named workspace',()=>{
 expect(requestPayload(current,'Override')).toEqual({expectedUserId:'qa-owner',name:'Chosen Name'});
 expect(requestPayload({...current,signupName:''},' Google name ')).toEqual({expectedUserId:'qa-owner',name:'Google name'});
 expect(requestPayload({...current,emailVerified:false},'Name')).toBeNull();
 expect(requestPayload({...current,request:{requested_name:'Previous',status:'rejected'}},'Name')).toBeNull();
});
it('never accepts a receipt for another session or an unknown state',()=>{
 const receipt={userId:current.userId,request:{requested_name:'Name',status:'pending'}};
 expect(confirmedRequest(receipt,current.userId)).toEqual(receipt.request);
 expect(confirmedRequest(receipt,'other-user')).toBeNull();
 expect(confirmedRequest({...receipt,request:null},current.userId)).toBeNull();
});
it('preserves an unsaved chosen draft only for the same account when checking after an uncertain save',()=>{
 const noName={...current,signupName:''};
 expect(refreshedDraft(noName,noName,'Unsaved')).toBe('Unsaved');
 expect(refreshedDraft(noName,{...noName,userId:'other'},'Unsaved')).toBe('');
 expect(refreshedDraft(noName,current,'Unsaved')).toBe('Chosen  Name');
});

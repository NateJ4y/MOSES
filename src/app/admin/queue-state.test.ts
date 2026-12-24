import { expect,it } from 'vitest';
import { parseQueue,decisionConfirmed } from './queue-state';
const adminId='00000000-0000-0000-0000-000000000001';
const userId='00000000-0000-0000-0000-000000000002';
const row={userId,email:'fixture@example.invalid',name:'Private workspace'};
const queue={adminId,requests:[row],hasMore:false};
it('accepts an empty or complete queue',()=>{
 expect(parseQueue(queue)).toEqual(queue);
 expect(parseQueue({...queue,requests:[]})).not.toBeNull();
});
it.each([{adminId:'bad'},{requests:null},{requests:[row,row]},{requests:[{...row,name:' '}]},{requests:[{...row,email:undefined}]},{hasMore:true}])('rejects malformed queue %j',patch=>expect(parseQueue({...queue,...patch})).toBeNull());
it('requires an exact admin, requester, decision and approved workspace receipt',()=>{
 const receipt={adminId,userId,status:'approved',workspaceId:userId};
 expect(decisionConfirmed(receipt,adminId,userId,'approve')).toBe(true);
 expect(decisionConfirmed(receipt,userId,userId,'approve')).toBe(false);
 expect(decisionConfirmed(receipt,adminId,adminId,'approve')).toBe(false);
 expect(decisionConfirmed(receipt,adminId,userId,'reject')).toBe(false);
 expect(decisionConfirmed({...receipt,workspaceId:''},adminId,userId,'approve')).toBe(false);
 expect(decisionConfirmed({...receipt,status:'rejected'},adminId,userId,'reject')).toBe(true);
});

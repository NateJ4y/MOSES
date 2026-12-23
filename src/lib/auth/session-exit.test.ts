import {expect,it,vi} from 'vitest';
import {accountSwitchPath,confirmedSignOut} from './session-exit';
it('requires a confirmed sign-out rather than a resolved error',async()=>{
 const exit=vi.fn().mockResolvedValue({error:null});
 expect(await confirmedSignOut(exit)).toBe(true);expect(exit).toHaveBeenCalledTimes(1);
 expect(await confirmedSignOut(async()=>({error:{message:'fixture failure'}}))).toBe(false);
 expect(await confirmedSignOut(async()=>({error:undefined}))).toBe(false);
 expect(await confirmedSignOut(async()=>{throw new Error('fixture network failure')})).toBe(false);
});
it.each(['/admin?tab=workspaces','/','/auth/update-password'])('preserves a local next destination through account switch: %s',next=>{
 const logout=new URL(accountSwitchPath(next),'https://moses.example');
 expect(logout.pathname).toBe('/logout');
 const login=new URL(logout.searchParams.get('next')!,'https://moses.example');
 expect(login.pathname).toBe('/login');expect(login.searchParams.get('next')).toBe(next);expect(login.searchParams.has('switch')).toBe(false);
});
it('drops external destinations before starting sign-out',()=>{
 const logout=new URL(accountSwitchPath('/\\example.invalid'),'https://moses.example');
 const login=new URL(logout.searchParams.get('next')!,'https://moses.example');
 expect(login.searchParams.get('next')).toBe('/');
});

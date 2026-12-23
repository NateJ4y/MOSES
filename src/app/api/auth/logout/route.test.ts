import {expect,it,vi,beforeEach} from 'vitest';
const signOut=vi.hoisted(()=>vi.fn());
vi.mock('@/lib/supabase/server',()=>({createClient:vi.fn(async()=>({auth:{signOut}}))}));
import {POST} from './route';
beforeEach(()=>{signOut.mockReset();});
it('confirms sign-out only on provider success',async()=>{
 signOut.mockResolvedValue({error:null});
 const r=await POST();expect(r.status).toBe(200);expect(await r.json()).toEqual({ok:true});expect(signOut).toHaveBeenCalledTimes(1);
});
it.each(['resolved','rejected'])('reports a %s provider failure without exposing details',async(kind)=>{
 if(kind==='resolved')signOut.mockResolvedValue({error:{message:'secret provider response'}});
 else signOut.mockRejectedValue(new Error('secret provider response'));
 const r=await POST();expect(r.status).toBe(503);expect(r.headers.get('cache-control')).toBe('private, no-store');
 expect(await r.json()).toEqual({ok:false,error:'Could not confirm sign-out. Please retry.'});
});

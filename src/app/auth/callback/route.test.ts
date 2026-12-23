import {NextRequest} from 'next/server';
import {beforeEach,expect,it,vi} from 'vitest';
const exchange=vi.hoisted(()=>vi.fn());
vi.mock('@/lib/supabase/server',()=>({createClient:vi.fn(async()=>({auth:{exchangeCodeForSession:exchange}}))}));
import {GET} from './route';
beforeEach(()=>{exchange.mockReset().mockResolvedValue({error:null});});
const callback=(next:string)=>GET(new NextRequest('https://moses.example/auth/callback?code=fixture-code&next='+encodeURIComponent(next)));
it.each(['/\\example.invalid','/\t/example.invalid','/a/..//example.invalid'])('does not redirect outside MOSES after successful OAuth with %j',async(next)=>{
 const r=await callback(next);expect(exchange).toHaveBeenCalledWith('fixture-code');expect(r.headers.get('location')).toBe('https://moses.example/');
});
it('keeps requested local destination after success',async()=>{
 expect((await callback('/admin?tab=workspaces')).headers.get('location')).toBe('https://moses.example/admin?tab=workspaces');
});

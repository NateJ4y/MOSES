import {expect,it} from 'vitest';
import {localAuthRedirect} from './local-redirect';
it.each(['/\\example.invalid','/\t/example.invalid','/\n/example.invalid','/\r/example.invalid','/a/..//example.invalid','/%2e%2e//example.invalid','//example.invalid','https://example.invalid','javascript:alert(1)',' /admin','/\\\\example.invalid',''])('rejects destination %j',value=>{
 expect(localAuthRedirect(value)).toBe('/');
 expect(localAuthRedirect(value,'/login')).toBe('/login');
});
it.each(['/','/admin','/workspace-request','/auth/update-password','/leads?name=hello%20world#section','/login?next=%2Fadmin'])('preserves local path %s',value=>{
 expect(localAuthRedirect(value)).toBe(value);
 expect(new URL(localAuthRedirect(value),'https://moses.example').origin).toBe('https://moses.example');
});
it('normalizes safe dot segments and handles absent query',()=>{
 expect(localAuthRedirect('/a/../admin?q=x')).toBe('/admin?q=x');
 expect(localAuthRedirect(null,'/login')).toBe('/login');
});

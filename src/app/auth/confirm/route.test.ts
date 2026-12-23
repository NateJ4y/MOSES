import { NextRequest } from 'next/server';
import { beforeEach, expect, it, vi } from 'vitest';
import { GET } from './route';

const auth = vi.hoisted(() => ({
  exchangeCodeForSession: vi.fn(),
  verifyOtp: vi.fn(),
}));
const createClient = vi.hoisted(() => vi.fn());
vi.mock('@/lib/supabase/server', () => ({ createClient }));

beforeEach(() => {
  vi.resetAllMocks();
  createClient.mockResolvedValue({ auth });
});

function confirm(query: string) {
  return GET(new NextRequest('https://moses.example/auth/confirm' + query));
}

it('guides a missing-token request back to login without calling Supabase', async () => {
  const response = await confirm('?type=email');
  expect(response.headers.get('location')).toBe('https://moses.example/login?error=missing_confirmation_token');
  expect(createClient).not.toHaveBeenCalled();
});

it.each([
  ['?code=fictional-code', 'exchangeCodeForSession', 'fictional-code'],
  ['?token_hash=fictional-hash&type=signup', 'verifyOtp', { token_hash: 'fictional-hash', type: 'signup' }],
] as const)('keeps provider failure details out of the login redirect for %s', async (query, method, input) => {
  auth[method].mockResolvedValue({ error: { message: 'fictional provider details' } });
  const response = await confirm(query);
  expect(auth[method]).toHaveBeenCalledWith(input);
  expect(response.headers.get('location')).toBe('https://moses.example/login?error=confirmation_failed');
});

it.each([
  ['?code=fictional-code', 'exchangeCodeForSession'],
  ['?token_hash=fictional-hash', 'verifyOtp'],
] as const)('leaves a successful confirmation destination unchanged for %s', async (query, method) => {
  auth[method].mockResolvedValue({ error: null });
  const response = await confirm(query + '&next=%2Fworkspace');
  expect(response.headers.get('location')).toBe('https://moses.example/workspace');
});

it.each(['/\\example.invalid','/\t/example.invalid','/a/..//example.invalid'])('keeps successful email confirmation on-site for unsafe next %j',async(next)=>{
 auth.verifyOtp.mockResolvedValue({error:null});
 const response=await confirm('?token_hash=fictional-hash&type=signup&next='+encodeURIComponent(next));
 expect(response.headers.get('location')).toBe('https://moses.example/');
});

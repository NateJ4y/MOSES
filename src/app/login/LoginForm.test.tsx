import { renderToStaticMarkup } from 'react-dom/server';
import { expect, it, vi } from 'vitest';
import LoginForm from './LoginForm';

const useSearchParams = vi.hoisted(() => vi.fn());
vi.mock('next/navigation', () => ({ useSearchParams }));
vi.mock('@/lib/supabase/client', () => ({ createClient: vi.fn() }));

it.each([
  ['confirmation_failed', 'That link could not confirm your email.'],
  ['missing_confirmation_token', 'That email confirmation link is incomplete.'],
])('shows actionable guidance for %s', (error, notice) => {
  useSearchParams.mockReturnValue(new URLSearchParams({ error, reason: 'fictional provider details' }));
  const html = renderToStaticMarkup(<LoginForm />);
  expect(html).toContain('role="alert"');
  expect(html).toContain(notice);
  expect(html).toContain('sign in below');
  expect(html).toContain('CONTINUE WITH GOOGLE');
  expect(html).not.toContain('fictional provider details');
});

it.each(['', 'oauth_failed', 'unknown_error'])('does not treat %j as email-confirmation failure', error => {
  useSearchParams.mockReturnValue(new URLSearchParams({ error, reason: 'fictional provider details' }));
  const html = renderToStaticMarkup(<LoginForm />);
  expect(html).not.toContain('role="alert"');
  expect(html).not.toContain('fictional provider details');
});

it('withholds both sign-in methods until the switch flow confirms sign-out',()=>{
 useSearchParams.mockReturnValue(new URLSearchParams({switch:'1',next:'/admin'}));
 const html=renderToStaticMarkup(<LoginForm/>);
 expect(html).toContain('Signing out of your current account before you switch');
 expect(html).not.toContain('CONTINUE WITH GOOGLE');expect(html).not.toContain('ENTER MOSES');expect(html).not.toContain('type="password"');
});

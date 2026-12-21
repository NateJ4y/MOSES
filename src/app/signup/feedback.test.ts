import { expect, it } from 'vitest';
import { signupFeedback, signupResult } from './feedback';

it('guides visitors to inbox, Spam, or sign-in without claiming delivery or creation', () => {
  const outcome = signupResult({ error: null, data: { session: null } });
  expect(outcome).toBe('confirmation');
  const notice = signupFeedback('confirmation');
  expect(notice).toMatch(/inbox.*Spam.*sign in/);
  expect(notice).not.toMatch(/created|sent|delivered|resend/i);
});

it('preserves the path to requesting a workspace when signup establishes a session', () => {
  expect(signupResult({ error: null, data: { session: {} } })).toBe('continue');
});

it('uses the same retry copy for provider rejections without echoing provider details', () => {
  for (const message of ['User already registered', 'Provider secret detail', 'Email rate limit exceeded']) {
    expect(signupResult({ error: new Error(message), data: { session: null } })).toBe('retry');
    expect(signupFeedback('retry')).not.toContain(message);
  }
});

it('provides a connection retry without referring visitors to hosting or database settings', () => {
  expect(signupFeedback('offline')).toMatch(/connection.*try again/);
  expect(signupFeedback('offline')).not.toMatch(/Vercel|Supabase|key|settings/i);
});

import { expect, it } from 'vitest';
import { normalizeSignupName, signupFeedback, signupResult } from './feedback';

it('guides visitors to inbox, Spam, or sign-in without claiming delivery or creation', () => {
  const outcome = signupResult({ error: null, data: { session: null } });
  expect(outcome).toBe('confirmation');
  const notice = signupFeedback('confirmation');
  expect(notice).toMatch(/If a confirmation email was sent, check your inbox and Spam folder/);
  expect(notice).toMatch(/Sign in below using the same method as before/);
  expect(notice).toMatch(/Google or email and password/);
  expect(notice).not.toMatch(/account created|email has been delivered|email was successfully sent/i);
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

it('normalizes the selected workspace name without accepting whitespace only or overlong names', () => {
  expect(normalizeSignupName('  My   Workspace  ')).toBe('My Workspace');
  expect(normalizeSignupName('  \t ')).toBeNull();
  expect(normalizeSignupName('A'.repeat(41))).toBeNull();
  expect(normalizeSignupName('A'.repeat(40))).toBe('A'.repeat(40));
});

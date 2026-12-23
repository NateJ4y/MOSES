export function signupFeedback(outcome: 'confirmation' | 'retry' | 'offline') {
  if (outcome === 'confirmation') {
    return 'If a confirmation email was sent, check your inbox and Spam folder. Already used MOSES? Sign in below using the same method as before (Google or email and password).';
  }
  if (outcome === 'offline') {
    return 'We couldn’t reach MOSES. Check your connection and try again.';
  }
  return 'We couldn’t complete your signup. Check your details and try again. If you already have an account, sign in below using the same method as before.';
}

export function signupResult(result: { error: unknown; data: { session: unknown } }) {
  if (result.error) return 'retry';
  return result.data.session ? 'continue' : 'confirmation';
}

export function normalizeSignupName(value: string): string | null {
  const name = value.trim().replace(/\s+/g, ' ');
  return name.length >= 1 && name.length <= 40 ? name : null;
}

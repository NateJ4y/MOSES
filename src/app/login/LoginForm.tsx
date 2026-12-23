'use client';

import { FormEvent, useEffect, useRef, useState } from 'react';
import { useSearchParams } from 'next/navigation';
import { accountSwitchPath } from '../../lib/auth/session-exit';
import { localAuthRedirect } from '../../lib/auth/local-redirect';
import { createClient } from '@/lib/supabase/client';

export default function LoginForm() {
  const searchParams = useSearchParams();
  const confirmationError = searchParams.get('error');
  const confirmationNotice = confirmationError === 'confirmation_failed'
    ? 'That link could not confirm your email.'
    : confirmationError === 'missing_confirmation_token'
      ? 'That email confirmation link is incomplete. Open the full link from your confirmation email.'
      : null;
  const next = localAuthRedirect(searchParams.get('next'));
  const switching=searchParams.get('switch')==='1';
  const switchPath=accountSwitchPath(next);
  const inFlight=useRef(false);
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [googleBusy, setGoogleBusy] = useState(false);
  const [error, setError] = useState('');

  // Never show sign-in controls while the old account is being cleared.
  // /logout owns the sign-out result and retry; replacement avoids returning
  // to an auto-switch loop via browser Back.
  useEffect(() => {
    if (switching) window.location.replace(switchPath);
  }, [switching,switchPath]);

  async function signInWithGoogle() {
    if(switching||inFlight.current)return;
    inFlight.current=true;
    setGoogleBusy(true);
    setError('');

    try {
      const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
      const key = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;

      if (!url || !key || url.includes('YOUR_PROJECT') || key.includes('YOUR_SUPABASE')) {
        throw new Error('Supabase is not configured for this deployment. Add the Supabase URL and publishable key in Vercel.');
      }

      const supabase = createClient();
      const callbackUrl = new URL('/auth/callback', window.location.origin);
      callbackUrl.searchParams.set('next', next);

      const { error: oauthError } = await supabase.auth.signInWithOAuth({
        provider: 'google',
        options: {
          redirectTo: callbackUrl.toString(),
          queryParams: { prompt: 'select_account' },
        },
      });

      if (oauthError) throw oauthError;
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Google sign-in could not be started. Please try again.');
      inFlight.current=false;
      setGoogleBusy(false);
    }
  }

  async function submit(event: FormEvent) {
    event.preventDefault();
    if(switching||inFlight.current)return;
    inFlight.current=true;
    let navigating=false;
    setBusy(true);
    setError('');

    try {
      const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
      const key = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;

      if (!url || !key || url.includes('YOUR_PROJECT') || key.includes('YOUR_SUPABASE')) {
        throw new Error(
          'Supabase is not configured for this deployment. Add NEXT_PUBLIC_SUPABASE_URL and NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY in Vercel, then redeploy.'
        );
      }

      const supabase = createClient();
      const { error: signInError } = await supabase.auth.signInWithPassword({ email, password });

      if (signInError) {
        setError(signInError.message);
        return;
      }

      window.location.assign(next);
      navigating=true;
    } catch (err) {
      const message = err instanceof Error ? err.message : '';
      if (message.toLowerCase().includes('fetch') || message.toLowerCase().includes('network')) {
        setError(
          'Could not reach Supabase. Check the Supabase URL, publishable key, and project status in Vercel environment variables.'
        );
      } else {
        setError(message || 'Sign-in failed unexpectedly. Please try again.');
      }
    } finally {
      if(!navigating){inFlight.current=false;setBusy(false);}
    }
  }

  if(switching)return <p role="status" className="mt-8 text-sm text-zinc-300">Signing out of your current account before you switch…</p>;

  return (
    <div className="mt-8">
      {confirmationNotice && (
        <div role="alert" className="mb-5 border border-amber-400/30 bg-amber-400/10 px-4 py-3 text-sm text-amber-100">
          <p>{confirmationNotice}</p>
          <p className="mt-1">If you already confirmed your email, sign in below. If you’re still blocked, contact the person who asked you to join MOSES.</p>
        </div>
      )}
      <button
        type="button"
        onClick={signInWithGoogle}
        disabled={busy || googleBusy}
        className="w-full flex items-center justify-center gap-3 border border-white/15 bg-white text-black py-3 font-semibold disabled:opacity-50 hover:bg-zinc-200 transition-colors"
      >
        <svg aria-hidden="true" viewBox="0 0 48 48" className="h-5 w-5">
          <path fill="#EA4335" d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 3.06 13.22l7.98 6.19C12.93 13.72 18.01 9.5 24 9.5Z" transform="translate(0 4)"/>
          <path fill="#4285F4" d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.74 7.18l7.28 5.65c4.25-3.92 7.5-9.7 7.5-17.3Z"/>
          <path fill="#FBBC05" d="M10.04 28.59A14.4 14.4 0 0 1 9.27 24c0-1.59.27-3.13.76-4.59l-7.98-6.19A23.9 23.9 0 0 0 0 24c0 3.87.93 7.53 2.58 10.78l7.46-6.19Z" transform="translate(0 0)"/>
          <path fill="#34A853" d="M24 48c6.48 0 11.93-2.13 15.9-5.8l-7.28-5.65c-2.02 1.36-4.6 2.17-8.62 2.17-5.99 0-11.07-4.22-12.96-9.91l-7.98 6.19C6.51 43.62 14.62 48 24 48Z" transform="translate(0 -4)"/>
        </svg>
        {googleBusy ? 'CONNECTING TO GOOGLE...' : 'CONTINUE WITH GOOGLE'}
      </button>

      <div className="flex items-center gap-3 my-6 text-[10px] tracking-[0.2em] text-zinc-600">
        <span className="h-px flex-1 bg-white/10" />
        OR WITH EMAIL
        <span className="h-px flex-1 bg-white/10" />
      </div>

      <form onSubmit={submit} className="space-y-4">
        <input aria-label="Email" type="email" autoComplete="username" required disabled={busy||googleBusy} value={email} onChange={e => setEmail(e.target.value)} placeholder="Email" className="w-full bg-white/[0.06] border border-white/10 px-4 py-3 focus:border-white/40 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white" />
        <input aria-label="Password" type="password" autoComplete="current-password" required disabled={busy||googleBusy} value={password} onChange={e => setPassword(e.target.value)} placeholder="Password" className="w-full bg-white/[0.06] border border-white/10 px-4 py-3 focus:border-white/40 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white" />
        {error && <p role="alert" className="text-sm text-red-400">{error}</p>}
        <button disabled={busy || googleBusy} className="w-full bg-white text-black py-3 font-semibold disabled:opacity-50">
          {busy ? 'AUTHENTICATING...' : 'ENTER MOSES'}
        </button>
      </form>
    </div>
  );
}

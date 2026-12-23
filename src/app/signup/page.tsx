'use client';

import { FormEvent, useRef, useState } from 'react';
import { createClient } from '@/lib/supabase/client';
import { normalizeSignupName, signupFeedback, signupResult } from './feedback';

export default function SignupPage() {
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const submitting = useRef(false);
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (submitting.current) return;
    const chosenName = normalizeSignupName(name);
    if (!chosenName) {
      setMessage('');
      setError('Enter a name of 1 to 40 characters for your private workspace.');
      return;
    }
    submitting.current = true;
    let navigating = false;
    setBusy(true);
    setError('');
    setMessage('');

    try {
      const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
      const key = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;
      if (!url || !key || url.includes('YOUR_PROJECT') || key.includes('YOUR_SUPABASE')) {
        setError(signupFeedback('retry'));
        return;
      }

      const supabase = createClient();
      const result = await supabase.auth.signUp({
        email: email.trim(),
        password,
        options: {
          data: { moses_name: chosenName },
          emailRedirectTo: window.location.origin + '/auth/confirm?next=/workspace-request',
        },
      });

      const outcome = signupResult(result);
      if (outcome === 'retry') {
        setError(signupFeedback(outcome));
      } else if (outcome === 'continue') {
        window.location.assign('/workspace-request');
        navigating = true;
        return;
      } else {
        setMessage(signupFeedback(outcome));
      }
    } catch (err) {
      const offline = !navigator.onLine || (err instanceof TypeError && /fetch|network|load failed/i.test(err.message));
      setError(signupFeedback(offline ? 'offline' : 'retry'));
    } finally {
      if (!navigating) { submitting.current = false; setBusy(false); }
    }
  }

  return (
    <main className="min-h-screen bg-black text-white flex items-center justify-center p-6">
      <div className="w-full max-w-md border border-white/10 bg-white/[0.04] p-8">
        <div className="text-xs tracking-[0.3em] text-zinc-500 mb-3">MOSES // COALESCE OS</div>
        <h1 className="text-3xl font-semibold tracking-tight">CREATE IDENTITY</h1>
        <p className="text-sm text-zinc-400 mt-2">Choose your name for MOSES and your private workspace. After confirming your email, request admin approval.</p>
        <form onSubmit={submit} className="mt-8 space-y-4" aria-busy={busy}>
          <input aria-label="Your name" type="text" autoComplete="given-name" maxLength={40} required disabled={busy} value={name} onChange={e => setName(e.target.value)} placeholder="What should MOSES call you?" className="w-full bg-white/[0.06] border border-white/10 px-4 py-3 focus:border-white/40 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white" />
          <input aria-label="Email" type="email" autoComplete="username" required disabled={busy} value={email} onChange={e => setEmail(e.target.value)} placeholder="Email" className="w-full bg-white/[0.06] border border-white/10 px-4 py-3 focus:border-white/40 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white" />
          <input aria-label="Password" type="password" autoComplete="new-password" minLength={6} required disabled={busy} value={password} onChange={e => setPassword(e.target.value)} placeholder="Password (6+ characters)" className="w-full bg-white/[0.06] border border-white/10 px-4 py-3 focus:border-white/40 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white" />
          {error && <p role="alert" className="text-sm text-red-400">{error}</p>}
          {message && <p role="status" className="text-sm text-emerald-400">{message}</p>}
          <button disabled={busy} className="w-full bg-white text-black py-3 font-semibold disabled:opacity-50">
            {busy ? 'CREATING...' : 'CREATE ACCOUNT'}
          </button>
        </form>
        <a href="/login" className="mt-3 inline-flex min-h-11 items-center text-xs text-zinc-400 hover:text-white focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white">Already have an account? Sign in</a>
      </div>
    </main>
  );
}

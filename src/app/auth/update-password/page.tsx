'use client';

import { FormEvent, useRef, useState } from 'react';
import { createClient } from '@/lib/supabase/client';
import { finishRecoverySession, resetRecoveryPassword } from './recovery';

export default function UpdatePasswordPage() {
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const [phase, setPhase] = useState<'edit' | 'changed' | 'complete'>('edit');
  const inFlight = useRef(false);
  const confirmed = useRef(false);
  const updateUnconfirmed = 'We could not confirm the password change. Try signing in with the new password, or request a fresh recovery link.';

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (inFlight.current || confirmed.current) return;
    setError('');
    if (password.length < 8) { setError('Use a password with at least 8 characters.'); return; }
    if (password !== confirmPassword) { setError('The passwords do not match.'); return; }
    inFlight.current = true;
    setBusy(true);
    try {
      const result = await resetRecoveryPassword(createClient().auth, password, () => {
        confirmed.current = true;
        setPassword('');
        setConfirmPassword('');
        setPhase('changed');
      });
      if (result === 'complete') setPhase('complete');
      if (result === 'unconfirmed') setError(updateUnconfirmed);
    } catch {
      setError(updateUnconfirmed);
    } finally {
      inFlight.current = false;
      setBusy(false);
    }
  }

  async function retryCleanup() {
    if (inFlight.current || phase !== 'changed') return;
    inFlight.current = true;
    setBusy(true);
    try {
      if (await finishRecoverySession(createClient().auth)) setPhase('complete');
    } catch {
      // Keep showing confirmed password change and the cleanup-only retry.
    } finally {
      inFlight.current = false;
      setBusy(false);
    }
  }

  return (
    <main className="min-h-screen bg-black text-white flex items-center justify-center p-6">
      <div className="w-full max-w-md border border-white/10 bg-white/[0.04] p-8">
        <div className="text-xs tracking-[0.3em] text-zinc-500 mb-3">MOSES // COALESCE OS</div>
        <h1 className="text-3xl font-semibold tracking-tight">RESET PASSWORD</h1>
        {phase === 'edit' && <form onSubmit={submit} className="mt-8 space-y-4">
          <input aria-label="New password" type="password" minLength={8} required disabled={busy} autoComplete="new-password" value={password} onChange={e => setPassword(e.target.value)} placeholder="New password (8+ characters)" className="w-full bg-white/[0.06] border border-white/10 px-4 py-3 focus:border-white/40 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white" />
          {error && <p role="alert" className="text-sm text-red-400">{error}</p>}
          <input aria-label="Confirm new password" type="password" minLength={8} required disabled={busy} autoComplete="new-password" value={confirmPassword} onChange={e => setConfirmPassword(e.target.value)} placeholder="Confirm new password" className="w-full bg-white/[0.06] border border-white/10 px-4 py-3 focus:border-white/40 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white" />
          <button disabled={busy} className="w-full bg-white text-black py-3 font-semibold disabled:opacity-50">{busy ? "UPDATING..." : "UPDATE PASSWORD"}</button>
        </form>}
        {phase !== 'edit' && <section className="mt-8 space-y-4">
          <p role="status" className="text-sm text-emerald-300">
            {phase === 'complete' ? 'Password changed. Sign in with your new password.' : busy
              ? 'Password changed. Finishing sign-out in this browser…'
              : 'Password changed, but we could not confirm sign-out in this browser.'}
          </p>
          {phase === 'complete'
            ? <a href="/login" className="inline-flex min-h-11 items-center underline">Go to sign in</a>
            : <button type="button" disabled={busy} onClick={retryCleanup} className="w-full bg-white text-black py-3 font-semibold disabled:opacity-50">
              {busy ? 'Finishing sign-out…' : 'Retry sign-out'}
            </button>}
        </section>}
      </div>
    </main>
  );
}

'use client';

import { useEffect, useState, type FormEvent } from 'react';

type RequestState = { requested_name: string; status: 'pending' | 'approved' | 'rejected' };

export default function WorkspaceRequestPage() {
  const [request, setRequest] = useState<RequestState | null>(null);
  const [name, setName] = useState('');
  const [fromSignup, setFromSignup] = useState(false);
  const [ready, setReady] = useState(false);
  const [sending, setSending] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    let cancelled = false;
    void (async () => {
      try {
        const response = await fetch('/api/workspace-request', { cache: 'no-store' });
        const data = await response.json();
        if (!response.ok) throw new Error(data.error);
        if (!cancelled) {
          setRequest(data.request);
          setName(data.signupName || '');
          setFromSignup(Boolean(data.signupName));
          setReady(true);
        }
      } catch (err) {
        if (!cancelled) setError(err instanceof Error ? err.message : 'Could not load your request.');
      }
    })();
    return () => { cancelled = true; };
  }, []);

  async function submit(event: FormEvent) {
    event.preventDefault();
    setSending(true);
    setError('');
    try {
      const response = await fetch('/api/workspace-request', {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ name }),
      });
      const data = await response.json();
      if (!response.ok || !data.request) throw new Error(data.error || 'Could not submit your request.');
      setRequest(data.request);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not submit your request.');
    } finally {
      setSending(false);
    }
  }

  return (
    <main className="min-h-screen bg-black text-white p-6 flex items-center justify-center">
      <div className="w-full max-w-md border border-white/20 p-6 space-y-4">
        <h1 className="text-xl font-semibold">Your private workspace</h1>
        {error && <p role="alert" className="text-red-400">{error}</p>}
        {!ready && !error && <p role="status">Checking your workspace request…</p>}
        {request && <p role="status">
          {request.status === 'pending' ? <>Waiting for admin approval for <strong>{request.requested_name}</strong>.</>
            : request.status === 'approved' ? <>Your private workspace request is approved. Open MOSES to view your current access.</>
            : <>The request for <strong>{request.requested_name}</strong> was declined. Contact your administrator if you need help.</>}
        </p>}
        {ready && !request && (
          <form onSubmit={submit} className="space-y-3">
            <p className="text-sm">{fromSignup ? 'We’ll use the name you chose at signup.' : 'Choose the name of your private workspace.'} You’ll get access once the platform admin approves it.</p>
            <label className="block text-sm" htmlFor="private-name">Workspace name</label>
            <input id="private-name" value={name} onChange={e => setName(e.target.value)} readOnly={fromSignup}
              maxLength={120} required className="w-full bg-black border border-white/30 px-3 py-2" />
            <button disabled={sending || !name.trim()} className="bg-white text-black px-4 py-2 font-semibold disabled:opacity-50">
              {sending ? 'Requesting…' : 'Request workspace'}
            </button>
          </form>
        )}
        <a href="/" className="underline text-sm">Back to MOSES</a>
      </div>
    </main>
  );
}

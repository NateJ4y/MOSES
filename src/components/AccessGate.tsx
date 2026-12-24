'use client';

import { FormEvent, ReactNode, useEffect, useState } from 'react';
import { WorkspaceSwitcher } from './WorkspaceSwitcher';
import { AccessContext } from './AccessContext';

import { readAccess, type AccessSnapshot } from './access-snapshot';

function Shell({ children }: { children: ReactNode }) {
  return (
    <main className="min-h-screen bg-black text-white flex items-center justify-center p-6">
      <div className="w-full max-w-md border border-white/10 bg-white/[0.04] p-8 space-y-5">
        <div className="text-xs tracking-[0.3em] text-zinc-500">MOSES // COALESCE OS</div>
        {children}
      </div>
    </main>
  );
}

/**
 * Renders the app only when the signed-in user has an active workspace.
 * Otherwise shows the right state: waiting for approval, choose a workspace,
 * or create one (approved owners only).
 */
export function AccessGate({ children }: { children: ReactNode }) {
  const [access, setAccess] = useState<AccessSnapshot | null>(null);
  const [accessError, setAccessError] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const [name, setName] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    const controller = new AbortController();
    const timeout = setTimeout(() => {
      controller.abort();
      setAccessError(true);
    }, 15000);
    readAccess(controller.signal).then(result => {
      if (controller.signal.aborted) return;
      if (result.status === 'signed-out') { window.location.assign('/login'); return; }
      if (result.status === 'ready') setAccess(result.value);
      else setAccessError(true);
    }).catch(() => {
      if (!controller.signal.aborted) setAccessError(true);
    }).finally(() => clearTimeout(timeout));
    return () => { clearTimeout(timeout); controller.abort(); };
  }, [attempt]);

  async function createWorkspace(event: FormEvent) {
    event.preventDefault();
    setBusy(true);
    setError('');
    try {
      const response = await fetch('/api/workspaces', {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ name })
      });
      const body = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(body?.error || 'Could not create the workspace.');
      window.location.assign('/');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not create the workspace.');
      setBusy(false);
    }
  }

  if (accessError) return <Shell>
    <h1 className="text-xl font-semibold">Could not check workspace access</h1>
    <p role="alert" className="text-sm text-zinc-400">Check your connection and try again. Your workspace has not been changed.</p>
    <button type="button" className="w-full bg-white text-black text-sm font-semibold py-2" onClick={() => {
      setAccess(null); setAccessError(false); setAttempt(value => value + 1);
    }}>Retry access check</button>
    <a href="/logout?next=/login" className="text-xs text-zinc-400 underline">Sign out / switch account</a>
  </Shell>;
  if (!access) return <Shell><p role="status" className="text-sm text-zinc-400">Checking access…</p></Shell>;
  if (access.workspaceId) {
    const activeWorkspaceName = access.workspaces?.find(w => w.id === access.workspaceId && w.status === 'active')?.name;
    return <AccessContext.Provider value={{ isPlatformAdmin: !!access.isPlatformAdmin, email: access.user?.email, activeWorkspaceName }}>{children}</AccessContext.Provider>;
  }

  const footer = (
    <div className="flex justify-between text-xs text-zinc-400 pt-2">
      {access.isPlatformAdmin ? <a href="/admin" className="hover:text-white">Admin</a> : <span />}
      <a href="/logout?next=/login" className="hover:text-white">Sign out / switch account</a>
    </div>
  );

  if (access.code === 'WORKSPACE_SELECTION_REQUIRED') {
    return (
      <Shell>
        <h1 className="text-xl font-semibold">Choose a workspace</h1>
        <WorkspaceSwitcher dark workspaces={access.workspaces || []} />
        {footer}
      </Shell>
    );
  }

  return (
    <Shell>
      <h1 className="text-xl font-semibold">{access.code === 'ACCESS_PENDING' ? 'Waiting for approval' : 'No workspace access yet'}</h1>
      <p className="text-sm text-zinc-400">
        {access.message || 'A platform administrator must approve your account.'}
        {access.user?.email ? ` You are signed in as ${access.user.email}.` : ''}
      </p>
      <a href="/workspace-request" className="underline text-sm">Request or check your private workspace</a>
      {access.canCreateWorkspaces && (
        <form onSubmit={createWorkspace} className="space-y-3 border-t border-white/10 pt-4">
          <p className="text-xs text-zinc-400">You are an approved owner, so you can create a workspace.</p>
          <input value={name} onChange={(e) => setName(e.target.value)} maxLength={120} placeholder="Workspace name"
            className="w-full bg-black border border-white/20 px-3 py-2 text-sm" />
          <button type="submit" disabled={busy || !name.trim()} className="w-full bg-white text-black text-sm font-semibold py-2 disabled:opacity-50">
            {busy ? 'Creating…' : 'Create workspace'}
          </button>
          {error && <p className="text-xs text-red-400">{error}</p>}
        </form>
      )}
      {footer}
    </Shell>
  );
}

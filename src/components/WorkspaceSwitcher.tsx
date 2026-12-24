'use client';

import { useEffect, useState } from 'react';
import { readAccess } from './access-snapshot';
import { OwnerWorkspaceRename } from './OwnerWorkspaceRename';

export interface AccessWorkspace { id: string; name: string; role: string; status: string }

export function WorkspaceSwitcher({ workspaces, activeId, dark = false }: { workspaces: AccessWorkspace[]; activeId?: string | null; dark?: boolean }) {
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState('');
  const active = workspaces.filter((w) => w.status === 'active');

  async function choose(workspaceId: string) {
    setBusy(workspaceId);
    setError('');
    try {
      const response = await fetch('/api/workspaces/select', {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ workspaceId })
      });
      const body = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(body?.error || 'Could not switch workspace.');
      window.location.assign('/');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not switch workspace.');
      setBusy(null);
    }
  }

  if (!active.length) return null;
  return (
    <div className="space-y-2">
      {active.map((w) => (
        <button key={w.id} type="button" disabled={busy !== null || w.id === activeId} onClick={() => choose(w.id)}
          className={`w-full flex items-center justify-between rounded-xl border px-4 py-3 text-left text-sm transition-colors disabled:opacity-60 ${
            dark
              ? `text-white ${w.id === activeId ? 'border-white bg-white/10' : 'border-white/30 hover:border-white'}`
              : `text-zinc-900 ${w.id === activeId ? 'border-black bg-zinc-100' : 'border-zinc-300 hover:border-zinc-500'}`
          }`}>
          <span className="font-semibold">{w.name} <span className={`font-normal text-[11px] ${dark ? 'text-zinc-400' : 'text-zinc-500'}`}>· {w.id.slice(0, 8)}</span></span>
          <span className={`text-[10px] uppercase tracking-wider ${dark ? 'text-zinc-400' : 'text-zinc-500'}`}>{w.id === activeId ? 'Active · ' : ''}{w.role}</span>
        </button>
      ))}
      {error && <p className="text-xs text-red-600">{error}</p>}
    </div>
  );
}

type WorkspaceAccessView =
  | { status: 'loading' }
  | { status: 'error'; message: string }
  | { status: 'ready'; workspaces: AccessWorkspace[]; activeId: string | null; isAdmin: boolean };

export function WorkspaceSettingsCard() {
  const [attempt, setAttempt] = useState(0);
  const [access, setAccess] = useState<WorkspaceAccessView>({ status: 'loading' });

  useEffect(() => {
    const controller = new AbortController();
    const timeout = setTimeout(() => {
      controller.abort();
      setAccess({ status: 'error', message: 'Couldn’t load workspace access. Try again.' });
    }, 15000);
    async function loadAccess() {
      try {
        const result = await readAccess(controller.signal);
        if (controller.signal.aborted) return;
        if (result.status === 'signed-out') {
          setAccess({ status: 'error', message: 'Your session ended. Sign in again to check workspace access.' });
          return;
        }
        if (result.status !== 'ready') throw new Error();
        const body = result.value;
        setAccess({ status: 'ready', workspaces: body.workspaces, activeId: body.workspaceId, isAdmin: body.isPlatformAdmin });
      } catch {
        if (!controller.signal.aborted) setAccess({ status: 'error', message: 'Couldn’t load workspace access. Try again.' });
      } finally { clearTimeout(timeout); }
    }
    void loadAccess();
    return () => { clearTimeout(timeout); controller.abort(); };
  }, [attempt]);

  if (access.status !== 'ready') {
    return (
      <div className="p-6 rounded-2xl bg-white border border-zinc-200 shadow-xs space-y-3">
        <h3 className="font-display text-sm font-bold text-zinc-900 uppercase tracking-wider">Workspace</h3>
        {access.status === 'loading'
          ? <p role="status" className="text-xs text-zinc-500">Loading workspace access…</p>
          : <>
            <p role="alert" className="text-xs text-red-700">{access.message}</p>
            <button type="button" className="rounded-lg border border-zinc-300 px-3 py-2 text-xs font-semibold" onClick={() => {
              setAccess({ status: 'loading' });
              setAttempt(value => value + 1);
            }}>Retry workspace access</button>
          </>}
      </div>
    );
  }

  const active = access.workspaces.filter((w) => w.status === 'active');
  if (!active.length && !access.isAdmin) return null;
  return (
    <div className="p-6 rounded-2xl bg-white border border-zinc-200 shadow-xs space-y-3">
      <h3 className="font-display text-sm font-bold text-zinc-900 uppercase tracking-wider">Workspace</h3>
      {access.isAdmin && <a href="/admin" className="text-[11px] font-semibold underline">Platform admin</a>}
      {active.length > 1 && <WorkspaceSwitcher workspaces={access.workspaces} activeId={access.activeId} />}
      <OwnerWorkspaceRename onRename={(id, name) => setAccess(previous => previous.status === 'ready' ? {
        ...previous, workspaces: previous.workspaces.map(w => w.id === id ? { ...w, name } : w),
      } : previous)} />
      <a href="/workspace-request" className="text-xs font-semibold underline">Request or check your private workspace</a>
    </div>
  );
}

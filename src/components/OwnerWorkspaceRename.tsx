'use client';

import { useEffect, useId, useRef, useState, type FormEvent } from 'react';

const endpoint = '/api/workspaces/own-name';
type Workspace = { id: string; name: string; version: string };

function readWorkspace(value: unknown): Workspace | null {
  if (!value || typeof value !== 'object') return null;
  const { id, name, version } = value as Partial<Workspace>;
  return typeof id === 'string' && id.length > 0 && typeof name === 'string' && name.trim() &&
    typeof version === 'string' && Number.isFinite(Date.parse(version)) ? { id, name, version } : null;
}

export function OwnerWorkspaceRename({ onRename }: { onRename: (id: string, name: string) => void }) {
  const inputId = useId();
  const saveController = useRef<AbortController | null>(null);
  const [workspace, setWorkspace] = useState<Workspace | null>(null);
  const [draft, setDraft] = useState('');
  const [attempt, setAttempt] = useState(0);
  const [latest, setLatest] = useState<Workspace | null>(null);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [needsRefresh, setNeedsRefresh] = useState(false);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    const controller = new AbortController();
    async function load() {
      try {
        const response = await fetch(endpoint, { cache: 'no-store', signal: controller.signal });
        if (response.status === 404) {
          if (!controller.signal.aborted) { setError(''); setWorkspace(null); }
          return; // The feature is disabled.
        }
        if (!response.ok) throw new Error();
        const body: unknown = await response.json();
        if (controller.signal.aborted) return;
        if (!body || typeof body !== 'object' || !('workspace' in body)) throw new Error();
        if (body.workspace === null) {
          setWorkspace(null);
          setDraft('');
          setError('');
          setNeedsRefresh(false);
          return;
        }
        const received = readWorkspace(body.workspace);
        if (!received) throw new Error();
        setError('');
        setNeedsRefresh(false);
        if (attempt === 0) {
          setWorkspace(received);
          setDraft(received.name);
        } else {
          // Refresh may reveal a different signed-in account. Never carry its old draft over.
          setLatest(received);
        }
      } catch {
        if (!controller.signal.aborted) {
          setError('Could not check the name of your private workspace.');
          setNeedsRefresh(true);
        }
      }
    }
    void load();
    return () => controller.abort();
  }, [attempt]);

  useEffect(() => () => saveController.current?.abort(), []);

  function reviewLatest() {
    if (!latest) return;
    if (!workspace || latest.id !== workspace.id) setDraft(latest.name);
    setWorkspace(latest);
    setLatest(null);
    setError('');
    setNeedsRefresh(false);
    setNotice('Current name loaded. Review your changes before saving.');
  }

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!workspace || latest || needsRefresh || saveController.current) return;
    const name = draft.trim();
    if (!name || name === workspace.name || name.length > 120) return;

    const controller = new AbortController();
    saveController.current = controller;
    setSaving(true);
    setError('');
    setNotice('');
    try {
      const response = await fetch(endpoint, {
        method: 'PATCH', cache: 'no-store', signal: controller.signal,
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ id: workspace.id, version: workspace.version, name }),
      });
      const body = await response.json().catch(() => null);
      if (controller.signal.aborted) return;
      if (response.status === 409) {
        const fresh = readWorkspace(body?.latest);
        if (!fresh || fresh.id !== workspace.id) throw new Error();
        setLatest(fresh);
        setError('The name changed before you saved. Your draft is still here.');
        return;
      }
      const confirmed = readWorkspace(body?.workspace);
      if (!response.ok || !confirmed || confirmed.id !== workspace.id ||
          confirmed.name !== name || !['renamed', 'unchanged'].includes(body.state)) throw new Error();
      setWorkspace(confirmed);
      setDraft(confirmed.name);
      setNotice(body.state === 'renamed' ? 'Private workspace renamed.' : 'This name was already saved.');
      onRename(confirmed.id, confirmed.name);
    } catch {
      if (!controller.signal.aborted) {
        setNeedsRefresh(true);
        setError('Could not confirm the rename. Your draft is still here. Check the current name before retrying.');
      }
    } finally {
      if (saveController.current === controller) saveController.current = null;
      if (!controller.signal.aborted) setSaving(false);
    }
  }

  if (!workspace && !latest && !error) return null;

  return (
    <div className="space-y-2 rounded-xl border border-zinc-200 p-4">
      <h4 className="text-sm font-semibold">Your private workspace name</h4>
      <p className="text-xs text-zinc-600">This only renames your personal workspace. It does not change your active workspace or anyone’s access.</p>
      {workspace && (!latest || latest.id === workspace.id) && (
        <form onSubmit={save} className="space-y-2">
          <label htmlFor={inputId} className="block text-xs font-semibold">Name</label>
          <input id={inputId} value={draft} maxLength={120} required disabled={saving}
            className="w-full rounded-lg border border-zinc-300 px-3 py-2 text-sm"
            onChange={event => { setDraft(event.currentTarget.value); setNotice(''); }} />
          <button type="submit" disabled={saving || Boolean(latest) || needsRefresh || !draft.trim() || draft.trim() === workspace.name}
            className="rounded-lg bg-black px-3 py-2 text-xs font-semibold text-white disabled:opacity-50">
            {saving ? 'Saving…' : 'Save private name'}
          </button>
        </form>
      )}
      {error && <p role="alert" className="text-xs text-red-700">{error}</p>}
      {notice && <p role="status" className="text-xs text-zinc-700">{notice}</p>}
      {latest && <div className="space-y-1 text-xs">
        <p>Current saved name: <strong>{latest.name}</strong></p>
        <button type="button" onClick={reviewLatest} className="font-semibold underline">Use this version and review</button>
      </div>}
      {needsRefresh && !latest && <button type="button" onClick={() => setAttempt(id => id + 1)}
        className="text-xs font-semibold underline">Check the current name</button>}
    </div>
  );
}

'use client';

import { FormEvent, useEffect, useRef, useState } from 'react';

interface Row { id: string; name: string; version: string; ownerEmail: string | null; access: string; approvedAt: string | null }
interface Page { workspaces: Row[]; nextCursor: string | null }

function accessLabel(access: string) {
  switch (access) {
    case 'active': return 'Owner access active';
    case 'suspended': return 'Owner access suspended';
    case 'pending': return 'Owner access pending';
    case 'rejected': return 'Owner access declined';
    default: return 'Check owner access';
  }
}
const button = 'rounded-full border border-zinc-300 px-3 py-1.5 text-xs font-semibold hover:bg-zinc-100 disabled:opacity-50';

export default function PrivateWorkspaceDirectory({ revision }: { revision: number }) {
  const [draft, setDraft] = useState('');
  const [search, setSearch] = useState('');
  const [cursor, setCursor] = useState<string | null>(null);
  const [previous, setPrevious] = useState<(string | null)[]>([]);
  const [refresh, setRefresh] = useState(0);
  const [page, setPage] = useState<Page | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [edit, setEdit] = useState<Row | null>(null);
  const [newName, setNewName] = useState('');
  const [renameError, setRenameError] = useState('');
  const [latest, setLatest] = useState<{ name: string; version: string } | null>(null);
  const [saving, setSaving] = useState(false);
  const [receipt, setReceipt] = useState<{ before: string; after: string } | null>(null);
  const saveInProgress = useRef(false);

  async function rename(event: FormEvent) {
    event.preventDefault();
    if (!edit || latest || saveInProgress.current || !newName.trim() || newName.trim() === edit.name) return;
    saveInProgress.current = true;
    setSaving(true); setRenameError('');
    try {
      const response = await fetch('/api/admin/private-workspaces', {
        method: 'PATCH', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ id: edit.id, version: edit.version, name: newName }),
      });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) {
        if (response.status === 409 && typeof data.latest?.version === 'string' && typeof data.latest?.name === 'string') setLatest(data.latest);
        throw new Error(data.error || 'Could not confirm the rename. Your draft is still open.');
      }
      if (data.workspace?.id !== edit.id || data.workspace.name !== newName.trim() ||
          typeof data.workspace.version !== 'string' || data.workspace.version === edit.version) {
        throw new Error('Could not confirm the rename. Your draft is still open.');
      }
      setReceipt({ before: edit.name, after: data.workspace.name }); setEdit(null);
      setRefresh(n => n + 1);
    } catch (err) {
      setRenameError(err instanceof Error ? err.message : 'Could not confirm the rename.');
    } finally {
      saveInProgress.current = false; setSaving(false);
    }
  }

  useEffect(() => {
    const controller = new AbortController();
    setLoading(true); setError(''); setPage(null);
    const query = new URLSearchParams({ name: search });
    if (cursor) query.set('after', cursor);
    void (async () => {
      try {
        const response = await fetch('/api/admin/private-workspaces?' + query, { cache: 'no-store', signal: controller.signal });
        if (!response.ok) throw new Error(response.status === 401 ? 'Sign in again to see private workspaces.' :
          response.status === 403 ? 'Platform administrator access required.' : 'Could not load private workspaces.');
        const data = await response.json();
        if (!Array.isArray(data.workspaces) || (data.nextCursor !== null && typeof data.nextCursor !== 'string')) {
          throw new Error('Could not verify the private workspace list.');
        }
        if (!controller.signal.aborted) setPage(data);
      } catch (err) {
        if (!controller.signal.aborted) setError(err instanceof Error && err.message.startsWith('Sign in') ? err.message :
          err instanceof Error && err.message === 'Platform administrator access required.' ? err.message : 'Could not load private workspaces.');
      } finally {
        if (!controller.signal.aborted) setLoading(false);
      }
    })();
    return () => controller.abort();
  }, [cursor, refresh, revision, search]);

  function submit(event: FormEvent) {
    event.preventDefault();
    setSearch(draft.trim()); setCursor(null); setPrevious([]); setRefresh(n => n + 1);
  }
  return (
    <section className="space-y-3" aria-labelledby="private-directory-title" aria-busy={loading}>
      <h2 id="private-directory-title" className="text-sm font-bold uppercase tracking-wider">Private workspace directory</h2>
      <p className="text-xs text-zinc-600">Check which private workspace belongs to each owner and whether their access is active. Shared workspaces are managed separately below.</p>
      <form onSubmit={submit} className="flex flex-wrap items-end gap-2">
        <label className="flex min-w-0 flex-1 flex-col gap-1 text-xs font-medium">
          Workspace name
          <input type="search" value={draft} onChange={e => setDraft(e.target.value)} maxLength={120} className="w-full rounded-lg border border-zinc-300 px-3 py-2 text-sm" />
        </label>
        <button type="submit" className={button}>Search workspaces</button>
        <button type="button" className={button} disabled={loading} onClick={() => setRefresh(n => n + 1)}>Refresh directory</button>
      </form>
      {receipt && <div className="rounded-lg border border-zinc-200 bg-white p-3 text-sm">
        <p role="status">Renamed {receipt.before} to {receipt.after}. Access is unchanged.</p>
        <button type="button" className={button} onClick={() => {
          setDraft(receipt.after); setSearch(receipt.after); setCursor(null); setPrevious([]); setRefresh(n => n + 1);
        }}>Find renamed workspace</button>
      </div>}
      {edit && <form onSubmit={rename} className="space-y-2 rounded-lg border border-zinc-200 bg-white p-3" aria-label="Rename private workspace">
        <p className="text-sm">Renaming <strong>{edit.name}</strong> · {edit.ownerEmail ?? edit.id}</p>
        <label className="flex flex-col gap-1 text-xs font-medium">New workspace name
          <input autoFocus value={newName} onChange={e => setNewName(e.target.value)} required maxLength={120} disabled={saving}
            className="rounded-lg border border-zinc-300 px-3 py-2 text-sm" />
        </label>
        {renameError && <p className="text-sm text-red-700" role="alert">{renameError}</p>}
        {latest && <div className="space-y-1 text-sm">
          <p>Current name: <strong>{latest.name}</strong></p>
          <button type="button" className={button} onClick={() => {
            setEdit({ ...edit, ...latest }); setLatest(null); setRenameError('');
          }}>Keep my draft and review</button>
        </div>}
        <div className="flex flex-wrap gap-2">
          <button type="submit" disabled={saving || !!latest || !newName.trim() || newName.trim() === edit.name} className={button}>{saving ? 'Saving…' : 'Save name'}</button>
          <button type="button" disabled={saving} className={button} onClick={() => setEdit(null)}>Cancel rename</button>
        </div>
      </form>}
      {loading && <p className="text-sm text-zinc-500" role="status">Loading private workspaces…</p>}
      {error && <p className="text-sm text-red-700" role="alert">{error}</p>}
      {page?.workspaces.length === 0 && <p className="text-sm text-zinc-500" role="status">{search ? 'No private workspaces match that name.' : 'No private workspaces on this page.'}</p>}
      {!!page?.workspaces.length && <ul className="space-y-2">
        {page.workspaces.map(w => <li key={w.id} className="flex flex-wrap justify-between gap-x-5 gap-y-2 rounded-lg border border-zinc-200 bg-white p-3 text-sm">
          <div className="min-w-0 break-words">
            <p className="font-semibold">{w.name}</p>
            <p className="text-xs text-zinc-600">{w.ownerEmail ?? 'Owner email unavailable'}</p>
            {!w.ownerEmail && <p className="break-all text-xs text-zinc-500">Workspace ID: {w.id}</p>}
          </div>
          <div className="text-xs">
            <p className="font-semibold">{accessLabel(w.access)}</p>
            <button type="button" className={button} disabled={!!edit || !w.version} aria-label={'Rename ' + w.name + (w.ownerEmail ? ' for ' + w.ownerEmail : '')} onClick={() => {
              setReceipt(null); setLatest(null); setRenameError(''); setNewName(w.name); setEdit(w);
            }}>Rename</button>
            <p className="text-zinc-600">{w.approvedAt ? 'Approved ' + new Date(w.approvedAt).toLocaleDateString(undefined, { timeZone: 'Africa/Johannesburg', dateStyle: 'medium' }) : 'No linked approval date'}</p>
          </div>
        </li>)}
      </ul>}
      {(previous.length > 0 || page?.nextCursor) && <div className="flex gap-2" aria-label="Directory pages" role="group">
        <button type="button" className={button} disabled={loading || !previous.length} onClick={() => {
          setCursor(previous[previous.length - 1]); setPrevious(previous.slice(0, -1));
        }}>Previous page</button>
        <button type="button" className={button} disabled={loading || !page?.nextCursor} onClick={() => {
          if (page?.nextCursor) { setPrevious([...previous, cursor]); setCursor(page.nextCursor); }
        }}>Next page</button>
      </div>}
    </section>
  );
}

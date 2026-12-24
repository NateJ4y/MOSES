import React, { useState } from 'react';

type Profile = { id: string; name: string };
type Preview = { workspaceId: string; ownerName: string; leadName: string; profiles: Profile[]; nextCursor: string | null };
type Saved = { projectId: string; existing: boolean; clientProfileId: string; clientName: string };

export function DeliveryHandoffPanel({ leadId, onOpen, onPrepared }: { leadId: string; onOpen: (projectId: string) => Promise<void>; onPrepared?: () => void }) {
  const [preview, setPreview] = useState<Preview | null>(null);
  const [profileId, setProfileId] = useState('');
  const [saved, setSaved] = useState<Saved | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const profile = preview?.profiles.find(item => item.id === profileId);

  async function run(action: () => Promise<void>) {
    setBusy(true);
    setError('');
    try { await action(); }
    catch (error) { setError(error instanceof Error ? error.message : 'Could not confirm delivery. Try again.'); }
    finally { setBusy(false); }
  }

  async function load(more = false) {
    await run(async () => {
      const params = new URLSearchParams({ leadId });
      if (more && preview?.nextCursor) {
        params.set('cursor', preview.nextCursor);
        params.set('workspaceId', preview.workspaceId);
      }
      const response = await fetch('/api/delivery-handoff?' + params, { cache: 'no-store' });
      const body = await response.json();
      if (!response.ok) throw new Error(body.error);
      const page = body as Preview;
      if (more && preview) {
        const profiles = new Map([...preview.profiles, ...page.profiles].map(item => [item.id, item]));
        setPreview({ ...page, profiles: [...profiles.values()] });
      } else {
        setProfileId('');
        setPreview(page);
      }
    });
  }

  async function confirm() {
    if (!preview || !profile) return;
    await run(async () => {
      const response = await fetch('/api/delivery-handoff', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ leadId, workspaceId: preview.workspaceId, profileId: profile.id, profileName: profile.name, confirmed: true }),
      });
      const body = await response.json();
      if (!response.ok || typeof body.projectId !== 'string' || !body.projectId ||
          body.clientProfileId !== profile.id || typeof body.clientName !== 'string' || !body.clientName.trim()) {
        throw new Error(body.error || 'The project save was not confirmed. Reopen the preview before trying again.');
      }
      setSaved({ projectId: body.projectId, existing: body.existing === true, clientProfileId: body.clientProfileId, clientName: body.clientName });
      onPrepared?.();
    });
  }

  return (
    <section aria-label="Delivery handoff" className="md:col-span-2 rounded-xl border border-zinc-200 p-3 space-y-2">
      <h3 className="text-xs font-bold">Delivery handoff</h3>
      {saved ? (
        <>
          <p role="status" className="text-xs">{saved.existing ? 'This lead already has a delivery project.' : 'Delivery project created with one internal kickoff task.'}</p>
          <p className="text-xs break-all">Linked client: <strong>{saved.clientName}</strong> ({saved.clientProfileId})</p>
          <button disabled={busy} type="button" onClick={() => void run(() => onOpen(saved.projectId))} className="text-xs font-semibold underline">Open Digital Operations</button>
        </>
      ) : preview ? (
        <>
          <p className="text-xs">Won lead: <strong>{preview.leadName}</strong></p>
          {preview.profiles.length ? (
            <label className="block text-xs">Existing client profile
              <select disabled={busy} value={profileId} onChange={e => setProfileId(e.target.value)} className="mt-1 w-full rounded-lg border border-zinc-200 p-2">
                <option value="">Choose explicitly</option>
                {preview.profiles.map(item => <option key={item.id} value={item.id}>{item.name} ({item.id})</option>)}
              </select>
            </label>
          ) : <p className="text-xs">{preview.nextCursor ? 'No active profiles in this batch.' : 'No active client profiles found. Create the profile in Client DNA, then reopen this preview.'}</p>}
          {preview.nextCursor && <button disabled={busy} type="button" onClick={() => void load(true)} className="min-h-9 text-xs font-semibold underline">Show more profiles</button>}
          {profile && <p className="text-xs break-all">Selected client: <strong>{profile.name}</strong> ({profile.id})</p>}
          <p className="text-xs text-zinc-600">One internal task: Confirm scope and agree kickoff. Assigned to {preview.ownerName}. This creates a Client delivery project without confirmed scope or a kickoff date. Nothing will be sent.</p>
          <div className="flex flex-wrap gap-3">
            <button disabled={busy || !profile} type="button" onClick={() => void confirm()} className="rounded-full bg-black px-3 py-2 text-xs font-semibold text-white disabled:opacity-40">{busy ? 'Saving…' : 'Confirm delivery project'}</button>
            <button disabled={busy} type="button" onClick={() => { setPreview(null); setError(''); }} className="text-xs underline">Close preview</button>
          </div>
        </>
      ) : (
        <button disabled={busy} type="button" onClick={() => void load()} className="rounded-full border border-zinc-300 px-3 py-2 text-xs font-semibold disabled:opacity-40">{busy ? 'Loading…' : 'Prepare delivery handoff'}</button>
      )}
      {error && <p role="alert" className="text-xs text-rose-800">{error}</p>}
    </section>
  );
}

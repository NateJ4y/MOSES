import React, { useState } from 'react';
import type { DigitalOpsProject } from '../../types';

export function DeliveryStatus({ project, onOpen }: { project: DigitalOpsProject; onOpen?: (id: string) => Promise<void> }) {
  const [error, setError] = useState('');
  const [opening, setOpening] = useState(false);
  const kickoff = project.tasks?.find(task => task.id.startsWith('kickoff-'));
  async function open() {
    if (!onOpen) return;
    setOpening(true);
    setError('');
    try { await onOpen(project.id); }
    catch (error) { setError(error instanceof Error ? error.message : 'Could not open the project.'); }
    finally { setOpening(false); }
  }
  return <section aria-label="Linked delivery project" className="rounded-xl border border-zinc-200 bg-zinc-50 p-3 space-y-1 break-words">
    <div className="flex flex-wrap items-center justify-between gap-2">
      <span className="text-[10px] font-bold uppercase tracking-wide text-zinc-500">Linked delivery project</span>
      <span className="text-[10px] rounded-full bg-white px-2 py-1 border border-zinc-200">{project.archivedAt ? 'Archived' : project.status.replaceAll('_', ' ').toLowerCase()}</span>
    </div>
    <p className="text-sm font-semibold">{project.serviceName}</p>
    {project.clientProfileId && <p className="text-xs break-all">Linked client: <strong>{project.client}</strong> ({project.clientProfileId})</p>}
    {kickoff && <p className="text-xs text-zinc-600">{kickoff.completed ? 'Kickoff checklist complete' : 'Kickoff checklist open'}{kickoff.ownerName ? ' · ' + kickoff.ownerName : ''}</p>}
    {!project.archivedAt && project.nextAction && <p className="text-xs"><strong>Next:</strong> {project.nextAction}</p>}
    {onOpen && <button type="button" disabled={opening} onClick={() => void open()} className="min-h-9 text-[11px] underline font-semibold">{opening ? 'Opening…' : 'Open in Digital Operations'}</button>}
    {error && <p className="text-xs text-rose-800" role="alert">{error}</p>}
  </section>;
}

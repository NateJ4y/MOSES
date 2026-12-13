import { useEffect, useState } from 'react';
import type { Lead } from '@/types';
import { followUpAgenda, localCalendarMonth, parseFollowUpFields, type FollowUp } from '@/lib/follow-up';

async function mutate(payload: Record<string, unknown>): Promise<FollowUp> {
  const response = await fetch('/api/follow-ups', {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(payload)
  });
  const result = await response.json().catch(() => ({}));
  if (!response.ok || result.record?.id !== payload.id) throw new Error(result.error || 'No save was confirmed. Try again.');
  return result.record;
}

const field = 'w-full min-w-0 rounded-lg border border-zinc-300 bg-white px-3 py-2 text-sm';
const button = 'min-h-10 rounded-lg border border-zinc-300 px-3 py-2 text-sm font-medium disabled:opacity-50';

export function FollowUpComposer({ leads, initialLeadId, initialDueDate, ownerName, onClose }: {
  leads: Lead[]; initialLeadId?: string; initialDueDate?: string; ownerName: string; onClose: () => void;
}) {
  const [leadId, setLeadId] = useState(initialLeadId || '');
  const chosen = leads.find(lead => lead.id === leadId);
  const [title, setTitle] = useState(() => chosen?.nextAction && !/^research required$/i.test(chosen.nextAction) ? chosen.nextAction.slice(0, 160) : 'Follow up with prospect');
  const [dueDate, setDueDate] = useState(() => initialDueDate || (/^\d{4}-\d{2}-\d{2}$/.test(chosen?.followUpDate || '') ? chosen!.followUpDate : ''));
  const [id] = useState(() => 'follow-up-' + crypto.randomUUID());
  const [saving, setSaving] = useState(false);
  const [suggesting, setSuggesting] = useState(false);
  const [error, setError] = useState('');
  const [saved, setSaved] = useState<FollowUp | null>(null);
  const eligible = leads.filter(lead => !lead.archivedAt && lead.contactRestriction !== 'OPT_OUT');

  async function suggest() {
    if (!leadId || saving || suggesting) return;
    setSuggesting(true); setError('');
    try {
      const response = await fetch('/api/follow-ups', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ action: 'suggest', leadId }) });
      const result = await response.json().catch(() => ({}));
      if (!response.ok || typeof result.title !== 'string') throw new Error(result.error || 'AI could not suggest a title.');
      setTitle(result.title);
    } catch (cause) { setError(cause instanceof Error ? cause.message : 'AI could not suggest a title.'); }
    finally { setSuggesting(false); }
  }

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    if (saving || suggesting || saved || !eligible.some(lead => lead.id === leadId)) return;
    if (!parseFollowUpFields({ title, dueDate })) { setError('Enter a title and valid due date.'); return; }
    setSaving(true);
    setError('');
    try { setSaved(await mutate({ action: 'create', id, leadId, title, dueDate })); }
    catch (cause) { setError(cause instanceof Error ? cause.message : 'The task could not be saved.'); }
    finally { setSaving(false); }
  }
  return (
    <section aria-label="Review lead follow-up" className="shrink-0 overflow-auto max-h-[48dvh] mx-3 mt-3 rounded-2xl border border-zinc-200 bg-white p-4 text-zinc-900 shadow-sm">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="text-base font-semibold">{saved ? 'Follow-up task saved' : 'Review follow-up task'}</h3>
        <button type="button" onClick={onClose} disabled={saving || suggesting} className={button}>{saved ? 'Close' : 'Cancel'}</button>
      </div>
      {saved ? <p role="status" className="text-sm">{saved.title} · {saved.business} · {saved.ownerName} · {saved.dueDate}. Find it in the Digital Operations calendar. No message was sent.</p> : (
        <form onSubmit={submit} className="space-y-3">
          <p className="mt-1 text-sm text-zinc-600">Creates an internal task only. It does not send or schedule a message.</p>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <label className="text-sm">Lead<select value={leadId} required onChange={event => {
              const next = eligible.find(lead => lead.id === event.target.value);
              setLeadId(event.target.value);
              setTitle(next?.nextAction && !/^research required$/i.test(next.nextAction) ? next.nextAction.slice(0, 160) : 'Follow up with prospect');
              setDueDate(initialDueDate || (/^\d{4}-\d{2}-\d{2}$/.test(next?.followUpDate || '') ? next!.followUpDate : ''));
            }} disabled={saving || suggesting} className={field}><option value="">Choose an active lead</option>{eligible.map(lead => <option key={lead.id} value={lead.id}>{lead.business}</option>)}</select></label>
            <label className="text-sm">Task title<input value={title} maxLength={160} required disabled={saving || suggesting} onChange={event => setTitle(event.target.value)} className={field} /></label>
            <label className="text-sm">Due date<input type="date" required value={dueDate} disabled={saving || suggesting} onChange={event => setDueDate(event.target.value)} className={field} /></label>
            <div className="text-sm">Owner<p className="mt-2 font-medium">{ownerName || 'You (signed-in workspace member)'}</p></div>
          </div>
          {error && <p role="alert" className="text-sm text-rose-800">{error}</p>}
          <button type="button" disabled={saving || suggesting || !leadId} onClick={() => void suggest()} className={button + " mr-2"}>{suggesting ? "Asking MOSES…" : "Suggest title with AI"}</button>
          <button type="submit" disabled={saving || suggesting || !leadId} className={button + ' bg-zinc-950 text-white'}>{saving ? 'Saving…' : 'Confirm and create task'}</button>
        </form>
      )}
    </section>
  );
}

export function FollowUpQueue() {
  const [rows, setRows] = useState<FollowUp[]>([]);
  const [viewer, setViewer] = useState({ id: '', canManage: false });
  const [loading, setLoading] = useState(true);
  const [archived, setArchived] = useState(false);
  const [calendar, setCalendar] = useState(false);
  const [month, setMonth] = useState(localCalendarMonth);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [editing, setEditing] = useState<FollowUp | null>(null);
  useEffect(() => {
    const abort = new AbortController();
    fetch('/api/follow-ups', { cache: 'no-store', signal: abort.signal })
      .then(async response => {
        const value = await response.json();
        if (!response.ok || !Array.isArray(value.records)) throw new Error(value.error || 'Follow-ups could not load.');
        setRows(value.records);
        setViewer({ id: value.viewerId, canManage: value.canManage });
      })
      .catch(() => { if (!abort.signal.aborted) setError('Follow-ups could not load. Refresh MOSES to retry.'); })
      .finally(() => { if (!abort.signal.aborted) setLoading(false); });
    return () => abort.abort();
  }, []);

  async function save(detail: Record<string, unknown>) {
    if (busy) return;
    setBusy(true); setError('');
    try {
      const task = await mutate(detail);
      setRows(previous => previous.map(row => row.id === task.id ? task : row)); setEditing(null);
    } catch (cause) { setError(cause instanceof Error ? cause.message : 'The change was not saved.'); }
    finally { setBusy(false); }
  }
  const visible = rows.filter(row => archived === (row.status === 'ARCHIVED')).sort((a, b) => a.dueDate.localeCompare(b.dueDate));
  const groups = calendar ? followUpAgenda(rows, month) : [{ date: '', tasks: visible }];
  return <section aria-label="Lead follow-up tasks" className="shrink-0 rounded-2xl border border-zinc-200 p-4 space-y-3">
    <div className="flex flex-wrap items-center justify-between gap-2">
      <h3 className="font-semibold">Lead follow-up tasks</h3>
      <div className="flex flex-wrap gap-2">
        <button type="button" aria-pressed={calendar} onClick={() => { setCalendar(!calendar); setEditing(null); }} className={button}>{calendar ? 'Task list' : 'Follow-up calendar'}</button>
        {!calendar && <button type="button" aria-pressed={archived} onClick={() => { setArchived(!archived); setEditing(null); }} className={button}>{archived ? 'Show current tasks' : 'Show archived tasks'}</button>}
      </div>
    </div>
    {calendar && <div className="flex flex-wrap items-end justify-between gap-2">
      <label className="text-sm">Month<input type="month" value={month} onChange={event => setMonth(event.target.value)} className={field} /></label>
      <p className="text-xs text-zinc-600">Open tasks in this MOSES workspace. No external calendar is changed.</p>
    </div>}
    {loading && <p role="status" className="text-sm text-zinc-600">Loading follow-ups…</p>}
    {error && <p role="alert" className="text-sm text-rose-800">{error}</p>}
    {!loading && !error && !groups.some(group => group.tasks.length) && <p className="text-sm text-zinc-600">{calendar ? 'No open follow-ups in this month.' : archived ? 'No archived follow-ups.' : 'No follow-ups yet. Create one in Outreach or ask Command.'}</p>}
    {groups.map(group => <div key={group.date || 'all'} className="space-y-2">{calendar && <h4 className="text-sm font-semibold">
      <time dateTime={group.date}>{new Intl.DateTimeFormat(undefined, { dateStyle: 'long', timeZone: 'UTC' }).format(new Date(group.date + 'T00:00:00Z'))}</time>
    </h4>}
    {group.tasks.map(task => <article key={task.id} className="rounded-lg bg-zinc-50 p-3 space-y-2">
      <div className="text-sm"><strong>{task.title}</strong><p>{task.business} · {task.ownerName} · Due {task.dueDate} · {task.status === 'DONE' ? 'Complete' : task.status === 'ARCHIVED' ? 'Archived' : task.hold ? 'Paused' : 'Open'}</p></div>
      {task.hold && <p className="text-xs text-zinc-600">{task.hold === 'DO_NOT_CONTACT' ? 'Lead is marked do not contact.' : task.hold === 'LEAD_ARCHIVED' ? 'Lead is archived.' : 'Lead is no longer available.'}</p>}
      {(task.ownerId === viewer.id || viewer.canManage) && (editing?.id === task.id && !task.hold ?
        <form onSubmit={event => { event.preventDefault(); void save({ action: 'edit', id: task.id, title: editing.title, dueDate: editing.dueDate }); }} className="space-y-2">
          <input aria-label="Task title" value={editing.title} onChange={event => setEditing({ ...editing, title: event.target.value })} required maxLength={160} className={field} />
          <input aria-label="Due date" type="date" value={editing.dueDate} onChange={event => setEditing({ ...editing, dueDate: event.target.value })} required className={field} />
          <button type="submit" disabled={busy} className={button}>Save task</button> <button type="button" disabled={busy} onClick={() => setEditing(null)} className={button}>Cancel</button>
        </form> :
        <div className="flex flex-wrap gap-2">
          {!task.hold && (calendar || !archived) && <button type="button" disabled={busy} onClick={() => setEditing(task)} className={button}>Edit</button>}
          {(calendar || !archived) && !(task.hold && task.status === 'DONE') && <button type="button" disabled={busy} onClick={() => void save({ action: 'status', id: task.id, status: task.status === 'DONE' ? 'OPEN' : 'DONE' })} className={button}>{task.status === 'DONE' ? 'Reopen' : 'Complete'}</button>}
          <button type="button" disabled={busy || Boolean(task.hold && task.status === 'ARCHIVED')} onClick={() => void save({ action: 'status', id: task.id, status: task.status === 'ARCHIVED' ? 'OPEN' : 'ARCHIVED' })} className={button}>{task.status === 'ARCHIVED' ? 'Restore' : 'Archive'}</button>
        </div>)}
    </article>)}
    </div>)}
  </section>;
}

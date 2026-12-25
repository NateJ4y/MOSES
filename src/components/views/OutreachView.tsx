import React, { useEffect, useMemo, useRef, useState } from 'react';
import { ChevronDown, ChevronUp, Info, Send, ShieldCheck } from 'lucide-react';
import type { ActivityRecord, ActivityType, DigitalOpsProject, Lead, OutreachChannel, OutreachRecord, SkeemStageId } from '../../types';
import { OPT_OUT_NEXT_ACTION, SKEEM_PRINCIPLE, clearRecordedOptOut, SKEEM_STAGES, addCountingDays, sastDateKey, canContact, coldSequenceStatus, getSkeemStage, stageAdvanceCheck } from '../../lib/skeem';
import { useAccess } from '../AccessContext';
import { LeadRail, useLeadRows } from '../skeem/LeadRail';
import { CoachPanel, type SaveDraftInput } from '../skeem/CoachPanel';
import { Conversation } from '../skeem/Conversation';
import { DeliveryStatus } from '../workspace/DeliveryStatus';
import { linkedDeliveryProjects } from '../../lib/workspace/delivery-flow';
import { DeliveryHandoffPanel } from '../skeem/DeliveryHandoffPanel';
import { DealPanel, type Commit } from '../skeem/DealPanel';
import { PRICEBOOK } from '../../lib/skeem';
import { nice, newId } from '../skeem/util';
import type { TimelineRow } from '../../lib/skeem/timeline-save';

interface OutreachViewProps {
  leads: Lead[];
  initialLead?: Lead | null;
  outreach: OutreachRecord[];
  activities: ActivityRecord[];
  onUpdateLead: (lead: Lead) => Promise<boolean>;
  leadSaving?: boolean;
  onSaveOutreach: (row: OutreachRecord) => Promise<boolean>;
  onSaveActivity: (row: ActivityRecord) => Promise<boolean>;
  canPersist: boolean;
  writeError?: string | null;
  userName?: string;
  onCreateFollowUp?: (lead: Lead) => void;
  deliveryProjects?: DigitalOpsProject[];
  onDeliveryPrepared?: () => void;
  onOpenDeliveryProject?: (projectId: string) => Promise<void>;
}

export const OutreachView: React.FC<OutreachViewProps> = ({
  leads, initialLead, outreach, activities, onUpdateLead, onSaveOutreach, onSaveActivity, canPersist: recordsReady, leadSaving, writeError, userName, onCreateFollowUp, onOpenDeliveryProject, onDeliveryPrepared, deliveryProjects = []
}) => {
  const { isPlatformAdmin, email } = useAccess();
  const [selectedId, setSelectedId] = useState(initialLead?.id || '');
  const [notice, setNotice] = useState('');
  const pendingCreates = useRef(new Map<string, OutreachRecord>());
  const inFlight = useRef(new Set<string>());
  const [guideOpen, setGuideOpen] = useState(false);
  const [guideStage, setGuideStage] = useState<SkeemStageId>('OPENING');
  const rows = useLeadRows(leads, outreach);

  // Open the most urgent prospect by default so the first screen already says who needs you.
  const activeId = selectedId && leads.some((l) => l.id === selectedId) ? selectedId : rows[0]?.lead.id || '';
  const lead = leads.find((l) => l.id === activeId) || null;
  const records = useMemo(() => outreach.filter((r) => r.leadId === activeId), [outreach, activeId]);
  const leadActivities = useMemo(() => activities.filter((a) => a.leadId === activeId).sort((a, b) => b.at.localeCompare(a.at)).slice(0, 15), [activities, activeId]);
  const cold = useMemo(() => (lead ? coldSequenceStatus(lead, records) : null), [lead, records]);
  const allowed = !!lead && canContact(lead);
  const delivery = lead ? linkedDeliveryProjects(deliveryProjects, 'sourceLeadId', lead.id)[0] : null;
  const actor = (userName || '').trim() || email || undefined;

  useEffect(() => { setNotice(''); if (lead?.skeemStage) setGuideStage(lead.skeemStage); }, [activeId]); // eslint-disable-line react-hooks/exhaustive-deps

  const canPersist = recordsReady && !leadSaving;
  const guard = () => {
    if (!canPersist) { setNotice('Saving is unavailable: MOSES has not finished loading your records. Nothing was saved.'); return false; }
    return true;
  };
  const log = async (type: ActivityType, summary: string, detail?: string, stage?: SkeemStageId) => {
    if (!lead) return false;
    return onSaveActivity({ id: newId('act'), leadId: lead.id, type, summary, detail, stage, at: new Date().toISOString(), actor });
  };
  const patchLead = async (patch: Partial<Lead>) => lead ? onUpdateLead({ ...lead, ...patch }) : false;
  const commit: Commit = async (patch, activity) => {
    if (!guard() || !await patchLead(patch)) return;
    if (activity && !await log(activity.type, activity.summary, activity.detail, activity.stage)) {
      setNotice('Lead changes saved. The activity entry could not be confirmed.');
    }
  };

  const saveWithKey = async (key: string, make: () => OutreachRecord) => {
    if (inFlight.current.has(key)) return false;
    const row = pendingCreates.current.get(key) ?? make();
    pendingCreates.current.set(key, row);
    inFlight.current.add(key);
    try {
      const saved = await onSaveOutreach(row);
      if (saved) pendingCreates.current.delete(key);
      return saved;
    } finally { inFlight.current.delete(key); }
  };

  const saveDraft = async (d: SaveDraftInput) => {
    if (!lead || !allowed || !d.content.trim() || !guard()) return false;
    const key = JSON.stringify(['draft', lead.id, d.stage, d.channel, d.sequence, d.subject, d.content]);
    if (!await saveWithKey(key, () => ({ id: newId('out'), leadId: lead.id, stage: d.stage, channel: d.channel, direction: 'OUTBOUND', sequence: d.sequence, content: d.content, subject: d.subject, status: 'DRAFT', createdAt: new Date().toISOString(), createdBy: actor }))) return false;
    const logged = await log('DRAFT_SAVED', `Saved a ${nice(d.channel)} draft`, undefined, d.stage);
    setNotice(logged ? 'Draft saved. Nothing was sent.' : 'Draft saved, but the activity entry could not be confirmed. Nothing was sent.');
    return true;
  };
  const updateDraft = (row: OutreachRecord, changes: Partial<OutreachRecord>) => {
    const version = (row as TimelineRow).recordVersion;
    if (!version) {
      setNotice('This draft is missing its saved version. Reload MOSES before updating it.');
      return Promise.resolve(false);
    }
    const key = JSON.stringify(['update', row.id, version, changes.status]);
    return saveWithKey(key, () => ({ ...row, ...changes }));
  };
  const markSent = async (r: OutreachRecord) => {
    if (!lead || !guard() || inFlight.current.has(r.id)) return;
    if (!canContact(lead)) { setNotice('This prospect is marked do not contact. Nothing can be recorded as sent.'); return; }
    if (!window.confirm('Confirm you have actually sent this message yourself. MOSES never sends it for you.')) return;
    inFlight.current.add(r.id);
    try {
      const now = new Date().toISOString();
      if (!await updateDraft(r, { status: 'SENT', sentAt: now, updatedAt: now })) return;
      const dateSaved = await patchLead({ lastContact: sastDateKey(now) });
      const logged = await log('OUTREACH_SENT', `Recorded a ${nice(r.channel)} message as sent`, undefined, r.stage);
      setNotice(dateSaved && logged ? 'Recorded as sent.' : 'Recorded as sent in Conversation. The lead date or activity entry could not be confirmed.');
    } finally { inFlight.current.delete(r.id); }
  };
  const discard = async (r: OutreachRecord) => {
    if (!guard() || inFlight.current.has(r.id)) return;
    inFlight.current.add(r.id);
    try {
      if (!await updateDraft(r, { status: 'CANCELLED', updatedAt: new Date().toISOString() })) return;
      if (!await log('DRAFT_CANCELLED', `Discarded a ${nice(r.channel)} draft`, undefined, r.stage)) setNotice('Draft discarded. The activity entry could not be confirmed.');
    } finally { inFlight.current.delete(r.id); }
  };
  const recordReply = async (text: string, channel: OutreachChannel) => {
    if (!lead || !guard()) return false;
    const now = new Date().toISOString();
    const key = JSON.stringify(['reply', lead.id, channel, text]);
    if (!await saveWithKey(key, () => ({ id: newId('out'), leadId: lead.id, stage: lead.skeemStage || 'OPENING', channel, direction: 'INBOUND', sequence: 'OTHER', content: text, status: 'RECEIVED', createdAt: now, sentAt: now, createdBy: actor }))) return false;
    const dateSaved = await patchLead({ lastContact: sastDateKey(now) });
    const logged = await log('REPLY_RECEIVED', `Prospect replied on ${nice(channel)}`, text.slice(0, 300), lead.skeemStage);
    if (!dateSaved || !logged) setNotice('Reply saved in Conversation. The lead date or activity entry could not be confirmed.');
    return true;
  };
  const setStage = async (stage: SkeemStageId) => {
    if (!lead || !guard()) return;
    const check = stageAdvanceCheck(lead, stage);
    if (check.blockers.length) return;
    if (check.warnings.length && !window.confirm(check.warnings.join('\n\n') + '\n\nRecord this stage anyway?')) return;
    if (!await patchLead({ skeemStage: stage })) return;
    const logged = await log('STAGE_CHANGED', `SKEEM stage: ${lead.skeemStage ? getSkeemStage(lead.skeemStage).name : 'not set'} → ${getSkeemStage(stage).name}`, undefined, stage);
    setNotice(`Recorded: ${lead.business} is at stage ${getSkeemStage(stage).number} (${getSkeemStage(stage).name}). The CRM status is unchanged.${logged ? '' : ' The activity entry could not be confirmed.'}`);
  };
  const setNextAction = async (text: string, dueInDays?: number) => {
    if (!lead || !allowed || !guard()) return;
    const patch: Partial<Lead> = { nextAction: text };
    if (dueInDays != null) patch.followUpDate = sastDateKey(addCountingDays(Date.now(), dueInDays));
    if (!await patchLead(patch)) return;
    const logged = await log('FOLLOW_UP_SET', `Next action: ${text}`, patch.followUpDate ? `Follow-up ${patch.followUpDate}` : undefined);
    setNotice(logged ? 'Next action saved on the lead.' : 'Next action saved on the lead. The activity entry could not be confirmed.');
  };
  const recordOptOut = async () => {
    if (!lead || !guard()) return;
    if (!window.confirm('Record that this prospect has opted out or asked to stop contact? This cancels draft messages and clears the follow-up date.')) return;
    const now = new Date().toISOString();
    if (!await patchLead({ contactRestriction: 'OPT_OUT', followUpDate: '', nextAction: OPT_OUT_NEXT_ACTION })) return;
    const cancellations = await Promise.all(records.filter(r => r.status === 'DRAFT').map(r => updateDraft(r, { status: 'CANCELLED', updatedAt: now })));
    const logged = await log('OPT_OUT_RECORDED', 'Opt-out / request to stop contact recorded');
    setNotice(cancellations.every(Boolean) && logged ? 'Opt-out saved. Drafts shown here were cancelled and follow-ups are blocked.' : 'Opt-out saved and follow-ups are blocked. Some draft cancellations or the activity entry could not be confirmed.');
  };
  const clearOptOut = async () => {
    if (!lead || lead.contactRestriction !== 'OPT_OUT' || !guard()) return;
    if (!window.confirm('Only clear this if the prospect themselves has re-opened the conversation. Clear the opt-out?')) return;
    if (!await patchLead(clearRecordedOptOut(lead))) return;
    const logged = await log('OPT_OUT_CLEARED', 'Opt-out cleared');
    setNotice(logged ? 'Opt-out cleared.' : 'Opt-out cleared. The activity entry could not be confirmed.');
  };

  const stage = getSkeemStage(guideStage);
  const recorded = lead?.skeemStage;

  return (
    <div className="h-full flex flex-col @4xl:flex-row bg-white text-zinc-900 font-sans overflow-hidden">
      <aside className="hidden @4xl:block w-56 shrink-0 border-r border-zinc-200"><LeadRail leads={leads} outreach={outreach} selectedId={activeId} onSelect={setSelectedId} /></aside>

      <div className="flex-1 min-w-0 overflow-y-auto scrollbar-thin">
        <div className="max-w-4xl mx-auto p-4 sm:p-6 space-y-5">
          <header className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
            <div><div className="flex items-center gap-2"><Send size={16} /><h2 className="font-display text-lg font-bold tracking-tight">SKEEM Coach</h2></div><p className="text-xs text-zinc-500 mt-0.5">{SKEEM_PRINCIPLE} Every interaction has a next move, and every next move is recorded.</p></div>
            <span className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-zinc-100 border border-zinc-200 text-[11px] font-semibold"><ShieldCheck size={13} /> Nothing is ever sent for you</span>
          </header>

          <div className="@4xl:hidden">
            <select aria-label="Select prospect" value={activeId} onChange={(e) => setSelectedId(e.target.value)} className="w-full p-2.5 rounded-lg border border-zinc-200 bg-zinc-50 text-sm">
              {rows.map(({ lead: l, badge }) => <option key={l.id} value={l.id}>{l.business} — {badge.text}</option>)}
            </select>
          </div>

          {(writeError || !recordsReady || notice) && (
            <div className="space-y-2">
              {writeError && <p role="alert" className="text-xs text-red-700 bg-red-50 border border-red-200 rounded-lg px-3 py-2">Could not save: {writeError}</p>}
              {!recordsReady && <p className="text-xs text-amber-800 bg-amber-50 border border-amber-200 rounded-lg px-3 py-2">Your records are still loading, or could not be loaded. Saving is switched off so nothing is lost or overwritten. The coach still works.</p>}
              {notice && <p role="status" className="text-xs text-zinc-800 bg-zinc-100 border border-zinc-200 rounded-lg px-3 py-2">{notice}</p>}
            </div>
          )}

          {!lead || !cold ? (
            <div className="rounded-2xl border border-dashed border-zinc-200 p-8 text-center text-sm text-zinc-500">No prospects yet. Add a real prospect in Leads first. MOSES will not invent one.</div>
          ) : (
            <>
              <section className="rounded-2xl border border-zinc-200 p-4 space-y-3">
                <div className="flex flex-wrap items-baseline justify-between gap-2">
                  <div><h3 className="text-base font-bold">{lead.business}</h3><p className="text-xs text-zinc-500">{lead.contactPerson || 'Contact not recorded'}{lead.location ? ` · ${lead.location}` : ''}</p></div>
                  <div className="flex flex-wrap gap-1.5 text-[10px]">
                    <span className="px-2 py-0.5 rounded-full bg-zinc-100 font-semibold">CRM: {nice(lead.status)}</span>
                    <span className="px-2 py-0.5 rounded-full bg-zinc-100 font-semibold">{lead.priceRegion ? `${PRICEBOOK[lead.priceRegion].label} · ${PRICEBOOK[lead.priceRegion].display}` : 'Price region not set'}</span>
                    {!allowed && <span className="px-2 py-0.5 rounded-full bg-red-100 text-red-800 font-bold">{lead.contactRestriction === 'OPT_OUT' ? 'OPTED OUT' : 'DO NOT CONTACT'}</span>}
                  </div>
                </div>
                <ol className="flex flex-wrap items-center gap-1 pb-1">
                  {SKEEM_STAGES.map((s) => (
                    <li key={s.id} className="flex items-center gap-1 shrink-0">
                      <button type="button" title={s.intent} onClick={() => { setGuideStage(s.id); setGuideOpen(true); }}
                        className={`min-h-8 px-2.5 py-1 rounded-full text-[11px] font-bold border transition-colors ${recorded === s.id ? 'bg-black text-white border-black' : 'bg-white text-zinc-600 border-zinc-200 hover:border-zinc-400'}`}>
                        {s.number} · {s.name.split(' ')[0]}
                      </button>
                      {s.number < 7 && <span className="text-zinc-300 text-[10px]">›</span>}
                    </li>
                  ))}
                </ol>
                {!recorded && <p className="text-[10px] text-zinc-500">No stage recorded yet. Ask the coach where this prospect is, then record it.</p>}
                <button type="button" onClick={() => setGuideOpen((v) => !v)} className="text-[11px] font-semibold flex items-center gap-1 text-zinc-600"><Info size={12} /> Stage guide {guideOpen ? <ChevronUp size={12} /> : <ChevronDown size={12} />}</button>
                {guideOpen && (
                  <div className="rounded-xl bg-zinc-50 border border-zinc-200 p-3 space-y-2">
                    <p className="text-xs font-bold">{stage.number}. {stage.name}</p>
                    <div className="grid sm:grid-cols-3 gap-3 text-xs">
                      <div><span className="text-[9px] font-bold uppercase text-zinc-400">Objective</span><p className="mt-0.5">{stage.intent}</p></div>
                      <div><span className="text-[9px] font-bold uppercase text-zinc-400">Your move</span><p className="mt-0.5">{stage.yourMove}</p></div>
                      <div><span className="text-[9px] font-bold uppercase text-zinc-400">Move forward when</span><p className="mt-0.5">{stage.advanceWhen}</p></div>
                    </div>
                    <ul className="list-disc pl-4 text-[10px] text-zinc-600 space-y-0.5">{stage.guardrails.map((g) => <li key={g}>{g}</li>)}</ul>
                  </div>
                )}
              </section>

              {onCreateFollowUp && <button type="button" disabled={!allowed || !canPersist} onClick={() => onCreateFollowUp(lead)} className="min-h-10 rounded-lg border border-zinc-300 px-3 py-2 text-sm font-medium disabled:opacity-50">Create internal follow-up task</button>}
              <CoachPanel key={lead.id} lead={lead} cold={cold} records={records} allowed={allowed} canPersist={canPersist} userName={userName}
                onSaveDraft={saveDraft} onRecordReply={recordReply} onSetStage={setStage} onSetNextAction={setNextAction} onRecordOptOut={recordOptOut} />

              <section className="space-y-2">
                <h3 className="text-[11px] font-bold uppercase tracking-wider text-zinc-500">Conversation</h3>
                <Conversation records={records} canAct={allowed} onMarkSent={markSent} onCancel={discard} />
              </section>

              <section className="space-y-2">
                <h3 className="text-[11px] font-bold uppercase tracking-wider text-zinc-500">Deal details</h3>
                <DealPanel key={lead.id} lead={lead} isAdmin={isPlatformAdmin} canPersist={canPersist} activities={leadActivities} actor={actor} commit={commit} onRecordOptOut={recordOptOut} onClearOptOut={clearOptOut} />
                {delivery ? <DeliveryStatus key={delivery.id} project={delivery} onOpen={onOpenDeliveryProject} /> : onOpenDeliveryProject && lead.status === 'WON' && lead.paymentVerificationStatus === 'VERIFIED' && !lead.archivedAt && <DeliveryHandoffPanel key={'delivery-' + lead.id} leadId={lead.id} onOpen={onOpenDeliveryProject} onPrepared={onDeliveryPrepared} />}
              </section>
            </>
          )}
        </div>
      </div>
    </div>
  );
};

export default OutreachView;

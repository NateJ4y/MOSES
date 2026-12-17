import type { Lead, OutreachRecord } from '../types';

export const PRIORITY_LABELS = {
  FOLLOW_UP_DUE: 'Follow-up due',
  ENGAGED: 'Engaged',
  QUALIFIED: 'Qualified need',
  RESEARCH: 'Research first',
  DO_NOT_CONTACT: 'Do not contact',
  CLOSED: 'Closed',
  ARCHIVED: 'Archived'
} as const;

export type PriorityBucket = keyof typeof PRIORITY_LABELS;
export interface LeadPriority {
  bucket: PriorityBucket;
  label: string;
  reason: string;
  nextStep: string;
  due: 'due' | 'overdue' | 'scheduled' | 'unset' | 'unknown';
  dueDate?: string;
  lastReply?: string;
}

const order: Record<PriorityBucket, number> = {
  FOLLOW_UP_DUE: 0, ENGAGED: 1, QUALIFIED: 2, RESEARCH: 3, DO_NOT_CONTACT: 4, CLOSED: 5, ARCHIVED: 6
};

export function localCalendarDate(now = new Date()) {
  return [now.getFullYear(), now.getMonth() + 1, now.getDate()].map(part => String(part).padStart(2, '0')).join('-');
}

export function followUpDateState(value: string | undefined, today = localCalendarDate()): LeadPriority['due'] {
  const text = value?.trim() || '';
  if (!text || /^(not set|none|n\/a)$/i.test(text)) return 'unset';
  if (!/^\d{4}-\d{2}-\d{2}$/.test(text)) return 'unknown';
  const parsed = new Date(text + 'T00:00:00Z');
  if (!Number.isFinite(parsed.valueOf()) || parsed.toISOString().slice(0, 10) !== text) return 'unknown';
  return text === today ? 'due' : text < today ? 'overdue' : 'scheduled';
}

// A device calendar can be one date ahead or behind the server around midnight.
export function nearbyBrowserCalendarDate(value: unknown, now = Date.now()): string | undefined {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value) ||
      followUpDateState(value) === 'unknown') return undefined;
  return Math.abs(Date.parse(value + 'T12:00:00Z') - now) <= 36 * 3600_000 ? value : undefined;
}

export function earliestOpenCalendarDates(rows: readonly { leadId?: unknown; dueDate?: unknown; status?: unknown; hold?: unknown }[]) {
  const dates = new Map<string, string>();
  for (const row of rows) {
    if (row.status !== 'OPEN' || row.hold || typeof row.leadId !== 'string' || !row.leadId || typeof row.dueDate !== 'string') continue;
    const date = row.dueDate.trim();
    if (!['due', 'overdue', 'scheduled'].includes(followUpDateState(date))) continue;
    const current = dates.get(row.leadId);
    if (!current || date < current) dates.set(row.leadId, date);
  }
  return dates;
}

export function hasRecordedText(value?: string) {
  return !!value?.trim() && !/^(unknown|not set|none|n\/a|requires discovery|not recorded|not documented|research required)(?:\b|$)/i.test(value.trim());
}

export function hasDoNotContactInstruction(lead: { contactRestriction?: unknown; notes?: unknown; nextAction?: unknown }) {
  return ['OPT_OUT', 'OPTED_OUT', 'DO_NOT_CONTACT'].some(restriction => restriction === lead.contactRestriction) ||
    (typeof lead.notes === 'string' && /(?:^|[\n.;]\s*)do not contact\b/i.test(lead.notes.trim())) ||
    (typeof lead.nextAction === 'string' && /^do not contact\b/i.test(lead.nextAction.trim()));
}

type PriorityLead = Pick<Lead, 'id' | 'status' | 'archivedAt' | 'contactRestriction' | 'nextAction' | 'followUpDate' | 'problemVerified' | 'problem' | 'proposalStatus' | 'notes'>;
type HistoryItem = Pick<OutreachRecord, 'leadId' | 'direction' | 'status' | 'createdAt' | 'content'>;

export function buildLeadPriorities(leads: readonly PriorityLead[], history: readonly HistoryItem[], today = localCalendarDate(), calendarDates?: ReadonlyMap<string, string>): ReadonlyMap<string, LeadPriority> {
  const replies = new Map<string, string>();
  const cutoff = new Date(Date.parse(today + 'T00:00:00Z') - 30 * 86_400_000).toISOString().slice(0, 10);
  for (const entry of history) {
    if (entry.direction !== 'INBOUND' || entry.status !== 'RECEIVED' || typeof entry.content !== 'string' || !entry.content.trim()) continue;
    const time = Date.parse(entry.createdAt);
    if (!Number.isFinite(time)) continue;
    const iso = new Date(time).toISOString();
    if (iso.slice(0, 10) > today) continue;
    if (!replies.has(entry.leadId) || iso > replies.get(entry.leadId)!) replies.set(entry.leadId, iso);
  }
  return new Map(leads.map(lead => {
    const lastReply = replies.get(lead.id);
    const leadDate = lead.followUpDate?.trim();
    const leadDue = followUpDateState(leadDate, today);
    const calendarDate = calendarDates?.get(lead.id);
    const useCalendar = !!calendarDate && (!leadDate || leadDue === 'unset' || leadDue === 'unknown' || calendarDate <= leadDate);
    const date = useCalendar ? calendarDate : leadDate;
    const due = followUpDateState(date, today);
    const dueDate = due === 'due' || due === 'overdue' || due === 'scheduled' ? date : undefined;
    const make = (bucket: PriorityBucket, reason: string, nextStep: string): LeadPriority => ({
      bucket, label: PRIORITY_LABELS[bucket], reason, nextStep, due, dueDate, lastReply
    });
    let result: LeadPriority;
    if (lead.archivedAt) result = make('ARCHIVED', 'This record is archived.', 'Restore the record to put it back in the active pipeline.');
    else if (hasDoNotContactInstruction(lead)) result = make('DO_NOT_CONTACT', 'An opt-out or do-not-contact instruction is recorded.', 'Do not send messages or schedule outreach.');
    else if (lead.status === 'WON' || lead.status === 'LOST' || lead.proposalStatus === 'DECLINED') result = make('CLOSED', 'The deal is closed or the proposal was declined.', 'Review the outcome, not the outreach queue.');
    else if (due === 'due' || due === 'overdue') result = make('FOLLOW_UP_DUE', `${useCalendar ? 'An open calendar follow-up' : 'The follow-up date saved on this lead'} is ${due === 'due' ? 'due today' : 'overdue'} (${dueDate}).`, 'Review the conversation and confirm contact permissions before following up.');
    else if (lead.proposalStatus === 'ACCEPTED_VERBALLY') result = make('ENGAGED', 'The proposal was accepted verbally; this does not verify payment.', 'Confirm the agreed next step and check payment status.');
    else if (lastReply && lastReply.slice(0, 10) >= cutoff) result = make('ENGAGED', 'An inbound reply was recorded in the last 30 days.', 'Read the reply and agree on the next step.');
    else if (lead.problemVerified && hasRecordedText(lead.problem)) result = make('QUALIFIED', 'A specific business need is marked as verified.', 'Check fit and timing. Verify who owns the decision.');
    else result = make('RESEARCH', 'No verified need, recent reply, or due date in the records checked.', 'Verify a specific business need and the right contact route.');
    return [lead.id, result];
  }));
}

export function isActionable(priority?: LeadPriority) {
  return !!priority && ['FOLLOW_UP_DUE', 'ENGAGED', 'QUALIFIED'].includes(priority.bucket);
}

export function compareLeadPriority(a?: LeadPriority, b?: LeadPriority) {
  if (!a || !b) return a ? -1 : b ? 1 : 0;
  const difference = order[a.bucket] - order[b.bucket];
  if (difference) return difference;
  if (a.bucket === 'FOLLOW_UP_DUE') return (a.dueDate || '').localeCompare(b.dueDate || '');
  return (b.lastReply || '').localeCompare(a.lastReply || '');
}

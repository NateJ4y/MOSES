import { parseFollowUpFields } from '../follow-up';

export type ScheduleInternalFollowUp = {
  kind: 'schedule-internal-follow-up';
  business: string;
  dueDate: string;
  title: string;
};

export type SetProjectNextAction = { kind: 'set-project-next-action'; project: string; nextAction: string };

export type SetLeadNextAction = { kind: 'set-lead-next-action'; business: string; nextAction: string };

const months = 'january february march april may june july august september october november december'.split(' ');

function explicitSpokenDate(value: string) {
  const raw = value.trim().toLowerCase().replace(/,/g, '').replace(/(\d)(?:st|nd|rd|th)\b/g, '$1');
  if (/^\d{4}-\d{2}-\d{2}$/.test(raw)) return raw;
  const first = raw.match(/^([a-z]+)\s+(\d{1,2})\s+(\d{4})$/);
  const last = raw.match(/^(\d{1,2})\s+([a-z]+)\s+(\d{4})$/);
  const month = months.indexOf(first?.[1] || last?.[2] || '');
  if (month < 0) return raw;
  return `${first?.[3] || last?.[3]}-${String(month + 1).padStart(2, '0')}-${(first?.[2] || last?.[1] || '').padStart(2, '0')}`;
}

const unquote = (value: string) => value.trim().replace(/^["“]|["”]$/g, '').trim();

export function readWorkspaceAction(message: string): ScheduleInternalFollowUp | SetProjectNextAction | SetLeadNextAction | null {
  // One explicit internal action. Don't partly execute multiple instructions.
  const lead = message.trim().match(/^(?:please\s+)?(?:set|update)\s+(?:the\s+)?next\s+action\s+for\s+(?:the\s+)?lead\s+["“]([^"“”]+)["”]\s+to\s+["“]([^"“”]+)["”][.!]?$/i);
  if (lead) return { kind:'set-lead-next-action',business:lead[1].trim(),nextAction:lead[2].trim() };
  const project = message.trim().match(/^(?:please\s+)?(?:set|update)\s+(?:the\s+)?next\s+action\s+for\s+(?:the\s+)?project\s+["“]([^"“”]+)["”]\s+to\s+["“]([^"“”]+)["”][.!]?$/i);
  if (project) return { kind:'set-project-next-action',project:project[1].trim(),nextAction:project[2].trim() };
  const m = message.trim().match(/^(?:please\s+)?(?:create|add|schedule)\s+(?:(?:an?|the)\s+)?internal\s+follow[- ]?up(?:\s+task)?\s+for\s+("(?:[^"“”]+)"|“(?:[^"“”]+)”|[^"“”]+?)\s+on\s+(.+?)\s+(?:titled|called)\s+(.+?)[.!]?$/i);
  if (!m || /\b(?:and|then)\s+(?:also\s+)?(?:send|text|email|message|update|move|change|create|add|delete|archive|book|charge|call|schedule|mark)\b/i.test(m[3])) return null;
  const business = unquote(m[1]);
  const title = unquote(m[3]);
  if (/["“”]/.test(business + title)) return null;
  return { kind:'schedule-internal-follow-up',business,dueDate:explicitSpokenDate(m[2]),title };
}

export function workspaceActionFields(action: ScheduleInternalFollowUp) {
  if (!action.business || action.business.length > 250) return null;
  return parseFollowUpFields({ title:action.title, dueDate:action.dueDate });
}

export const workspaceActionName = (value: string) => value.normalize('NFKC').trim().replace(/\s+/g, ' ').toLowerCase();

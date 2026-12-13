import { readWorkspaceAction } from './command-actions';
import { readLeadCreateRequest, readLeadDetailEdit } from './command-create-lead';

export function readCommandIntent(message:string) {
  const open=message.trim().match(/^(?:please\s+)?open\s+(?:the\s+)?(dossier|outreach)\s+for\s+(?:the\s+)?lead\s+(?:["“]([^"“”]+)["”]|([^"“”]+?))[.!?]?$/i);
  const business=(open?.[2]??open?.[3]??'').trim();
  if (open && business && business.length<=250 && (open[2] ||
      !/\b(?:and|then)\s+(?:also\s+)?(?:send|draft|archive|edit|update|create|move|open|call|text|delete|schedule)\b/i.test(business))) return {
    kind:'open-lead-view',screen:open[1].toLowerCase()==='dossier' ? 'LEADS' : 'OUTREACH',business,
  } as const;
  const visibility = message.trim().match(/^(?:please\s+)?(archive|restore)\s+(?:the\s+)?lead\s+(?:["“]([^"“”]+)["”]|([^"“”]+?))[.!?]?$/i);
  const target = (visibility?.[2] ?? visibility?.[3] ?? '').trim();
  if (visibility && target && target.length <= 250 && (visibility[2] ||
      !/\b(?:and|then)\s+(?:also\s+)?(?:send|text|email|message|draft|update|move|change|create|add|delete|archive|restore|book|charge|call|schedule|mark|open|remove|pay|cancel|assign)\b/i.test(target))) {
    return { kind:'set-lead-archive', business:target, archived:visibility[1].toLowerCase()==='archive' } as const;
  }
  const qualification = message.trim().match(/^(?:please\s+)?qualify\s+(?:the\s+)?lead\s+(?:["“]([^"“”]+)["”]|([^"“”]+?))[.!?]?$/i);
  const candidate = (qualification?.[1] ?? qualification?.[2] ?? '').trim();
  if (qualification && candidate && candidate.length <= 250 && (qualification[1] ||
      !/[\n;!?]|\b(?:and|then)\s+(?:also\s+)?(?:send|text|email|draft|call|update|move|change|create|add|delete|archive|restore|book|charge|schedule|mark|open|remove|pay|cancel|assign|qualify)\b/i.test(candidate))) {
    return { kind:'qualify-lead', business:candidate } as const;
  }
  const priority = message.trim().match(/^(?:please\s+)?explain\s+(?:the\s+)?priority\s+for\s+(?:the\s+)?lead\s+(?:["“]([^"“”]+)["”]|([^"“”]+?))[.!?]?$/i);
  const priorityLead = (priority?.[1] ?? priority?.[2] ?? '').trim();
  if (priority && priorityLead && priorityLead.length <= 250 && (priority[1] ||
      !/[\n;!?]|\b(?:and|then)\s+(?:also\s+)?(?:send|text|email|draft|call|update|move|change|create|add|delete|archive|restore|book|charge|schedule|mark|open|remove|pay|cancel|assign|qualify)\b/i.test(priorityLead))) {
    return { kind:'explain-lead-priority', business:priorityLead } as const;
  }
  const existing=readWorkspaceAction(message);
  if (existing) return existing;
  const create=readLeadCreateRequest(message);
  if (create) return {kind:'create-lead',...create} as const;
  return readLeadDetailEdit(message);
}

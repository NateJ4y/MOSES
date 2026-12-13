import { readWorkspaceAction } from './command-actions';
import { readLeadCreateRequest, readLeadDetailEdit } from './command-create-lead';

export function readCommandIntent(message:string) {
  const open=message.trim().match(/^(?:please\s+)?open\s+(?:the\s+)?(dossier|outreach)\s+for\s+(?:the\s+)?lead\s+(?:["“]([^"“”]+)["”]|([^"“”]+?))[.!?]?$/i);
  const business=(open?.[2]??open?.[3]??'').trim();
  if (open && business && business.length<=250 && (open[2] ||
      !/\b(?:and|then)\s+(?:also\s+)?(?:send|draft|archive|edit|update|create|move|open|call|text|delete|schedule)\b/i.test(business))) return {
    kind:'open-lead-view',screen:open[1].toLowerCase()==='dossier' ? 'LEADS' : 'OUTREACH',business,
  } as const;
  const existing=readWorkspaceAction(message);
  if (existing) return existing;
  const create=readLeadCreateRequest(message);
  if (create) return {kind:'create-lead',...create} as const;
  return readLeadDetailEdit(message);
}

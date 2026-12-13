import type { Lead } from '../../types';
import { workspaceActionName } from './command-actions';

export type LeadCreateRequest = { business:string; website?:string };

export function readLeadCreateRequest(message:string): LeadCreateRequest | null {
  const match=message.trim().match(/^(?:please\s+)?(?:create|add)\s+(?:a\s+)?(?:lead|prospect)\s+(?:named\s+)?["“]([^"“”]+)["”](?:\s+with\s+website\s+["“]([^"“”]+)["”])?[.!]?$/i);
  if (!match) return null;
  const business=match[1].trim();
  if (!business || business.length>250 || /[\r\n\u0000-\u001f]/.test(business)) return null;
  if (!match[2]) return {business};
  try {
    const url=new URL(match[2].trim());
    if (!['http:','https:'].includes(url.protocol) || !url.hostname.includes('.') || url.username || url.password || url.href.length>1000) return null;
    return {business,website:url.href};
  } catch { return null; }
}

export function planLeadCreate(request:LeadCreateRequest, existing:Pick<Lead,'id'|'business'|'archivedAt'>[], id:string) {
  const normalized=workspaceActionName(request.business);
  const matches=existing.filter(row=>typeof row.business==='string' && workspaceActionName(row.business)===normalized);
  if (matches.length) return {kind:'name-already-used',active:matches.filter(row=>!row.archivedAt).length,archived:matches.filter(row=>row.archivedAt).length} as const;
  const created:Lead={
    id,business:request.business,website:request.website??'',social:'',industry:'',location:'',
    problem:'',potentialService:'',leadScore:0,scoreTier:'UNSCORED',status:'NEW',
    estimatedValue:0,nextAction:'',lastContact:'',followUpDate:'',
    scoreExplanation:'Not scored. Add verified evidence first.',signals:[],
  };
  return {kind:'create',lead:created} as const;
}

const detailFields = { name:'business','business name':'business',website:'website',
  industry:'industry',location:'location','contact name':'contactPerson',email:'email',phone:'phone' } as const;
export type LeadDetailField = typeof detailFields[keyof typeof detailFields];
export type EditLeadDetail = { kind:'edit-lead-detail'; business:string; field:LeadDetailField; value:string };

export function readLeadDetailEdit(message:string): EditLeadDetail | null {
  const edit=message.trim().match(/^(?:please\s+)?(?:set|update|change)\s+(?:the\s+)?(name|business name|website|industry|location|contact name|email|phone)\s+(?:for|of)\s+(?:the\s+)?lead\s+["“]([^"“”]+)["”]\s+to\s+["“]([^"“”]+)["”][.!]?$/i);
  const rename=message.trim().match(/^(?:please\s+)?rename\s+(?:the\s+)?lead\s+["“]([^"“”]+)["”]\s+to\s+["“]([^"“”]+)["”][.!]?$/i);
  if (!edit && !rename) return null;
  const field=edit ? detailFields[edit[1].toLowerCase() as keyof typeof detailFields] : 'business';
  const business=(edit?.[2]??rename![1]).trim();
  let value=(edit?.[3]??rename![2]).trim();
  if (!business || business.length>250 || !value || value.length>(field==='website'?1000:250) ||
      /[\r\n\u0000-\u001f]/.test(business+value)) return null;
  if (field==='website') {
    try {
      const url=new URL(value);
      if (!['http:','https:'].includes(url.protocol) || !url.hostname.includes('.') || url.username || url.password || url.href.length>1000) return null;
      value=url.href;
    } catch { return null; }
  }
  if (field==='email' && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value)) return null;
  if (field==='phone' && (!/^[+0-9 .()-]+$/.test(value) || (value.match(/\d/g)?.length??0)<5)) return null;
  return {kind:'edit-lead-detail',business,field,value};
}

import { readWorkspaceAction } from './command-actions';
import { readLeadCreateRequest, readLeadDetailEdit } from './command-create-lead';

export function readCommandIntent(message:string) {
  const existing=readWorkspaceAction(message);
  if (existing) return existing;
  const create=readLeadCreateRequest(message);
  if (create) return {kind:'create-lead',...create} as const;
  return readLeadDetailEdit(message);
}

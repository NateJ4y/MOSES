import { isId } from './queue-state';
export interface Member { workspaceId: string; workspaceName: string; userId: string; email: string | null; role: string; status: string }
export interface Workspace { id: string; name: string }
export interface Creator { userId: string; email: string | null }
const obj = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v);
const nonempty = (v: unknown): v is string => typeof v === 'string' && !!v.trim();
const email = (v: unknown) => v === null || nonempty(v);
const unique = (keys: string[]) => keys.length === new Set(keys).size;
export function validMembers(value: unknown): value is { adminId: string; members: Member[]; workspaces: Workspace[] } {
  return obj(value) && isId(value.adminId) && Array.isArray(value.members) && Array.isArray(value.workspaces) &&
    value.members.every(m => obj(m) && isId(m.workspaceId) && isId(m.userId) && nonempty(m.workspaceName) && email(m.email) &&
      typeof m.role === 'string' && ['owner','admin','member','viewer'].includes(m.role) &&
      typeof m.status === 'string' && ['active','pending','suspended','rejected'].includes(m.status)) &&
    value.workspaces.every(w => obj(w) && isId(w.id) && nonempty(w.name)) &&
    unique(value.members.map(m => m.workspaceId + ':' + m.userId)) && unique(value.workspaces.map(w => w.id));
}
export function validCreators(value: unknown): value is { adminId: string; creators: Creator[] } {
  return obj(value) && isId(value.adminId) && Array.isArray(value.creators) &&
    value.creators.every(c => obj(c) && isId(c.userId) && email(c.email)) && unique(value.creators.map(c => c.userId));
}
export function parseMembershipLists(m: unknown, c: unknown) {
  return validMembers(m) && validCreators(c) && m.adminId === c.adminId
    ? { adminId: m.adminId, members: m.members, workspaces: m.workspaces, creators: c.creators } : null;
}

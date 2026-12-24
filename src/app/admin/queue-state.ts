export interface WorkspaceRequest { userId: string; email: string | null; name: string }
export interface QueueSnapshot { adminId: string; requests: WorkspaceRequest[]; hasMore: boolean }
const object = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v);
export const isId = (v: unknown): v is string => typeof v === 'string' && /^[a-f\d]{8}-(?:[a-f\d]{4}-){3}[a-f\d]{12}$/i.test(v);
export const isName = (v: unknown): v is string => typeof v === 'string' && !!v.trim() && v.length <= 120;
export function parseQueue(value: unknown): QueueSnapshot | null {
  if (!object(value) || !isId(value.adminId) || !Array.isArray(value.requests) ||
      typeof value.hasMore !== 'boolean' || value.requests.length > 100 ||
      (value.hasMore && value.requests.length !== 100)) return null;
  if (!value.requests.every(r => object(r) && isId(r.userId) && isName(r.name) &&
      (r.email === null || (typeof r.email === 'string' && !!r.email.trim())))) return null;
  if (new Set(value.requests.map(r => r.userId)).size !== value.requests.length) return null;
  return { adminId: value.adminId, requests: value.requests.map(r => ({ userId: r.userId, name: r.name, email: r.email })), hasMore: value.hasMore };
}
export function decisionConfirmed(value: unknown, adminId: string, userId: string, decision: 'approve' | 'reject') {
  return object(value) && value.adminId === adminId && value.userId === userId &&
    (decision === 'approve' ? value.status === 'approved' && isId(value.workspaceId) :
      value.status === 'rejected');
}

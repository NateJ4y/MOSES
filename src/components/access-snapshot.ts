import type { AccessWorkspace } from './WorkspaceSwitcher';

export type AccessSnapshot = {
  authenticated: true;
  user: { id: string; email?: string };
  workspaces: AccessWorkspace[];
  workspaceId: string | null;
  code?: string;
  message?: string;
  isPlatformAdmin: boolean;
  canCreateWorkspaces: boolean;
};

const object = (v: unknown): v is Record<string, unknown> =>
  !!v && typeof v === 'object' && !Array.isArray(v);
const nonempty = (v: unknown): v is string => typeof v === 'string' && !!v.trim();
const statuses = ['active', 'pending', 'rejected', 'suspended'];
const roles = ['OWNER', 'ADMIN', 'MEMBER', 'VIEWER'];
const isWorkspace = (v: unknown): v is AccessWorkspace =>
  object(v) && nonempty(v.id) && nonempty(v.name) &&
  typeof v.role === 'string' && roles.includes(v.role) &&
  typeof v.status === 'string' && statuses.includes(v.status);

// Reject incomplete or inconsistent snapshots instead of opening an unverified dashboard.
export function parseAccessSnapshot(value: unknown): AccessSnapshot | null {
  if (!object(value) || value.authenticated !== true || value.error !== undefined ||
      !object(value.user) || !nonempty(value.user.id) ||
      (value.user.email !== undefined && typeof value.user.email !== 'string') ||
      !Array.isArray(value.workspaces) || !value.workspaces.every(isWorkspace) ||
      typeof value.isPlatformAdmin !== 'boolean' || typeof value.canCreateWorkspaces !== 'boolean' ||
      (value.message !== undefined && typeof value.message !== 'string')) return null;
  const workspaces: AccessWorkspace[] = value.workspaces;
  if (new Set(workspaces.map(w => w.id)).size !== workspaces.length) return null;
  const active = workspaces.filter(w => w.status === 'active');
  if (nonempty(value.workspaceId)) {
    if (value.code !== undefined || !active.some(w => w.id === value.workspaceId)) return null;
  } else if (value.workspaceId !== null ||
      (value.code === 'WORKSPACE_SELECTION_REQUIRED' ? active.length < 2 :
       !['ACCESS_PENDING', 'NO_ACTIVE_WORKSPACE'].includes(String(value.code)) || active.length !== 0)) {
    return null;
  }
  return value as AccessSnapshot;
}

export type AccessResult = { status: 'ready'; value: AccessSnapshot } | { status: 'signed-out' } | { status: 'error' };
export async function readAccess(signal: AbortSignal): Promise<AccessResult> {
  const response = await fetch('/api/auth/me', { cache: 'no-store', signal });
  if (response.status === 401) return { status: 'signed-out' };
  if (!response.ok) return { status: 'error' };
  const value = parseAccessSnapshot(await response.json());
  return value ? { status: 'ready', value } : { status: 'error' };
}

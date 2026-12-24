import { NextResponse } from 'next/server';
import {
  dbConfigured,
  getAuthenticatedUser,
  isApprovedWorkspaceCreator,
  isPlatformAdmin,
  listUserWorkspaces,
  resolveWorkspaceForUser,
  WorkspaceAuthorizationError
} from '@/lib/db/server';

export const dynamic = 'force-dynamic';
const headers = { 'Cache-Control': 'private, no-store' };

// Read-only: reports who the user is and what access they have. It never
// creates workspaces or memberships.
export async function GET() {
  const user = await getAuthenticatedUser();
  if (!user) return NextResponse.json({ authenticated: false }, { status: 401, headers });
  const identity = { id: user.id, email: user.email };
  if (!dbConfigured) {
    return NextResponse.json({ authenticated: true, user: identity, error: 'Database is not connected.' }, { status: 503, headers });
  }

  try {
    const [workspaces, platformAdmin, canCreate] = await Promise.all([
      listUserWorkspaces(user.id),
      isPlatformAdmin(user.id),
      isApprovedWorkspaceCreator(user.id)
    ]);
    const base = {
      authenticated: true,
      user: identity,
      workspaces,
      isPlatformAdmin: platformAdmin,
      canCreateWorkspaces: platformAdmin || canCreate
    };
    try {
      const workspaceId = await resolveWorkspaceForUser(user.id);
      return NextResponse.json({ ...base, workspaceId }, { headers });
    } catch (error) {
      if (error instanceof WorkspaceAuthorizationError) {
        return NextResponse.json({ ...base, workspaceId: null, code: error.code, message: error.message }, { headers });
      }
      throw error;
    }
  } catch (error) {
    return NextResponse.json({
      authenticated: true,
      user: identity,
      error: 'Workspace lookup failed. Please retry.'
    }, { status: 500, headers });
  }
}

import { dbConfigured, resolveWorkspaceForUser, dbRequest, getAuthenticatedUser } from '@/lib/db/server';
import { redirect } from 'next/navigation';

export const dynamic = 'force-dynamic';

export default async function HealthPage() {
  const user = await getAuthenticatedUser();
  if (!user) redirect('/login?next=/health');

  let status: 'Workspace database not configured' | 'Workspace storage available' | 'Workspace storage unavailable' = 'Workspace database not configured';
  if (dbConfigured) {
    try {
      const workspaceId = await resolveWorkspaceForUser(user.id);
      const query = new URLSearchParams({ select: 'record_key', workspace_id: 'eq.' + workspaceId, limit: '1' });
      const rows = await dbRequest('moses_records?' + query, { method: 'GET', signal: AbortSignal.timeout(5000) });
      status = Array.isArray(rows) ? 'Workspace storage available' : 'Workspace storage unavailable';
    } catch {
      status = 'Workspace storage unavailable';
    }
  }

  return (
    <main className="mx-auto max-w-2xl space-y-3 p-8">
      <h1 className="text-xl font-semibold">MOSES workspace health</h1>
      <p>{status}</p>
      <p className="text-sm">This checks workspace storage only.</p>
    </main>
  );
}

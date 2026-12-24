import { NextResponse } from 'next/server';
import { isId, isName, parseQueue, decisionConfirmed } from '../../../admin/queue-state';
import { dbRequest, getAuthUserEmail, isSameOriginRequest, requirePlatformAdmin } from '@/lib/db/server';

export const dynamic = 'force-dynamic';
const headers = { 'Cache-Control': 'private, no-store' };

export async function GET() {
  try {
    const auth = await requirePlatformAdmin();
    if (!auth.user) return NextResponse.json({ error: auth.error }, { status: auth.status, headers });
    const requests = await dbRequest('workspace_requests?select=user_id,requested_name,requested_at&status=eq.pending&order=requested_at.asc,user_id.asc&limit=101');
    if (!Array.isArray(requests) || requests.length > 101 || !requests.every(r => r && isId(r.user_id) && isName(r.requested_name))) {
      throw new Error('Invalid workspace requests.');
    }
    const snapshot = parseQueue({
      adminId: auth.user.id,
      requests: await Promise.all(requests.slice(0, 100).map(async (r: { user_id: string; requested_name: string }) => ({
        userId: r.user_id, name: r.requested_name, email: await getAuthUserEmail(r.user_id),
      }))),
      hasMore: requests.length > 100,
    });
    if (!snapshot) throw new Error('Invalid workspace request snapshot.');
    return NextResponse.json(snapshot, { headers });
  } catch {
    return NextResponse.json({ error: 'Could not load workspace requests.' }, { status: 503, headers });
  }
}

export async function POST(request: Request) {
  if (!isSameOriginRequest(request)) return NextResponse.json({ error: 'Cross-origin request rejected.' }, { status: 403, headers });
  let body: { userId?: unknown; decision?: unknown; expectedAdminId?: unknown } | null;
  try { body = await request.json(); } catch { return NextResponse.json({ error: 'Invalid request.' }, { status: 400, headers }); }
  const { userId, decision, expectedAdminId } = body ?? {};
  if (typeof userId !== 'string' || !/^[a-f\d]{8}-(?:[a-f\d]{4}-){3}[a-f\d]{12}$/i.test(userId) ||
    (decision !== 'approve' && decision !== 'reject')) {
    return NextResponse.json({ error: 'Invalid request decision.' }, { status: 400, headers });
  }
  try {
    const auth = await requirePlatformAdmin();
    if (!auth.user) return NextResponse.json({ error: auth.error }, { status: auth.status, headers });
    if (expectedAdminId !== auth.user.id) return NextResponse.json({ error: 'Admin account changed or queue is stale. Refresh requests before deciding.' }, { status: 409, headers });
    const result = await dbRequest('rpc/decide_personal_workspace', {
      method: 'POST',
      body: JSON.stringify({ p_actor: auth.user.id, p_user: userId, p_decision: decision }),
    });
    if (result?.error === 'not_found') return NextResponse.json({ error: 'Workspace request not found.' }, { status: 404, headers });
    if (result?.error === 'not_pending') return NextResponse.json({ error: 'This request has already been decided.' }, { status: 409, headers });
    const receipt = { ...result, adminId: auth.user.id, userId };
    if (!decisionConfirmed(receipt, auth.user.id, userId, decision)) throw new Error('Invalid response from workspace request service.');
    return NextResponse.json(receipt, { headers });
  } catch {
    return NextResponse.json({ error: 'Could not decide this workspace request.' }, { status: 503, headers });
  }
}

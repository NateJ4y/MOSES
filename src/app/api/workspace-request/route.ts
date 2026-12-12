import { NextResponse } from 'next/server';
import { dbConfigured, dbRequest, getAuthenticatedUser, isSameOriginRequest } from '@/lib/db/server';

export const dynamic = 'force-dynamic';

function normalize(value: unknown) {
  return typeof value === 'string' ? value.trim().replace(/\s+/g, ' ') : '';
}

async function getRequest(userId: string) {
  const rows = await dbRequest('workspace_requests?select=requested_name,status&user_id=eq.' + encodeURIComponent(userId) + '&limit=1');
  return rows?.[0] ?? null;
}

export async function GET() {
  const user = await getAuthenticatedUser();
  if (!user) return NextResponse.json({ error: 'Authentication required.' }, { status: 401 });
  if (!dbConfigured) return NextResponse.json({ error: 'Workspace requests are unavailable.' }, { status: 503 });
  try {
    return NextResponse.json({ request: await getRequest(user.id), signupName: normalize(user.user_metadata?.moses_name) });
  } catch {
    return NextResponse.json({ error: 'Could not load your workspace request.' }, { status: 503 });
  }
}

export async function POST(request: Request) {
  if (!isSameOriginRequest(request)) return NextResponse.json({ error: 'Cross-origin request rejected.' }, { status: 403 });
  const user = await getAuthenticatedUser();
  if (!user) return NextResponse.json({ error: 'Authentication required.' }, { status: 401 });
  if (!user.email_confirmed_at) return NextResponse.json({ error: 'Verify your email first.' }, { status: 403 });
  if (!dbConfigured) return NextResponse.json({ error: 'Workspace requests are unavailable.' }, { status: 503 });
  let body: { name?: unknown } | null;
  try { body = await request.json(); } catch { return NextResponse.json({ error: 'Invalid request.' }, { status: 400 }); }
  const name = normalize(user.user_metadata?.moses_name) || normalize(body?.name);
  if (!name || name.length > 120) return NextResponse.json({ error: 'Choose a name of 1 to 120 characters.' }, { status: 400 });
  try {
    await dbRequest('workspace_requests?on_conflict=user_id', {
      method: 'POST',
      headers: { Prefer: 'resolution=ignore-duplicates,return=minimal' },
      body: JSON.stringify({ user_id: user.id, requested_name: name }),
    });
    return NextResponse.json({ request: await getRequest(user.id) });
  } catch {
    return NextResponse.json({ error: 'Could not submit your workspace request.' }, { status: 503 });
  }
}

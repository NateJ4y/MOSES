import { NextResponse } from 'next/server';
import { dbConfigured, dbRequest, getAuthenticatedUser, isSameOriginRequest } from '@/lib/db/server';
import {isRequestState,normalizeRequestName as normalize} from '../../workspace-request/request-state';

export const dynamic = 'force-dynamic';
const response=(body:unknown,status=200)=>NextResponse.json(body,{status,headers:{'Cache-Control':'private, no-store'}});

async function getRequest(userId: string) {
  const rows = await dbRequest('workspace_requests?select=requested_name,status&user_id=eq.' + encodeURIComponent(userId) + '&limit=1');
  if(!Array.isArray(rows)||rows.length>1||(rows.length===1&&!isRequestState(rows[0])))throw new Error('Unverified request state');
  return rows[0] ?? null;
}

export async function GET() {
  const user = await getAuthenticatedUser();
  if (!user) return response({ error: 'Authentication required.' },401);
  if (!dbConfigured) return response({ error: 'Workspace requests are unavailable.' },503);
  try {
    return response({ userId:user.id,request: await getRequest(user.id), signupName: normalize(user.user_metadata?.moses_name),emailVerified:!!user.email_confirmed_at });
  } catch {
    return response({ error: 'Could not load your workspace request.' },503);
  }
}

export async function POST(request: Request) {
  if (!isSameOriginRequest(request)) return response({ error: 'Cross-origin request rejected.' },403);
  const user = await getAuthenticatedUser();
  if (!user) return response({ error: 'Authentication required.' },401);
  if (!user.email_confirmed_at) return response({ error: 'Verify your email first.' },403);
  if (!dbConfigured) return response({ error: 'Workspace requests are unavailable.' },503);
  let body: { name?: unknown;expectedUserId?:unknown } | null;
  try { body = await request.json(); } catch { return response({ error: 'Invalid request.' },400); }
  // This is only a stale-tab guard; account ownership always comes from
  // the verified server-side session, never from the submitted identifier.
  if(body?.expectedUserId!==user.id)return response({code:'WORKSPACE_REQUEST_ACCOUNT_CHANGED',error:'Your account changed. Reload your workspace request before submitting.'},409);
  const name = normalize(user.user_metadata?.moses_name) || normalize(body?.name);
  if (!name || name.length > 120) return response({ error: 'Choose a name of 1 to 120 characters.' },400);
  try {
    await dbRequest('workspace_requests?on_conflict=user_id', {
      method: 'POST',
      headers: { Prefer: 'resolution=ignore-duplicates,return=minimal' },
      body: JSON.stringify({ user_id: user.id, requested_name: name }),
    });
    const saved=await getRequest(user.id);
    if(!saved)throw new Error('No stored receipt');
    return response({userId:user.id,request:saved});
  } catch {
    return response({ error: 'Could not confirm your workspace request. Check its current status before retrying.' },503);
  }
}

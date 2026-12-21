import { NextResponse } from 'next/server';
import { dbConfigured, dbRequest, getAuthenticatedUser, isSameOriginRequest } from '@/lib/db/server';

export const dynamic = 'force-dynamic';
const uuid = /^[a-f\d]{8}-(?:[a-f\d]{4}-){3}[a-f\d]{12}$/i;
const date = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,6})?(?:Z|[+-]\d{2}:\d{2})$/;
const reply = (data: unknown, status = 200) => NextResponse.json(data,{status,headers:{'Cache-Control':'private, no-store'}});

export async function GET() {
  if (process.env.MOSES_OWNER_WORKSPACE_RENAME !== 'enabled') return reply({error:'Workspace rename is not enabled.'},404);
  try {
    const user = await getAuthenticatedUser();
    if (!user) return reply({error:'Authentication required.'},401);
    if (!dbConfigured) return reply({error:'Workspace settings are currently unavailable.'},503);
    const data = await dbRequest('rpc/read_own_moses_workspace_name', {
      method:'POST', body:JSON.stringify({p_actor:user.id}), signal:AbortSignal.timeout(10000)
    });
    if (data === null) return reply({workspace:null});
    if (typeof data?.id==='string' && uuid.test(data.id) && typeof data.name==='string' &&
      data.name.trim() && typeof data.version==='string' && date.test(data.version) &&
      Number.isFinite(Date.parse(data.version))) {
      return reply({workspace:{id:data.id,name:data.name,version:data.version}});
    }
  } catch { /* Do not share any database errors. */ }
  return reply({error:'Could not check the name of your private workspace.'},503);
}

export async function PATCH(request: Request) {
  if (process.env.MOSES_OWNER_WORKSPACE_RENAME !== 'enabled') return reply({error:'Workspace rename is not enabled.'},404);
  if (!isSameOriginRequest(request)) return reply({error:'Cross-origin request rejected.'},403);
  try {
    const user = await getAuthenticatedUser();
    if (!user) return reply({error:'Authentication required.'},401);
    if (!dbConfigured) return reply({error:'Workspace settings are currently unavailable.'},503);
    const body = await request.json().catch(()=>null);
    const id = body?.id;
    const version = body?.version;
    const name = typeof body?.name==='string' ? body.name.trim() : '';
    if (typeof id!=='string' || !uuid.test(id) || typeof version!=='string' || !date.test(version) ||
      !Number.isFinite(Date.parse(version)) || !name || name.length>120 || /[\u0000-\u001f\u007f]/.test(name)) {
      return reply({error:'Enter a valid workspace name and use the latest saved version.'},400);
    }
    const data=await dbRequest('rpc/rename_own_moses_workspace',{
      method:'POST', body:JSON.stringify({p_actor:user.id,p_workspace:id,p_version:version,p_name:name}),
      signal:AbortSignal.timeout(10000)
    });
    if (data?.state==='unavailable') return reply({error:'This private workspace is not available to rename.'},404);
    if (data?.state==='invalid') return reply({error:'Enter a valid workspace name.'},400);
    const saved=data?.workspace;
    if (saved?.id!==id.toLowerCase() || typeof saved.name!=='string' || typeof saved.version!=='string' || !date.test(saved.version)) {
      return reply({error:'Could not confirm the rename. Refresh before trying again.'},503);
    }
    const workspace={id:saved.id,name:saved.name,version:saved.version};
    if (data.state==='stale') return reply({error:'The workspace changed. Review its current name before trying again.',latest:workspace},409);
    if ((data.state==='renamed'||data.state==='unchanged') && workspace.name===name) return reply({workspace,state:data.state});
  } catch { /* Do not share any database errors. */ }
  return reply({error:'Could not confirm the rename. Refresh before trying again.'},503);
}

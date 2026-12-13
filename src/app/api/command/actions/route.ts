import { createHash } from 'node:crypto';
import { NextResponse } from 'next/server';
import {
  commandLeadNextAction, listInboundLeadReplies, listOpenLeadFollowUps, listLeadRows, writeLeadRow, readLeadRow, dbConfigured, findWorkspaceRecord, getAuthenticatedUser, getWorkspaceMembership, insertCommandFollowUp,
  isSameOriginRequest, listProjects, listRecords, resolveWorkspaceForUser, WorkspaceAuthorizationError, writeProject,
} from '@/lib/db/server';
import { buildLeadPriorities, followUpDateState, hasRecordedText } from '../../../../lib/lead-priority';
import type { FollowUp } from '../../../../lib/follow-up';
import { workspaceActionFields, workspaceActionName } from '../../../../lib/workspace/command-actions';
import { readCommandIntent } from '../../../../lib/workspace/command-intent';
import { planLeadCreate } from '../../../../lib/workspace/command-create-lead';
import type { DigitalOpsProject, Lead } from '../../../../types';

export const dynamic = 'force-dynamic';
const response = (status: number, message: string) => NextResponse.json({ message }, { status });

export async function POST(request: Request) {
  if (!isSameOriginRequest(request)) return response(403, 'This action must be requested from your MOSES workspace.');
  if (!dbConfigured) return response(503, 'The database is unavailable. Nothing was changed.');
  const body = await request.json().catch(() => null);
  const action = typeof body?.message === 'string' && body.message.length <= 1000 ? readCommandIntent(body.message) : null;
  if (!action) return response(400, 'This is not a supported single workspace action. Nothing was changed.');
  const fields = action.kind === 'schedule-internal-follow-up' ? workspaceActionFields(action) : null;
  if (action.kind === 'schedule-internal-follow-up' && !fields) return response(400, 'Use an exact lead name, a valid date, and a task title. No task was created.');
  if (action.kind === 'set-project-next-action' && (!action.project || action.project.length > 250 || !action.nextAction || action.nextAction.length > 300)) {
    return response(400, 'Provide an exact project name and a short next action. Nothing was changed.');
  }
  if (action.kind === 'set-lead-next-action' && (!action.business || action.business.length > 250 ||
      !action.nextAction || action.nextAction.length > 300 || typeof body.operationId !== 'string' ||
      !/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(body.operationId))) {
    return response(400, 'Provide an exact lead name and a short next action. Nothing was changed.');
  }
  try {
    const user = await getAuthenticatedUser();
    if (!user) return response(401, 'Sign in to perform a workspace action.');
    const workspaceId = await resolveWorkspaceForUser(user.id);
    if (body.workspaceId !== workspaceId) return response(409, 'The active workspace changed. Reopen Command before retrying. Nothing was changed.');
    const member = await getWorkspaceMembership(user.id, workspaceId);
    if (!member || (action.kind !== 'open-lead-view' && action.kind !== 'explain-lead-priority' && !['OWNER','ADMIN','MEMBER'].includes(member.role))) return response(403, 'Your role cannot make this workspace change. Nothing was changed.');

    if (action.kind === 'explain-lead-priority') {
      const matches = (await listLeadRows(workspaceId) as Lead[]).filter(lead => typeof lead.business === 'string' &&
        workspaceActionName(lead.business) === workspaceActionName(action.business));
      if (matches.length !== 1) return response(409, matches.length
        ? 'More than one lead has that name, including archived leads. Choose the right record in Leads.'
        : 'No matching lead was found in this workspace.');
      const lead = matches[0];
      // A device calendar can be one date ahead or behind the server around midnight.
      const day = typeof body.calendarDate === 'string' && followUpDateState(body.calendarDate) !== 'unknown' &&
        /^\d{4}-\d{2}-\d{2}$/.test(body.calendarDate) &&
        Math.abs(Date.parse(body.calendarDate + 'T12:00:00Z') - Date.now()) <= 36 * 3600_000
        ? body.calendarDate : undefined;
      const basic = buildLeadPriorities([lead], [], day).get(lead.id)!;
      const eligible = !['CLOSED', 'DO_NOT_CONTACT', 'ARCHIVED'].includes(basic.bucket);
      const dates = eligible ? await listOpenLeadFollowUps(workspaceId, lead.id) : [];
      const calendar = dates.filter(date => ['due','overdue','scheduled'].includes(followUpDateState(date, day)))
        .map(date => date.trim()).sort()[0];
      const calendarDates = calendar ? new Map([[lead.id, calendar]]) : undefined;
      const initial = calendarDates ? buildLeadPriorities([lead], [], day, calendarDates).get(lead.id)! : basic;
      // Do not read conversation history if it cannot change the answer.
      const priority = initial.bucket === 'QUALIFIED' || initial.bucket === 'RESEARCH'
        ? buildLeadPriorities([lead], await listInboundLeadReplies(workspaceId, lead.id), day, calendarDates).get(lead.id)!
        : initial;
      const calendarContext = calendar && !priority.reason.startsWith('An open calendar follow-up')
        ? ` Earliest open calendar follow-up: ${calendar}.` : '';
      return NextResponse.json({
        action:action.kind, status:'resolved', touched:[], priority:priority.bucket,
        message:`“${lead.business}”: ${priority.label}. ${priority.reason}${calendarContext} ${priority.nextStep}`,
      }, { headers:{ 'Cache-Control':'no-store' } });
    }

    if (action.kind === 'open-lead-view') {
      const matches=(await listLeadRows(workspaceId) as Lead[]).filter(lead=>!lead.archivedAt &&
        typeof lead.business==='string' && workspaceActionName(lead.business)===workspaceActionName(action.business));
      if (matches.length!==1) return response(409,matches.length
        ? 'More than one active lead has that name. Choose the right one in Leads.'
        : 'No matching active lead was found in this workspace.');
      const lead=matches[0];
      return NextResponse.json({
        action:action.kind,status:'resolved',touched:[],leadId:lead.id,screen:action.screen,
        message:`Found “${lead.business}”. No lead records were changed or messages sent.`,
      }, { headers:{'Cache-Control':'no-store'} });
    }

    if (action.kind === 'create-lead' || action.kind === 'edit-lead-detail') {
      const normalized=workspaceActionName(action.business);
      const result=(id:string,status:string,message:string,touched:string[])=>NextResponse.json({
        action:action.kind,leadId:id,status,touched,showsIn:['Leads','Business Development','Outreach'],message,
      }, { headers:{'Cache-Control':'no-store'} });
      if (action.kind === 'create-lead') {
        // Concurrent Command creates for the same name insert the same key and never overwrite.
        const id='command-lead-'+createHash('sha256').update(JSON.stringify([workspaceId,normalized])).digest('hex');
        const existing=await readLeadRow(workspaceId,id);
        if (existing) {
          if (typeof existing.business!=='string' || workspaceActionName(existing.business) !== normalized || existing.archivedAt ||
              (action.website && existing.website !== action.website)) {
            return response(409,'A matching Command lead already exists but has changed. Check Leads. Nothing was changed.');
          }
          return result(id,'existing',`“${existing.business}” already exists. No duplicate was created.`,[]);
        }
        if (body.recoverOnly === true) return response(502,'MOSES could not confirm the creation. Check Leads before issuing a new command.');
        const rows=await listLeadRows(workspaceId) as Lead[];
        const listed=rows.find(row=>row.id===id);
        if (listed && !listed.archivedAt && typeof listed.business==='string' && workspaceActionName(listed.business)===normalized &&
            (!action.website || action.website===listed.website)) {
          return result(id,'existing',`“${listed.business}” was already added. No duplicate was created.`,[]);
        }
        const planned=planLeadCreate(action,rows,id);
        if (planned.kind !== 'create') return response(409, planned.active
          ? 'A lead with that name already exists. Open it in Leads. Nothing was changed.'
          : 'A lead with that name is archived. Restore it in Leads if it’s the same business. Nothing was changed.');
        const stored=await writeLeadRow(workspaceId,{...planned.lead},null);
        if (stored?.id === id && typeof stored.business==='string') return result(id,'saved',`Added “${stored.business}” to Leads. No message was sent.`,['leads']);
        const concurrent=await readLeadRow(workspaceId,id);
        if (concurrent && typeof concurrent.business==='string' && !concurrent.archivedAt && workspaceActionName(concurrent.business)===normalized &&
            (!action.website || action.website===concurrent.website)) {
          return result(id,'existing',`“${concurrent.business}” was already added. No duplicate was created.`,[]);
        }
        return response(409,'Another change may have saved first. Check Leads; nothing was overwritten.');
      }

      if (body.recoverOnly === true) return response(502,'MOSES could not confirm the edit. Check Leads before issuing a new command.');
      const rows=await listLeadRows(workspaceId) as Lead[];
      const matches=rows.filter(lead=>!lead.archivedAt && typeof lead.business==='string' && workspaceActionName(lead.business)===normalized);
      if (matches.length !== 1) return response(409, matches.length
        ? 'More than one active lead has that name. Choose the right one in Leads. Nothing was changed.'
        : 'No matching active lead was found. Nothing was changed.');
      const {leadVersion,...lead}=matches[0];
      if (!leadVersion) return response(409,'The lead version was not available. Nothing was changed.');
      if (lead[action.field]===action.value) return result(lead.id,'existing',`“${lead.business}” already has that detail. Nothing was changed.`,[]);
      if (action.field==='business' && rows.some(row=>row.id!==lead.id && typeof row.business==='string' &&
          workspaceActionName(row.business)===workspaceActionName(action.value))) {
        return response(409,'An active or archived lead already uses that name. Nothing was changed.');
      }
      const stored=await writeLeadRow(workspaceId,{...lead,[action.field]:action.value},leadVersion);
      if (!stored || stored.id!==lead.id || typeof stored.business!=='string' || stored[action.field]!==action.value) {
        return response(409,'The lead changed while MOSES was saving. Check Leads before issuing a new command.');
      }
      return result(lead.id,'saved',action.field === 'business' ? `Renamed “${lead.business}” to “${stored.business}”. No message was sent.`
        : `Updated that detail for “${lead.business}”. No message was sent.`,['leads']);
    }

    if (action.kind === 'set-lead-archive') {
      // A lost response must not turn a later restore or archive back around.
      if (body.recoverOnly === true) return response(502, 'MOSES could not confirm the archive change. Check Leads before issuing a new command.');
      const matches = (await listLeadRows(workspaceId) as Lead[]).filter(lead => typeof lead.business === 'string' &&
        workspaceActionName(lead.business) === workspaceActionName(action.business));
      if (matches.length !== 1) return response(409, matches.length
        ? 'More than one lead has that name, including archived leads. Choose the right record in Leads. Nothing was changed.'
        : 'No matching lead was found in this workspace. Nothing was changed.');
      const { leadVersion, ...lead } = matches[0];
      const result = (changed:boolean) => NextResponse.json({
        action:action.kind, status:changed ? 'saved' : 'existing', leadId:lead.id, archived:action.archived,
        touched:changed ? ['leads'] : [], showsIn:['Leads','Business Development','Outreach'],
        message:changed
          ? `${action.archived ? 'Archived' : 'Restored'} “${lead.business}”. Lead history and contact preferences were kept. No message was sent.`
          : `“${lead.business}” is already ${action.archived ? 'archived' : 'active'}. Nothing was changed.`,
      }, { headers:{ 'Cache-Control':'no-store' } });
      if (Boolean(lead.archivedAt) === action.archived) return result(false);
      if (!leadVersion) return response(409, 'The lead version was not available. Nothing was changed.');
      const updated = { ...lead };
      if (action.archived) updated.archivedAt = new Date().toISOString();
      else delete updated.archivedAt;
      const saved = await writeLeadRow(workspaceId, updated, leadVersion);
      if (!saved || saved.id !== lead.id || Boolean(saved.archivedAt) !== action.archived) {
        return response(409, 'The lead changed before the archive change could be confirmed. Check Leads before issuing a new command.');
      }
      return result(true);
    }

    if (action.kind === 'qualify-lead') {
      if (body.recoverOnly === true) return response(502, 'MOSES could not confirm the stage change. Check Leads before issuing a new command.');
      const matches = (await listLeadRows(workspaceId) as Lead[]).filter(lead => typeof lead.business === 'string' &&
        workspaceActionName(lead.business) === workspaceActionName(action.business));
      if (matches.length !== 1 || matches[0].archivedAt) return response(409, matches.length > 1
        ? 'More than one lead has that name, including archived leads. Choose the right record in Leads. Nothing was changed.'
        : 'No matching active lead was found. Nothing was changed.');
      const { leadVersion, ...lead } = matches[0];
      const priority = buildLeadPriorities([lead], []).get(lead.id);
      if (priority?.bucket === 'DO_NOT_CONTACT' || priority?.bucket === 'CLOSED' ||
          ['OPT_OUT', 'DO_NOT_CONTACT', 'OPTED_OUT'].some(value => value === lead.contactRestriction)) {
        return response(409, 'This lead is closed or marked do not contact. Nothing was changed.');
      }
      const result = (changed: boolean) => NextResponse.json({
        action:action.kind, status:changed ? 'saved' : 'existing', leadId:lead.id,
        touched:changed ? ['leads'] : [], showsIn:['Leads','Business Development','Outreach'],
        message:changed
          ? `Moved “${lead.business}” from New to Qualified using its saved, verified business need. No message was sent.`
          : `“${lead.business}” is already Qualified. Nothing was changed.`,
      }, { headers:{ 'Cache-Control':'no-store' } });
      if (lead.status === 'QUALIFIED') return result(false);
      if (lead.status !== 'NEW') return response(409, 'Command can only move a New lead to Qualified. Nothing was changed.');
      if (lead.problemVerified !== true || typeof lead.problem !== 'string' || !hasRecordedText(lead.problem)) {
        return response(409, 'Save and verify a specific business need in the lead first. Nothing was changed.');
      }
      if (!leadVersion) return response(409, 'The lead version was not available. Nothing was changed.');
      const saved = await writeLeadRow(workspaceId, { ...lead, status:'QUALIFIED' }, leadVersion);
      if (!saved || saved.id !== lead.id || saved.status !== 'QUALIFIED') {
        return response(409, 'The lead changed while MOSES was saving. Check Leads before issuing a new command.');
      }
      return result(true);
    }

    if (action.kind === 'set-lead-next-action') {
      const operation = {
        workspaceId, actorId:user.id, operationId:body.operationId,
        hash:createHash('sha256').update(JSON.stringify([action.kind,workspaceActionName(action.business),action.nextAction])).digest('hex'),
      };
      let saved = await commandLeadNextAction(operation);
      if (saved.state === 'not_recorded' && body.recoverOnly !== true) {
        const matches = (await listLeadRows(workspaceId) as Lead[]).filter(lead => !lead.archivedAt && typeof lead.business === 'string' &&
          workspaceActionName(lead.business) === workspaceActionName(action.business));
        if (matches.length !== 1) return response(409, matches.length
          ? 'More than one active lead has that name. Choose the right one in Leads. Nothing was changed.'
          : 'No matching active lead was found in this workspace. Nothing was changed.');
        const lead = matches[0];
        if (!lead.leadVersion) return response(409, 'The lead version was not available. Nothing was changed.');
        saved = await commandLeadNextAction({ ...operation, target:{ id:lead.id, version:lead.leadVersion, nextAction:action.nextAction } });
      }
      if (saved.state === 'forbidden') return response(403, 'Your role cannot update this lead.');
      if (saved.state === 'different_request') return response(409, 'This operation was already used for a different instruction. Nothing was changed.');
      if (saved.state === 'lead_inactive') return response(409, 'This lead is closed, archived, or marked do not contact. Nothing was changed.');
      if (saved.state === 'lead_changed') return response(409, 'The lead changed before the edit could be saved. Check Leads before issuing a new command.');
      if (saved.state !== 'confirmed' || typeof saved.leadId !== 'string' || saved.nextAction !== action.nextAction) {
        return response(502, 'MOSES could not confirm this lead update. Check Leads before issuing a new command.');
      }
      const message = saved.replayed
        ? `Recovered the earlier result for “${action.business}”: ${saved.nextAction}. No new edit was made.`
        : saved.changed ? `Updated the next action for “${action.business}”: ${saved.nextAction}. No message was sent.`
        : `“${action.business}” already has that next action. Nothing was changed.`;
      return NextResponse.json({
        action:action.kind,status:saved.replayed ? 'recovered' : saved.changed ? 'saved' : 'existing',
        touched:saved.changed && !saved.replayed ? ['leads'] : [], leadId:saved.leadId,
        showsIn:['Leads','Business Development','Outreach'], message,
      }, { headers:{ 'Cache-Control':'no-store' } });
    }
    if (action.kind === 'set-project-next-action') {
      const projects = await listProjects(workspaceId) as DigitalOpsProject[];
      const matches = projects.filter(project => !project.archivedAt && typeof project.serviceName === 'string' &&
        workspaceActionName(project.serviceName) === workspaceActionName(action.project));
      if (matches.length !== 1) return response(409, matches.length
        ? 'More than one active project has that name. Open the right one in Digital Operations. Nothing was changed.'
        : 'No matching active project was found in this workspace. Nothing was changed.');
      const { projectVersion, ...project } = matches[0];
      if (!projectVersion) return response(409, 'The project version was not available. Nothing was changed.');
      if (project.nextAction === action.nextAction) return NextResponse.json({
        action:action.kind,status:'existing',touched:[],showsIn:['Digital Operations'],
        message:`“${project.serviceName}” already has that next action. Nothing was changed.`,
      });
      const saved = await writeProject(workspaceId, { ...project, nextAction:action.nextAction }, projectVersion);
      if (!saved || saved.id !== project.id || saved.nextAction !== action.nextAction) {
        return response(409, 'MOSES could not confirm that edit. The project may have changed in another tab. Check Digital Operations.');
      }
      return NextResponse.json({
        action:action.kind,status:'saved',touched:['projects'],
        showsIn:project.sourceLeadId && project.clientProfileId ? ['Digital Operations','Outreach','Client DNA'] : ['Digital Operations'],
        message:`Updated only the next action for “${project.serviceName}”: ${action.nextAction}. It’s saved in Digital Operations. No client message was sent.`,
      }, { headers:{ 'Cache-Control':'no-store' } });
    }
    if (!fields) return response(400, 'A valid follow-up date and title are required.');

    const leads = await listRecords('leads', workspaceId, 500) as Lead[];
    if (leads.length >= 500) return response(409, 'Choose the lead in Outreach so MOSES can link the right record. No task was created.');
    const matches = leads.filter(lead => lead && !lead.archivedAt && typeof lead.business === 'string' &&
      workspaceActionName(lead.business) === workspaceActionName(action.business));
    if (matches.length !== 1) return response(409, matches.length
      ? 'More than one active lead has that name. Choose the right lead in Outreach. No task was created.'
      : 'No matching active lead was found in this workspace. No task was created.');
    const lead = matches[0];
    if (['WON','LOST'].includes(lead.status) || ['OPT_OUT','DO_NOT_CONTACT','OPTED_OUT'].includes(lead.contactRestriction || '')) {
      return response(409, 'That lead is closed or marked do not contact. No follow-up task was created.');
    }

    const key = createHash('sha256').update(JSON.stringify([workspaceId,user.id,lead.id,fields.dueDate,workspaceActionName(fields.title)])).digest('hex');
    const name = user.user_metadata?.moses_name;
    const task: FollowUp = {
      ...fields, id:'follow-up-' + key, kind:'lead-follow-up', leadId:lead.id, business:lead.business,
      ownerId:user.id, ownerName:typeof name === 'string' && name.trim() ? name.trim().slice(0,80) : 'Workspace member',
      status:'OPEN', createdAt:new Date().toISOString(),
    };
    const stored = await insertCommandFollowUp(workspaceId, { ...task });
    const existing = !stored ? await findWorkspaceRecord('tasks', workspaceId, task.id) as FollowUp | null : null;
    if (existing && (existing.kind !== 'lead-follow-up' || existing.leadId !== lead.id || existing.ownerId !== user.id)) {
      return response(409, 'There is a conflicting task record. No task was changed.');
    }
    const result = stored || existing;
    if (!result || result.id !== task.id) return response(502, 'MOSES could not confirm the save. Check Digital Operations before trying again.');
    const visible = result.status === 'ARCHIVED' ? 'archived' : result.status === 'DONE' ? 'complete' : 'open';
    return NextResponse.json({
      action:action.kind, status:existing ? 'existing' : 'saved',
      touched:existing ? [] : ['tasks'], showsIn:['Digital Operations','Follow-up calendar'],
      message:existing
        ? `This task already exists: “${result.title}” for ${result.business}, due ${result.dueDate}. It’s ${visible}. Nothing was changed or sent.`
        : `Created “${result.title}” for ${result.business}, assigned to ${result.ownerName}, due ${result.dueDate}. It’s in Digital Operations → Follow-up calendar. No message was sent.`,
    }, { headers: { 'Cache-Control':'no-store' } });
  } catch (error) {
    if (error instanceof WorkspaceAuthorizationError) return response(403, 'This workspace is not available to your account.');
    return response(502, action.kind === 'open-lead-view' ? 'MOSES could not open that lead right now.' : action.kind === 'explain-lead-priority' ? 'MOSES could not read the current priority. Nothing was changed.' : ['set-lead-next-action','create-lead','edit-lead-detail','set-lead-archive','qualify-lead'].includes(action.kind) ? 'MOSES could not confirm this lead update. Check Leads before issuing a new command.' : 'MOSES could not confirm the save. Check Digital Operations before trying again.');
  }
}

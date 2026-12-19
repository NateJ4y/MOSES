import { beforeEach, expect, it, vi } from 'vitest';
const db = vi.hoisted(() => ({
  dbConfigured:true, listOpenLeadFollowUps:vi.fn(), listInboundLeadReplies:vi.fn(), findWorkspaceRecord:vi.fn(), getAuthenticatedUser:vi.fn(),
  getWorkspaceMembership:vi.fn(), insertCommandFollowUp:vi.fn(), isSameOriginRequest:vi.fn(),
  commandLeadNextAction:vi.fn(), readLeadRow:vi.fn(), writeLeadRow:vi.fn(), listLeadRows:vi.fn(), listProjects:vi.fn(), listRecords:vi.fn(), writeProject:vi.fn(), resolveWorkspaceForUser:vi.fn(), WorkspaceAuthorizationError:class extends Error{},
}));
vi.mock('@/lib/db/server',()=>db);
import { POST } from './route';
import { readWorkspaceAction, workspaceActionFields } from '../../../../lib/workspace/command-actions';

const message='Create an internal follow-up for Fictional Maple on December 18, 2026 titled Check the brief.';
const lead={id:'lead-maple',business:'Fictional Maple',status:'CONTACTED'};
const ask=(text=message,workspaceId='qa-workspace')=>POST(new Request('https://qa.test/api/command/actions',{
  method:'POST', body:JSON.stringify({message:text,workspaceId}),
}));
beforeEach(()=>{
  vi.resetAllMocks();
  db.isSameOriginRequest.mockReturnValue(true);
  db.getAuthenticatedUser.mockResolvedValue({id:'qa-owner',user_metadata:{moses_name:'QA Owner'}});
  db.resolveWorkspaceForUser.mockResolvedValue('qa-workspace');
  db.getWorkspaceMembership.mockResolvedValue({role:'OWNER'});
  db.listRecords.mockResolvedValue([lead]);
  db.listOpenLeadFollowUps.mockResolvedValue([]);
  db.insertCommandFollowUp.mockImplementation(async(_workspace,task)=>task);
});
it('parses an explicit spoken date and does not interpret a compound or external request as an action',()=>{
  const action=readWorkspaceAction(message);
  expect(action).toMatchObject({kind:'schedule-internal-follow-up',business:'Fictional Maple',dueDate:'2026-12-18',title:'Check the brief'});
  expect(workspaceActionFields(action as Extract<NonNullable<typeof action>, {kind:'schedule-internal-follow-up'}>)).toEqual({title:'Check the brief',dueDate:'2026-12-18'});
  expect(readWorkspaceAction(`Create an internal follow-up for "Fictional Maple" on 18 December 2026 titled "Check the brief"`)).toEqual(action);
  expect(readWorkspaceAction('Email Fictional Maple')).toBeNull();
  expect(readWorkspaceAction(message+' and update the client stage.')).toBeNull();
  expect(readWorkspaceAction('Show me the follow-up task for Fictional Maple')).toBeNull();
});
it('only writes one internal task in the current workspace and makes exact replays read-only',async()=>{
  const first=await ask();
  expect(first.status).toBe(200);
  expect(await first.json()).toMatchObject({status:'saved',touched:['tasks'],showsIn:['Digital Operations','Follow-up calendar']});
  const row=db.insertCommandFollowUp.mock.calls[0][1];
  expect(row).toMatchObject({ownerId:'qa-owner',leadId:'lead-maple',dueDate:'2026-12-18',title:'Check the brief',status:'OPEN'});
  db.insertCommandFollowUp.mockResolvedValueOnce(null);
  db.findWorkspaceRecord.mockResolvedValueOnce({...row,status:'DONE'});
  const retry=await ask();
  expect(await retry.json()).toMatchObject({status:'existing',touched:[],message:expect.stringContaining('complete')});
  expect(db.insertCommandFollowUp.mock.calls[1][1].id).toBe(row.id);
  expect(db.listRecords.mock.calls.every(call=>call[0]==='leads'&&call[1]==='qa-workspace')).toBe(true);
});
it('skips all writes when scope, matching, contact permission or date is not confirmed',async()=>{
  expect((await ask(message,'other-workspace')).status).toBe(409);
  expect((await ask(message.replace('18, 2026','32, 2026'))).status).toBe(400);
  db.listRecords.mockResolvedValueOnce([lead,{...lead,id:'similar'}]);
  expect((await ask()).status).toBe(409);
  db.listRecords.mockResolvedValueOnce([{...lead,contactRestriction:'OPT_OUT'}]);
  expect((await ask()).status).toBe(409);
  db.listRecords.mockResolvedValueOnce([{...lead,notes:'Do not contact until further notice.'}]);
  expect((await ask()).status).toBe(409);
  db.listRecords.mockResolvedValueOnce([{...lead,nextAction:'Do not contact'}]);
  expect((await ask()).status).toBe(409);
  db.listRecords.mockResolvedValueOnce([{...lead,status:'WON'}]);
  expect((await ask()).status).toBe(409);
  db.getWorkspaceMembership.mockResolvedValueOnce({role:'VIEWER'});
  expect((await ask()).status).toBe(403);
  expect(db.insertCommandFollowUp).not.toHaveBeenCalled();
});

it('uses only the versioned project branch for an explicit next action, and skips tasks and lead writes', async () => {
  const command = 'Set the next action for project "Exact QA Project" to "Review the delivery plan"';
  const row = { id:'project-qa', serviceName:'Exact QA Project', projectVersion:'version-qa', status:'DISCOVERY',
    sourceLeadId:'lead-maple', clientProfileId:'profile-maple', nextAction:'Draft notes', deadline:'NOT SET' };
  db.listProjects.mockResolvedValue([row]);
  db.writeProject.mockImplementation(async(_w,record)=>record);
  const result = await ask(command);
  expect(result.status).toBe(200);
  expect(await result.json()).toMatchObject({status:'saved',touched:['projects'],showsIn:['Digital Operations','Outreach','Client DNA']});
  expect(db.writeProject).toHaveBeenCalledWith('qa-workspace',expect.objectContaining({ id:row.id, nextAction:'Review the delivery plan', deadline:'NOT SET', status:'DISCOVERY' }),row.projectVersion);
  expect(db.insertCommandFollowUp).not.toHaveBeenCalled();
  expect(db.listRecords).not.toHaveBeenCalled();
  db.writeProject.mockResolvedValueOnce(null);
  expect((await ask(command)).status).toBe(409);
  db.listProjects.mockResolvedValueOnce([row,{...row,id:'second-project'}]);
  expect((await ask(command)).status).toBe(409);
});

it('recovers an earlier lead receipt without resolving or writing a record again',async()=>{
 const cmd = 'Set the next action for lead "Fictional Maple" to "Check the brief"';
 const request = (recoverOnly=false)=>POST(new Request('https://qa.test/api/command/actions',{
   method:'POST',body:JSON.stringify({message:cmd,workspaceId:'qa-workspace',operationId:'a6b75d5c-6a81-4655-b482-0b2e09597a7c',recoverOnly}),
 }));
 const confirmed={state:'confirmed',leadId:lead.id,nextAction:'Check the brief',changed:true};
 db.commandLeadNextAction.mockResolvedValueOnce({state:'not_recorded'}).mockResolvedValueOnce(confirmed);
 db.listLeadRows.mockResolvedValue([{...lead,leadVersion:'v1'}]);
 expect(await (await request()).json()).toMatchObject({touched:['leads'],status:'saved',leadId:lead.id});
 expect(db.commandLeadNextAction.mock.calls[1][0].target).toEqual({id:lead.id,version:'v1',nextAction:'Check the brief'});
 db.commandLeadNextAction.mockResolvedValueOnce({...confirmed,replayed:true});
 expect(await (await request(true)).json()).toMatchObject({touched:[],status:'recovered'});
 expect(db.commandLeadNextAction).toHaveBeenCalledTimes(3);
 expect(db.listLeadRows).toHaveBeenCalledTimes(1);
 expect(db.writeProject).not.toHaveBeenCalled();
 expect(db.insertCommandFollowUp).not.toHaveBeenCalled();
});

it('does not select between two matching leads or write when a receipt lookup finds nothing',async()=>{
 const input={message:'Set the next action for lead "Fictional Maple" to "Check the brief"',workspaceId:'qa-workspace',operationId:'a6b75d5c-6a81-4655-b482-0b2e09597a7c'};
 const request=(body:unknown)=>POST(new Request('https://qa.test/api/command/actions',{method:'POST',body:JSON.stringify(body)}));
 db.commandLeadNextAction.mockResolvedValue({state:'not_recorded'});
 db.listLeadRows.mockResolvedValue([lead,{...lead,id:'second'}]);
 expect((await request(input)).status).toBe(409);
 expect((await request({...input,recoverOnly:true})).status).toBe(502);
 expect(db.listLeadRows).toHaveBeenCalledOnce();
 expect(db.commandLeadNextAction.mock.calls.every(([call])=>!call.target)).toBe(true);
});

it('adds one lead, treats a repeated prospect request as existing, and refuses an archived match',async()=>{
 const cmd='Create a lead "Fictional Maple" with website "https://example.com"';
 db.readLeadRow.mockResolvedValue(null);
 db.listLeadRows.mockResolvedValue([]);
 db.writeLeadRow.mockImplementation(async(_w,row)=>({...row,leadVersion:'saved-version'}));
 const result=await ask(cmd);
 expect(result.status).toBe(200);
 const row=db.writeLeadRow.mock.calls[0][1];
 expect(row).toMatchObject({business:'Fictional Maple',website:'https://example.com/',status:'NEW',scoreTier:'UNSCORED'});
 expect(db.writeLeadRow.mock.calls[0][2]).toBeNull();
 db.readLeadRow.mockResolvedValueOnce(row);
 expect((await (await ask('Add a prospect named "Fictional Maple"')).json()).status).toBe('existing');
 expect(db.writeLeadRow).toHaveBeenCalledTimes(1);
 db.listLeadRows.mockResolvedValueOnce([{...row,id:'old-id',archivedAt:'2026-12-13'}]);
 expect((await ask(cmd)).status).toBe(409);
 expect(db.writeLeadRow).toHaveBeenCalledTimes(1);
});
it('renames the same lead and changes only the intended field',async()=>{
 const version='2026-12-13T12:33:00.123456+00:00';
 const existing={...lead,leadVersion:version,contactRestriction:'OPT_OUT',status:'PROPOSAL',nextAction:'Wait'};
 db.listLeadRows.mockResolvedValue([existing]);
 db.writeLeadRow.mockImplementation(async(_w,row)=>row);
 expect((await ask('Rename lead "Fictional Maple" to "Fictional Pine"')).status).toBe(200);
 const {leadVersion,...withoutVersion}=existing;
 expect(db.writeLeadRow).toHaveBeenCalledExactlyOnceWith('qa-workspace',{...withoutVersion,business:'Fictional Pine'},version);
 expect((await ask('Set the email for lead "Fictional Maple" to "maple@example.invalid"')).status).toBe(200);
 expect(db.writeLeadRow).toHaveBeenLastCalledWith('qa-workspace',{...withoutVersion,email:'maple@example.invalid'},version);
});
it('refuses ambiguous edits, renaming to an occupied name, and unsupported writes',async()=>{
 const cmd='Rename lead "Fictional Maple" to "Fictional Pine"';
 const existing={...lead,leadVersion:'2026-12-13T12:33:00Z'};
 db.listLeadRows.mockResolvedValueOnce([existing,{...existing,id:'duplicate'}]);
 expect((await ask(cmd)).status).toBe(409);
 db.listLeadRows.mockResolvedValueOnce([existing,{...existing,id:'other',business:'Fictional Pine',archivedAt:'2026-12-13'}]);
 expect((await ask(cmd)).status).toBe(409);
 expect((await ask('Set status for lead "Fictional Maple" to "WON"')).status).toBe(400);
 expect((await ask('Rename lead "Fictional Maple" to "Fictional Pine" and send an email')).status).toBe(400);
 expect(db.writeLeadRow).not.toHaveBeenCalled();
});

it('resolves an exact active dossier or Outreach target with no record writes',async()=>{
  db.listLeadRows.mockResolvedValue([lead]);
  const dossier = await ask('Open the dossier for lead "Fictional Maple"');
  expect(dossier.status).toBe(200);
  expect(await dossier.json()).toMatchObject({status:'resolved',leadId:lead.id,screen:'LEADS',touched:[]});
  const outreach = await ask('Open Outreach for lead Fictional Maple.');
  expect(outreach.status).toBe(200);
  expect(await outreach.json()).toMatchObject({status:'resolved',leadId:lead.id,screen:'OUTREACH',touched:[]});
  expect(db.writeLeadRow).not.toHaveBeenCalled();
  expect(db.insertCommandFollowUp).not.toHaveBeenCalled();
  expect(db.commandLeadNextAction).not.toHaveBeenCalled();
});

it('cannot silently open archived, ambiguous, or cross-workspace targets',async()=>{
  const prompt='Open Outreach for lead "Fictional Maple"';
  db.listLeadRows.mockResolvedValueOnce([{...lead,archivedAt:'2026-12-13'}]);
  expect((await ask(prompt)).status).toBe(409);
  db.listLeadRows.mockResolvedValueOnce([lead,{...lead,id:'duplicate'}]);
  expect((await ask(prompt)).status).toBe(409);
  expect((await ask(prompt,'another-workspace')).status).toBe(409);
  expect((await ask(prompt+' and send email')).status).toBe(400);
  expect((await ask('Open Outreach for lead Fictional Maple and send email')).status).toBe(400);
  expect(db.writeLeadRow).not.toHaveBeenCalled();
});

it('archives and restores the exact lead without changing CRM state, consent, or history', async()=>{
  const version='2026-12-13T12:33:00.123456+00:00';
  const full={...lead,status:'PROPOSAL',contactRestriction:'OPT_OUT',nextAction:'Wait',
    paymentVerificationStatus:'VERIFIED',notes:'Historical notes',leadVersion:version};
  db.listLeadRows.mockResolvedValue([full,{...full,business:'Fictional Pine',id:'other'}]);
  db.writeLeadRow.mockImplementation(async(_w,row)=>row);
  const archive=await ask('Please archive the lead Fictional Maple.');
  expect(await archive.json()).toMatchObject({status:'saved',archived:true,leadId:lead.id,touched:['leads']});
  const {leadVersion,...unchanged}=full;
  const archived=db.writeLeadRow.mock.calls[0][1];
  expect(db.writeLeadRow).toHaveBeenCalledExactlyOnceWith('qa-workspace',{...unchanged,archivedAt:expect.any(String)},version);
  db.listLeadRows.mockResolvedValue([{...archived,leadVersion:'later-version'}]);
  expect(await (await ask('Archive lead “Fictional Maple”')).json()).toMatchObject({status:'existing',archived:true,touched:[]});
  expect(await (await ask('Restore lead “Fictional Maple”')).json()).toMatchObject({status:'saved',archived:false,leadId:lead.id,touched:['leads']});
  expect(db.writeLeadRow).toHaveBeenLastCalledWith('qa-workspace',unchanged,'later-version');
  expect(db.insertCommandFollowUp).not.toHaveBeenCalled();
  expect(db.commandLeadNextAction).not.toHaveBeenCalled();
});

it('blocks ambiguous, stale and chained archive changes and never writes during recovery', async()=>{
  const cmd='Restore lead "Fictional Maple"';
  const archived={...lead,leadVersion:'v1',archivedAt:'2026-12-13T13:00:00Z'};
  db.listLeadRows.mockResolvedValueOnce([archived,{...lead,id:'active-match'}]);
  expect((await ask(cmd)).status).toBe(409);
  expect((await ask('Archive lead Fictional Maple and email them')).status).toBe(400);
  expect((await ask(cmd,'other-workspace')).status).toBe(409);
  db.getWorkspaceMembership.mockResolvedValueOnce({role:'VIEWER'});
  expect((await ask(cmd)).status).toBe(403);
  const recovery=await POST(new Request('https://qa.test/api/command/actions',{
    method:'POST',body:JSON.stringify({message:cmd,workspaceId:'qa-workspace',recoverOnly:true}),
  }));
  expect(recovery.status).toBe(502);
  expect(db.listLeadRows).toHaveBeenCalledTimes(1);
  expect(db.writeLeadRow).not.toHaveBeenCalled();
  db.listLeadRows.mockResolvedValueOnce([archived]);
  db.writeLeadRow.mockResolvedValueOnce(null);
  expect((await ask(cmd)).status).toBe(409);
  expect(db.writeLeadRow).toHaveBeenCalledTimes(1);
});

const qualificationText = 'Qualify lead “Fictional Maple”';
const qualificationLead = { ...lead, status:'NEW', leadVersion:'v1', problemVerified:true,
  problem:'Requests submitted after 4 PM go unassigned.', contactRestriction:'NONE',
  conceptStatus:'NONE', paymentVerificationStatus:'NOT_REQUESTED', notes:'Referral received' };
it('qualifies only an exact New lead with a verified business need, without changing any other field', async () => {
  db.listLeadRows.mockResolvedValue([qualificationLead]);
  db.writeLeadRow.mockImplementation(async (_w, updated) => updated);
  const result = await ask(qualificationText);
  expect(result.status).toBe(200);
  expect(await result.json()).toMatchObject({ status:'saved', leadId:lead.id, touched:['leads'] });
  const { leadVersion, ...unchanged } = qualificationLead;
  expect(db.writeLeadRow).toHaveBeenCalledExactlyOnceWith('qa-workspace', { ...unchanged, status:'QUALIFIED' }, leadVersion);
  db.listLeadRows.mockResolvedValue([{ ...qualificationLead, status:'QUALIFIED' }]);
  expect(await (await ask(qualificationText)).json()).toMatchObject({ status:'existing', touched:[] });
  expect(db.writeLeadRow).toHaveBeenCalledTimes(1);
});
it.each([
  { problemVerified:false }, { problem:'Not recorded' }, { problem:null }, { status:'CONTACTED' },
  { status:'WON' }, { contactRestriction:'OPT_OUT' }, { notes:'Do not contact.' },
  { archivedAt:'2026-12-13' }, { leadVersion:undefined },
])('does not qualify ineligible lead %j', async override => {
  db.listLeadRows.mockResolvedValue([{ ...qualificationLead, ...override }]);
  expect((await ask(qualificationText)).status).toBe(409);
  expect(db.writeLeadRow).not.toHaveBeenCalled();
});
it('will not guess the lead or recover with a write, and respects writer roles and stale versions', async () => {
  db.listLeadRows.mockResolvedValue([qualificationLead, { ...qualificationLead, id:'other', archivedAt:'2026-12-13' }]);
  expect((await ask(qualificationText)).status).toBe(409);
  expect((await ask('Qualify lead Fictional Maple and then send an email')).status).toBe(400);
  expect((await ask(qualificationText, 'another-workspace')).status).toBe(409);
  db.getWorkspaceMembership.mockResolvedValueOnce({role:'VIEWER'});
  expect((await ask(qualificationText)).status).toBe(403);
  expect((await POST(new Request('https://qa.test/api/command/actions', {
    method:'POST', body:JSON.stringify({ message:qualificationText, workspaceId:'qa-workspace', recoverOnly:true }),
  }))).status).toBe(502);
  expect(db.writeLeadRow).not.toHaveBeenCalled();
  db.listLeadRows.mockResolvedValueOnce([qualificationLead]);
  db.writeLeadRow.mockResolvedValueOnce(null);
  expect((await ask(qualificationText)).status).toBe(409);
});

const whyLead = 'Explain priority for lead “Fictional Maple”';
it('explains saved priority for a viewer without echoing messages or writing anything', async () => {
  db.getWorkspaceMembership.mockResolvedValue({role:'VIEWER'});
  db.listLeadRows.mockResolvedValue([{...lead,status:'NEW'}]);
  db.listInboundLeadReplies.mockResolvedValue([
    {leadId:lead.id,direction:'INBOUND',status:'RECEIVED',createdAt:new Date().toISOString(),content:'Private quotation'},
  ]);
  const result=await ask(whyLead);
  expect(result.status).toBe(200);
  const payload=await result.json();
  expect(payload).toMatchObject({status:'resolved',priority:'ENGAGED',touched:[],message:expect.stringContaining('inbound reply')});
  expect(JSON.stringify(payload)).not.toContain('Private quotation');
  expect(db.listInboundLeadReplies).toHaveBeenCalledExactlyOnceWith('qa-workspace',lead.id);
  expect(db.writeLeadRow).not.toHaveBeenCalled();
  expect(db.insertCommandFollowUp).not.toHaveBeenCalled();
});
it('keeps the do-not-contact explanation above engagement and reads no unnecessary replies', async () => {
  db.listLeadRows.mockResolvedValue([{...lead,contactRestriction:'DO_NOT_CONTACT',followUpDate:'2024-01-01'}]);
  const payload=await (await ask(whyLead)).json();
  expect(payload).toMatchObject({priority:'DO_NOT_CONTACT',touched:[]});
  expect(db.listInboundLeadReplies).not.toHaveBeenCalled();
  expect(db.listOpenLeadFollowUps).not.toHaveBeenCalled();
  expect(db.writeLeadRow).not.toHaveBeenCalled();
});
it('refuses ambiguous, unscoped and compound priority requests before looking up replies', async () => {
  db.listLeadRows.mockResolvedValue([lead,{...lead,id:'other',archivedAt:'2026-12-13'}]);
  expect((await ask(whyLead)).status).toBe(409);
  expect((await ask(whyLead,'other-workspace')).status).toBe(409);
  expect((await ask('Explain priority for lead Fictional Maple and send a message')).status).toBe(400);
  expect(db.listInboundLeadReplies).not.toHaveBeenCalled();
  expect(db.writeLeadRow).not.toHaveBeenCalled();
});

it('explains an open due task, then explains a rescheduled task without calling it due', async () => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date('2026-12-13T22:30:00Z'));
  try {
    const today = '2026-12-14';
    const future = '2026-12-16';
    // Johannesburg is already on the next calendar day while UTC is still on the 13th.
    const explainForDeviceDay = () => POST(new Request('https://qa.test/api/command/actions', {
      method: 'POST', body: JSON.stringify({ message: whyLead, workspaceId: 'qa-workspace', calendarDate: today }),
    }));
    db.listLeadRows.mockResolvedValue([{...lead,status:'NEW'}]);
    db.listInboundLeadReplies.mockResolvedValue([]);
    db.listOpenLeadFollowUps.mockResolvedValueOnce([future,'2026-02-30',today]);
    const due = await (await explainForDeviceDay()).json();
    expect(due).toMatchObject({priority:'FOLLOW_UP_DUE',touched:[],message:expect.stringContaining('An open calendar follow-up is due today')});
    expect(db.listOpenLeadFollowUps).toHaveBeenCalledExactlyOnceWith('qa-workspace',lead.id);
    expect(db.listInboundLeadReplies).not.toHaveBeenCalled();
    db.listOpenLeadFollowUps.mockResolvedValueOnce([future]);
    const moved = await (await explainForDeviceDay()).json();
    expect(moved).toMatchObject({priority:'RESEARCH',touched:[],message:expect.stringContaining('Earliest open calendar follow-up: '+future)});
    expect(db.writeLeadRow).not.toHaveBeenCalled();
  } finally {
    vi.useRealTimers();
  }
});

it.each(['listOpenLeadFollowUps','listInboundLeadReplies'] as const)(
  'reports unavailable rather than guessing if %s cannot finish',
  async read => {
    db.getWorkspaceMembership.mockResolvedValue({role:'VIEWER'});
    db.listLeadRows.mockResolvedValue([{...lead,status:'NEW'}]);
    db[read].mockRejectedValueOnce(new Error('private fixture: evidence budget exhausted'));
    const result = await ask(whyLead);
    expect(result.status).toBe(502);
    expect(await result.json()).toEqual({
      message:'MOSES could not read the current priority. Nothing was changed.',
    });
    expect(db[read]).toHaveBeenCalledExactlyOnceWith('qa-workspace',lead.id);
    if (read === 'listOpenLeadFollowUps') expect(db.listInboundLeadReplies).not.toHaveBeenCalled();
    for (const write of [db.commandLeadNextAction,db.writeLeadRow,db.writeProject,db.insertCommandFollowUp]) {
      expect(write).not.toHaveBeenCalled();
    }
  },
);

it('keeps “on” inside a quoted lead name instead of starting the date there', async () => {
  db.listRecords.mockResolvedValueOnce([{...lead,business:'Fictional Tools on Main'}]);
  const result = await ask('Create an internal follow-up for “Fictional Tools on Main” on 18 December 2026 titled “Check the brief”');
  expect(result.status).toBe(200);
  expect(db.insertCommandFollowUp.mock.calls[0]?.[1]).toMatchObject({
    leadId:lead.id, business:'Fictional Tools on Main', dueDate:'2026-12-18', title:'Check the brief',
  });
});

it('does not schedule when a quoted lead name is unclosed or the date is invalid', async () => {
  await ask('Create an internal follow-up for “Fictional Tools on Main on 18 December 2026 titled Check the brief');
  await ask('Create an internal follow-up for “Fictional Tools on Main” on 30 February 2026 titled Check the brief');
  expect(db.insertCommandFollowUp).not.toHaveBeenCalled();
});

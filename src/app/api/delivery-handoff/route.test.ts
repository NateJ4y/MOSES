import { NextRequest } from 'next/server';
import { beforeEach, expect, it, vi } from 'vitest';
const db = vi.hoisted(() => ({
  dbConfigured: true, getAuthenticatedUser: vi.fn(), getWorkspaceMembership: vi.fn(),
  isSameOriginRequest: vi.fn(), dbRequest: vi.fn(), prepareDeliveryHandoff: vi.fn(),
  readDeliveryRecord: vi.fn(), resolveWorkspaceForUser: vi.fn(), WorkspaceAuthorizationError: class extends Error {},
}));
vi.mock('@/lib/db/server', () => db);
import { GET, POST } from './route';

const base = 'https://qa.example.test/api/delivery-handoff';
const lead = { id: 'lead-paid', business: 'Fictional River Works', potentialService: 'Website plus bookings', status: 'WON', paymentVerificationStatus: 'VERIFIED' };
const chosen = { id: 'profile-right', businessName: 'Fictional River Works' };
const input = { workspaceId: 'qa-workspace', leadId: lead.id, profileId: chosen.id, profileName: chosen.businessName, confirmed: true };
const post = (body: unknown = input) => POST(new NextRequest(base,{ method:'POST', body:JSON.stringify(body) }));

beforeEach(() => {
  vi.resetAllMocks();
  db.getAuthenticatedUser.mockResolvedValue({ id:'qa-actor', user_metadata:{ moses_name:'QA Delivery Owner' } });
  db.getWorkspaceMembership.mockResolvedValue({ role:'OWNER' });
  db.resolveWorkspaceForUser.mockResolvedValue('qa-workspace');
  db.isSameOriginRequest.mockReturnValue(true);
  db.readDeliveryRecord.mockImplementation(async (_c: string, _w: string, id: string) => id === lead.id ? lead : id === chosen.id ? chosen : null);
  db.dbRequest.mockResolvedValue([{ record_key: chosen.id, data: chosen }, { record_key: 'profile-similar', data: { id:'profile-similar', businessName:chosen.businessName, privateNotes:'not sent to the picker' } }]);
  db.prepareDeliveryHandoff.mockImplementation(async (_w,_a,_l,_p,project) => ({ state:'created', project }));
});

it('previews only matching workspace profiles and names the confirmer without writing', async () => {
  const response = await GET(new NextRequest(base + '?leadId=' + lead.id));
  expect(response.status).toBe(200);
  expect(await response.json()).toEqual({ workspaceId:'qa-workspace', leadName:lead.business, ownerName:'QA Delivery Owner', nextCursor:null, profiles:[
    { id:chosen.id, name:chosen.businessName }, { id:'profile-similar', name:chosen.businessName },
  ] });
  expect(db.dbRequest).toHaveBeenCalledExactlyOnceWith(expect.stringContaining('workspace_id=eq.qa-workspace'), expect.objectContaining({ method:'GET' }));
  expect(db.prepareDeliveryHandoff).not.toHaveBeenCalled();
});

it('uses exact persisted lead/profile IDs and only the authenticated owner', async () => {
  const response = await post({ ...input, actorId:'other-person', paymentVerificationStatus:'AWAITING_PAYMENT' });
  expect(response.status).toBe(200);
  expect(db.prepareDeliveryHandoff).toHaveBeenCalledWith('qa-workspace','qa-actor',lead.id,chosen.id,
    expect.objectContaining({ clientProfileId:chosen.id, sourceLeadId:lead.id, serviceName:'Client delivery', deadline:'NOT SET', tasks:[
      expect.objectContaining({ ownerId:'qa-actor', ownerName:'QA Delivery Owner', title:'Confirm scope and agree kickoff' }),
    ] }));
  expect(JSON.stringify(db.prepareDeliveryHandoff.mock.calls[0][4])).not.toContain(lead.potentialService);
  db.prepareDeliveryHandoff.mockImplementation(async (_w,_a,_l,_p,project) => ({ state:'existing', project }));
  expect(await (await post()).json()).toEqual({ projectId: expect.stringMatching(/^skeem-handoff-/), existing:true, clientProfileId:chosen.id, clientName:chosen.businessName });
});

it('does not write without confirmation, current eligibility, matching workspace and active admin access', async () => {
  expect((await post({ ...input, confirmed:false })).status).toBe(400);
  expect((await post({ ...input, workspaceId:'other' })).status).toBe(409);
  expect((await post({ ...input, profileName:'Renamed client' })).status).toBe(409);
  db.readDeliveryRecord.mockResolvedValueOnce({ ...lead, paymentVerificationStatus:'AWAITING_PAYMENT' });
  expect((await post()).status).toBe(409);
  db.getWorkspaceMembership.mockResolvedValue({ role:'MEMBER' });
  expect((await post()).status).toBe(403);
  expect(db.prepareDeliveryHandoff).not.toHaveBeenCalled();
});

it('reports an existing different profile without changing the client link', async () => {
  db.prepareDeliveryHandoff.mockResolvedValue({ state:'already_linked' });
  const response = await post();
  expect(response.status).toBe(409);
  expect(await response.json()).toMatchObject({ error: expect.stringContaining('different client profile') });
});

const preview = (params: Record<string, string> = {}) => GET(new NextRequest(
  base + '?' + new URLSearchParams({leadId:lead.id,...params}),
));

  it('pages past archived records and keeps the read inside the active workspace', async () => {
    const archived = Array.from({length:50}, (_,i) => {
      const id = 'client-' + String(i).padStart(3,'0');
      return {record_key:id,data:{id,archivedAt:'2026-01-01',businessName:'Archived'}};
    });
    const older = {record_key:'client-050',data:{id:'client-050',businessName:'Older active profile'}};
    db.dbRequest.mockResolvedValueOnce([...archived,older]).mockResolvedValueOnce([older]);
    const first = await preview();
    expect(first.status).toBe(200);
    expect(await first.json()).toMatchObject({profiles:[],nextCursor:'client-049'});
    const second = await preview({cursor:'client-049',workspaceId:'qa-workspace'});
    expect(second.status).toBe(200);
    expect(await second.json()).toMatchObject({profiles:[{id:'client-050',name:'Older active profile'}],nextCursor:null});
    const [request, options] = db.dbRequest.mock.calls[1];
    const query = new URLSearchParams(request.split('?')[1]);
    expect(query.get('collection')).toBe('eq.client_dna');
    expect(query.get('workspace_id')).toBe('eq.qa-workspace');
    expect(query.get('record_key')).toBe('gt.client-049');
    expect(query.get('limit')).toBe('51');
    expect(options.method).toBe('GET');
    expect(db.prepareDeliveryHandoff).not.toHaveBeenCalled();
  });

  it('refuses to continue a preview after the owner switches workspaces', async () => {
    db.resolveWorkspaceForUser.mockResolvedValue('other-qa-workspace');
    const response = await preview({cursor:'client-049',workspaceId:'qa-workspace'});
    expect(response.status).toBe(409);
    expect(db.dbRequest).not.toHaveBeenCalled();
  });

  it('does not load profiles for a lead whose payment is not verified', async () => {
    db.readDeliveryRecord.mockResolvedValue({status:'WON',paymentVerificationStatus:'AWAITING_PAYMENT'});
    expect((await preview()).status).toBe(409);
    expect(db.dbRequest).not.toHaveBeenCalled();
  });


it('reports the saved client identity, not the currently previewed name, on replay', async () => {
  db.prepareDeliveryHandoff.mockImplementation(async (_w,_a,_l,_p,project) => ({ state:'existing', project:{...project, client:'Historic saved client name'} }));
  expect(await (await post()).json()).toMatchObject({ existing:true, clientProfileId:chosen.id, clientName:'Historic saved client name' });
});

it('does not confirm an incomplete or mismatched handoff receipt', async () => {
  for (const patch of [{clientProfileId:'profile-other'},{sourceLeadId:'lead-other'},{client:''},{client:null}]) {
    db.prepareDeliveryHandoff.mockImplementation(async (_w,_a,_l,_p,project) => ({state:'created',project:{...project,...patch}}));
    const response = await post();
    expect(response.status).toBe(503);
    expect(await response.json()).not.toHaveProperty('projectId');
  }
});

it('an archived selected profile cannot be used to create a project', async () => {
  db.readDeliveryRecord.mockResolvedValueOnce(lead).mockResolvedValueOnce({...chosen,archivedAt:'2026-12-24'});
  expect((await post()).status).toBe(409);
  expect(db.prepareDeliveryHandoff).not.toHaveBeenCalled();
});

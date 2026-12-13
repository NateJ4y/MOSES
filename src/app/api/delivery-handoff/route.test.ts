import { NextRequest } from 'next/server';
import { beforeEach, expect, it, vi } from 'vitest';
const db = vi.hoisted(() => ({
  dbConfigured: true, getAuthenticatedUser: vi.fn(), getWorkspaceMembership: vi.fn(),
  isSameOriginRequest: vi.fn(), listRecords: vi.fn(), prepareDeliveryHandoff: vi.fn(),
  readDeliveryRecord: vi.fn(), resolveWorkspaceForUser: vi.fn(), WorkspaceAuthorizationError: class extends Error {},
}));
vi.mock('@/lib/db/server', () => db);
import { GET, POST } from './route';

const base = 'https://qa.example.test/api/delivery-handoff';
const lead = { id: 'lead-paid', business: 'Fictional River Works', potentialService: 'Quote site', status: 'WON', paymentVerificationStatus: 'VERIFIED' };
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
  db.listRecords.mockResolvedValue([chosen, { id:'profile-similar', businessName:chosen.businessName, privateNotes:'not sent to the picker' }]);
  db.prepareDeliveryHandoff.mockImplementation(async (_w,_a,_l,_p,project) => ({ state:'created', project }));
});

it('previews only matching workspace profiles and names the confirmer without writing', async () => {
  const response = await GET(new NextRequest(base + '?leadId=' + lead.id));
  expect(response.status).toBe(200);
  expect(await response.json()).toEqual({ workspaceId:'qa-workspace', leadName:lead.business, ownerName:'QA Delivery Owner', profiles:[
    { id:chosen.id, name:chosen.businessName }, { id:'profile-similar', name:chosen.businessName },
  ] });
  expect(db.listRecords).toHaveBeenCalledExactlyOnceWith('client_dna', 'qa-workspace', 250);
  expect(db.prepareDeliveryHandoff).not.toHaveBeenCalled();
});

it('uses exact persisted lead/profile IDs and only the authenticated owner', async () => {
  const response = await post({ ...input, actorId:'other-person', paymentVerificationStatus:'AWAITING_PAYMENT' });
  expect(response.status).toBe(200);
  expect(db.prepareDeliveryHandoff).toHaveBeenCalledWith('qa-workspace','qa-actor',lead.id,chosen.id,
    expect.objectContaining({ clientProfileId:chosen.id, sourceLeadId:lead.id, deadline:'NOT SET', tasks:[
      expect.objectContaining({ ownerId:'qa-actor', ownerName:'QA Delivery Owner', title:'Confirm scope and agree kickoff' }),
    ] }));
  db.prepareDeliveryHandoff.mockImplementation(async (_w,_a,_l,_p,project) => ({ state:'existing', project }));
  expect(await (await post()).json()).toEqual({ projectId: expect.stringMatching(/^skeem-handoff-/), existing:true });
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

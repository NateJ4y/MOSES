import { expect, it } from 'vitest';
import { buildMosesContext } from '../ai/context';
import { buildDeliveryHandoff, KICKOFF_TASK_TITLE } from './delivery-handoff';

const input = {
  workspaceId: 'qa-workspace-a',
  owner: { id: 'qa-owner', name: 'QA Delivery Owner' },
  lead: { id: 'lead-faux-maple', business: 'Maple Web Studio', potentialService: 'Website plus bookings and payment integration', status: 'WON', paymentVerificationStatus: 'VERIFIED' },
  client: { id: 'profile-faux-maple-correct', businessName: 'Maple Web Studio' },
} as const;

it('links the exact selected client and makes one owned, undated task on the project', () => {
  const r = buildDeliveryHandoff(input);
  expect(r).toMatchObject({
    ok: true,
    project: {
      sourceLeadId: input.lead.id, clientProfileId: input.client.id, client: input.client.businessName,
      serviceName: 'Client delivery', deadline: 'NOT SET', tasks: [{ title: KICKOFF_TASK_TITLE, ownerId: input.owner.id, ownerName: input.owner.name, completed: false }],
    },
  });
  if (r.ok === false) throw new Error(r.reason);
  expect(r.project.tasks).toHaveLength(1);
  expect(r.project.notes).toContain('Scope and kickoff are not confirmed');
  expect(JSON.stringify(r.project)).not.toContain(input.lead.potentialService);
  expect(r.project.tasks[0]).not.toHaveProperty('dueDate');
  expect(r.project).not.toHaveProperty('capacityImpact');
  expect(r.project).not.toHaveProperty('monthlyRetainer');
});

it('blocks unpaid, not-yet-won or archived leads and does not guess the client', () => {
  expect(buildDeliveryHandoff({ ...input, lead: { ...input.lead, paymentVerificationStatus: 'AWAITING_PAYMENT' } }).ok).toBe(false);
  expect(buildDeliveryHandoff({ ...input, lead: { ...input.lead, status: 'PROPOSAL' } }).ok).toBe(false);
  expect(buildDeliveryHandoff({ ...input, lead: { ...input.lead, archivedAt: '2026-12-13T08:00:00Z' } }).ok).toBe(false);
  expect(buildDeliveryHandoff({ ...input, client: null }).ok).toBe(false);
  expect(buildDeliveryHandoff({ ...input, owner: { id: '', name: '' } }).ok).toBe(false);
});

it('retries use one project key per workspace and lead, irrespective of names', () => {
  const key = (args: Parameters<typeof buildDeliveryHandoff>[0]) => {
    const result = buildDeliveryHandoff(args);
    if (result.ok === false) throw new Error(result.reason);
    return result.project.id;
  };
  expect(key(input)).toBe(key({ ...input, client: { id: 'similar-name-profile', businessName: 'Maple Web Studio LLC' } }));
  expect(key(input)).not.toBe(key({ ...input, lead: { ...input.lead, id: 'similar-name-lead' } }));
  expect(key(input)).not.toBe(key({ ...input, workspaceId: 'qa-workspace-b' }));
});

it('keeps the source links and owned action intact in Command context', () => {
  const result = buildDeliveryHandoff(input);
  if (result.ok === false) throw new Error(result.reason);
  const context = buildMosesContext({
    activeSection: 'DIGITAL_OPERATIONS',
    collections: { projects: { records: [result.project] } },
  });
  expect(context.collections.projects.records).toEqual([expect.objectContaining({
    sourceLeadId: input.lead.id, clientProfileId: input.client.id, deadline: 'NOT SET',
    serviceName: 'Client delivery', notes: expect.stringContaining('Scope and kickoff are not confirmed'),
    tasks: [expect.objectContaining({ ownerName: input.owner.name, title: KICKOFF_TASK_TITLE })],
    _mosesContext: expect.objectContaining({ recordId: result.project.id }),
  })]);
  expect(JSON.stringify(context.collections.projects.records)).not.toContain(input.lead.potentialService);
});

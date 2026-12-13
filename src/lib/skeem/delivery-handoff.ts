import { createHash } from 'node:crypto';
import type { ClientDNA, DigitalOpsProject, Lead } from '../../types';

type HandoffLead = Pick<Lead, 'id' | 'archivedAt' | 'status' | 'paymentVerificationStatus' | 'business' | 'potentialService'>;
type HandoffClient = Pick<ClientDNA, 'id' | 'businessName'>;
type KickoffTask = DigitalOpsProject['tasks'][number] & { ownerId: string; ownerName: string };
export type DeliveryHandoffProject = Omit<DigitalOpsProject, 'tasks' | 'capacityImpact'> & {
  sourceLeadId: string;
  clientProfileId: string;
  tasks: [KickoffTask];
};

export const KICKOFF_TASK_TITLE = 'Confirm scope and agree kickoff';

export function buildDeliveryHandoff(args: {
  workspaceId: string;
  owner: { id: string; name: string };
  lead: HandoffLead;
  // Callers must load the exact selected profile in the authenticated workspace.
  client: HandoffClient | null;
}): { ok: true; project: DeliveryHandoffProject } | { ok: false; reason: string } {
  const { workspaceId, owner, lead, client } = args;
  if (lead.archivedAt || lead.status !== 'WON' || lead.paymentVerificationStatus !== 'VERIFIED') {
    return { ok: false, reason: 'Mark the active lead Won after verifying payment before preparing delivery.' };
  }
  if (!client?.id || typeof client.businessName !== 'string' || !client.businessName.trim()) {
    return { ok: false, reason: 'Choose an existing client profile in this workspace.' };
  }
  if (!workspaceId || !lead.id || !owner.id || !owner.name.trim()) {
    return { ok: false, reason: 'Choose an active delivery owner before preparing delivery.' };
  }
  const key = createHash('sha256').update(JSON.stringify([workspaceId, lead.id])).digest('hex');
  return {
    ok: true,
    project: {
      id: 'skeem-handoff-' + key,
      sourceLeadId: lead.id,
      clientProfileId: client.id,
      client: client.businessName.trim(),
      serviceName: (typeof lead.potentialService === 'string' ? lead.potentialService.trim() : '') || 'Client delivery',
      serviceCategory: 'CLIENT_PROJECTS',
      status: 'DISCOVERY',
      progress: 0,
      deadline: 'NOT SET',
      tasks: [{ id: 'kickoff-' + key, title: KICKOFF_TASK_TITLE, completed: false, ownerId: owner.id, ownerName: owner.name.trim() }],
      assetsCount: 0,
      notes: 'Created from a won SKEEM lead with recorded payment verification. Confirm scope and kickoff before starting delivery.',
      nextAction: KICKOFF_TASK_TITLE,
    },
  };
}

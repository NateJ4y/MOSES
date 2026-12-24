import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { expect, it, vi } from 'vitest';
import { OutreachView } from '../views/OutreachView';
import { ClientDNAView } from '../views/ClientDNAView';
import type { ClientDNA, DigitalOpsProject, Lead } from '../../types';
import { PLAN_DELIVERY } from '../../lib/workspace/delivery-flow';

const lead: Lead = {
  id:'lead-exact',business:'Fictional Maple',status:'WON',paymentVerificationStatus:'VERIFIED',
  industry:'Design',location:'QA only',website:'',social:'',problem:'No request tracking',
  potentialService:'Quote system',leadScore:0,scoreTier:'UNSCORED',estimatedValue:0,nextAction:'',
  lastContact:'',followUpDate:'',scoreExplanation:'',signals:[],
};
const profile: ClientDNA = {
  id:'profile-exact',clientId:'',businessName:'Fictional Maple',position:'',usp:'',targetAudience:'',
  brandVoice:'',visualSystem:'',goals:'',offers:'',proof:'',constraints:'',notes:'',updatedAt:'2026-12-13',
};
const project: DigitalOpsProject = {
  id:'skeem-handoff-qa',sourceLeadId:lead.id,clientProfileId:profile.id,client:profile.businessName,
  serviceName:'Confirmed quote project',serviceCategory:'CLIENT_PROJECTS',status:'DISCOVERY',progress:0,
  deadline:'NOT SET',assetsCount:0,notes:'',nextAction:PLAN_DELIVERY,
  tasks:[{id:'kickoff-qa',title:'Confirm scope and agree kickoff',completed:true,ownerName:'QA Delivery Owner'}],
};
it('shows the same saved delivery update on the linked lead and profile, not a similar name', () => {
  const open=vi.fn(async () => {});
  const outreach=renderToStaticMarkup(<OutreachView leads={[lead]} outreach={[]} activities={[]} canPersist
    onUpdateLead={vi.fn()} onSaveOutreach={vi.fn()} onSaveActivity={vi.fn()}
    deliveryProjects={[project]} onOpenDeliveryProject={open} />);
  const client=renderToStaticMarkup(<ClientDNAView records={[profile,{...profile,id:'wrong-profile'}]} deliveryProjects={[project]}
    onSave={vi.fn(async () => true)} onOpenDeliveryProject={open} />);
  for(const page of [outreach,client]){
    expect(page).toContain('Confirmed quote project');
    expect(page).toContain('Linked client:');
    expect(page).toContain('(profile-exact)');
    expect(page).not.toContain('(wrong-profile)');
    expect(page).toContain('Kickoff checklist complete');
    expect(page).toContain('QA Delivery Owner');
    expect(page).toContain(PLAN_DELIVERY);
    expect(page.match(/Linked delivery project/g)).toHaveLength(2); // ARIA label and visible heading, once each.
  }
  expect(outreach).not.toContain('Prepare delivery handoff');
});

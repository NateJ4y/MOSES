import { expect, it } from 'vitest';
import type { DigitalOpsProject } from '../../types';
import { applyDeliveryFlow, linkedDeliveryProjects, PLAN_DELIVERY } from './delivery-flow';

const project: DigitalOpsProject = {
  id:'skeem-handoff-fictional', client:'Fictional Maple', clientProfileId:'profile-exact', sourceLeadId:'lead-exact',
  serviceName:'Quote site', serviceCategory:'CLIENT_PROJECTS', status:'DISCOVERY', progress:0,
  deadline:'NOT SET', assetsCount:0, notes:'', nextAction:'Confirm scope and agree kickoff',
  tasks:[{id:'kickoff-fictional',title:'Confirm scope and agree kickoff',completed:false,ownerId:'qa-owner',ownerName:'QA Owner'}],
};
const checked = () => ({ ...project, progress:100, tasks:[{...project.tasks[0], completed:true}] });
it('creates an owned internal milestone once, with no invented date or delivery status', () => {
  const planned = applyDeliveryFlow(project, checked());
  expect(planned).toMatchObject({
    status:'DISCOVERY', progress:0, deadline:'NOT SET', nextAction:PLAN_DELIVERY,
    tasks:[{completed:true}, {id:'first-milestone-fictional',title:PLAN_DELIVERY,completed:false,ownerId:'qa-owner',ownerName:'QA Owner'}],
  });
  expect(planned.tasks[1]).not.toHaveProperty('dueDate');
  expect(applyDeliveryFlow(planned, planned).tasks).toHaveLength(2);
  const reopened = applyDeliveryFlow(planned, {...planned,tasks:[{...planned.tasks[0],completed:false},planned.tasks[1]]});
  expect(reopened.nextAction).toBe(project.nextAction);
  expect(applyDeliveryFlow(reopened, {...reopened,tasks:planned.tasks}).tasks).toHaveLength(2);
});
it('keeps manually set next actions and ignores ordinary and archived projects', () => {
  expect(applyDeliveryFlow(project, {...checked(),nextAction:'Check accessibility test brief'}).nextAction).toBe('Check accessibility test brief');
  expect(applyDeliveryFlow({...project,sourceLeadId:undefined}, checked()).tasks).toHaveLength(1);
  expect(applyDeliveryFlow(project, {...checked(),archivedAt:'2026-12-13T11:00:00Z'}).tasks).toHaveLength(1);
});
it('links exact records across modules, never similarly named prospects or clients', () => {
  const wrong = {...project,id:'similar-project',sourceLeadId:'another-lead',clientProfileId:'another-profile'};
  const archived = {...project,id:'archived-match',archivedAt:'2026-12-13T11:00:00Z'};
  const all = [wrong,archived,project];
  expect(linkedDeliveryProjects(all,'sourceLeadId','lead-exact').map(p=>p.id)).toEqual([project.id,archived.id]);
  expect(linkedDeliveryProjects([wrong,project],'clientProfileId','profile-exact')).toEqual([project]);
  expect(linkedDeliveryProjects(all,'clientProfileId','Fictional Maple')).toEqual([]);
});

it('moves from planning to review without creating a date or starting the project', () => {
  const planned = applyDeliveryFlow(project, checked());
  const reviewed = applyDeliveryFlow(planned, {...planned,tasks:[planned.tasks[0], {...planned.tasks[1],completed:true}]});
  expect(reviewed).toMatchObject({ nextAction: 'Review the delivery plan', status:'DISCOVERY', deadline:'NOT SET' });
  expect(reviewed.tasks).toHaveLength(2);
});

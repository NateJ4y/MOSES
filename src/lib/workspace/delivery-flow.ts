import type { DigitalOpsProject } from '../../types';

export const PLAN_DELIVERY = 'Plan the first delivery milestone';
const KICKOFF = 'Confirm scope and agree kickoff';
const REVIEW_PLAN = 'Review the delivery plan';
const kickoffTask = (project: DigitalOpsProject) => project.tasks?.find(task => task.id.startsWith('kickoff-'));
const milestoneId = (id: string) => id.replace(/^kickoff-/, 'first-milestone-');

export function isManagedDeliveryTask(id: string) {
  return id.startsWith('kickoff-') || id.startsWith('first-milestone-');
}

// Runs on a confirmed project update, under the original version check.
export function applyDeliveryFlow(previous: DigitalOpsProject, next: DigitalOpsProject): DigitalOpsProject {
  if (!previous.sourceLeadId || !previous.clientProfileId || next.archivedAt) return next;
  const before = kickoffTask(previous);
  const after = kickoffTask(next);
  if (!before || !after) return next;
  const firstMilestone = milestoneId(before.id);
  const previousPlan = previous.tasks.find(task => task.id === firstMilestone);
  const currentPlan = next.tasks.find(task => task.id === firstMilestone);
  if (before.completed === after.completed) {
    if (!after.completed || !previousPlan || !currentPlan || previousPlan.completed === currentPlan.completed) return next;
    const nextAction = next.nextAction === PLAN_DELIVERY && currentPlan.completed
      ? REVIEW_PLAN
      : next.nextAction === REVIEW_PLAN && !currentPlan.completed ? PLAN_DELIVERY : next.nextAction;
    return { ...next, nextAction, progress: previous.progress };
  }
  const nextAction = next.nextAction === KICKOFF && after.completed
    ? currentPlan?.completed ? REVIEW_PLAN : PLAN_DELIVERY
    : [PLAN_DELIVERY, REVIEW_PLAN].includes(next.nextAction) && !after.completed ? KICKOFF : next.nextAction;
  if (!after.completed || currentPlan) return { ...next, nextAction, progress: previous.progress };
  return {
    ...next, nextAction, progress: previous.progress,
    tasks: [...next.tasks, {
      id: firstMilestone, title: PLAN_DELIVERY, completed: false,
      ownerId: before.ownerId, ownerName: before.ownerName,
    }],
  };
}

// Join only saved links from the already-authorized workspace. Never guess by name.
export function linkedDeliveryProjects(projects: DigitalOpsProject[], key: 'sourceLeadId' | 'clientProfileId', id: string) {
  return projects.filter(project => project[key] === id && Boolean(project.sourceLeadId && project.clientProfileId))
    .sort((a, b) => Number(Boolean(a.archivedAt)) - Number(Boolean(b.archivedAt)));
}

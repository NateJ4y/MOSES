type OutreachWriteCollection = 'outreach' | 'activities';
export type OutreachWriteFailures = Partial<Record<OutreachWriteCollection, string>>;

export function updateOutreachWriteFailure(
  current: OutreachWriteFailures,
  collection: OutreachWriteCollection,
  failure: string | null,
): OutreachWriteFailures {
  if (failure !== null) return { ...current, [collection]: failure };
  if (!(collection in current)) return current;
  const next = { ...current };
  delete next[collection];
  return next;
}

export function outreachWriteFailureSummary(
  failures: OutreachWriteFailures,
  leadFailure: string | null = null,
): string | null {
  return [
    leadFailure && `Lead: ${leadFailure}`,
    failures.outreach && `Outreach history: ${failures.outreach}`,
    failures.activities && `Activity log: ${failures.activities}`,
  ].filter(Boolean).join(' • ') || null;
}

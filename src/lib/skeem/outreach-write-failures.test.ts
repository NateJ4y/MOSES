import { describe, expect, it } from 'vitest';
import { outreachWriteFailureSummary, updateOutreachWriteFailure } from './outreach-write-failures';

describe('outreach write failures', () => {
  it.each([
    ['outreach', 'activities', 'Outreach history'],
    ['activities', 'outreach', 'Activity log'],
  ] as const)('keeps a %s failure when %s succeeds', (failed, succeeded, label) => {
    const failure = updateOutreachWriteFailure({}, failed, 'Write not confirmed.');
    const afterOtherSuccess = updateOutreachWriteFailure(failure, succeeded, null);
    expect(outreachWriteFailureSummary(afterOtherSuccess)).toBe(`${label}: Write not confirmed.`);
    expect(outreachWriteFailureSummary(updateOutreachWriteFailure(afterOtherSuccess, failed, null))).toBeNull();
  });

  it('shows all simultaneous failures and clears only the matching retry', () => {
    const outreach = updateOutreachWriteFailure({}, 'outreach', 'Offline.');
    const both = updateOutreachWriteFailure(outreach, 'activities', 'Timed out.');
    expect(outreachWriteFailureSummary(both, 'Conflict.')).toBe(
      'Lead: Conflict. • Outreach history: Offline. • Activity log: Timed out.',
    );
    expect(outreachWriteFailureSummary(updateOutreachWriteFailure(both, 'outreach', null))).toBe('Activity log: Timed out.');
    expect(outreachWriteFailureSummary(outreach)).toBe('Outreach history: Offline.');
  });
});

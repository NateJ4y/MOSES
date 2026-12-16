import { expect, it } from 'vitest';
import { buildAssistPrompt } from './skeem-assist';
import { addCountingDays, sastDateKey, type OutreachRecord } from '../skeem';

const lead = { id: 'qa', business: 'Fictional workshop' };
const request = { message: 'Review the next step', channel: 'EMAIL', tone: 'NATURAL' } as const;
it.each([
  ['2026-12-19T21:59:00Z', 'Saturday 2026-12-19'],
  ['2026-12-19T22:01:00Z', 'Sunday 2026-12-20'],
  ['2026-12-31T22:01:00Z', 'Friday 2027-01-01'],
])('uses one South African calendar date for the coach at %s', (iso, expected) => {
  const { prompt } = buildAssistPrompt({ lead, request, outreach: [], activities: [], now: Date.parse(iso) });
  expect(prompt.split('\n')[0]).toContain(expected);
});
it('projects a cadence instant to its local date and skips Sunday', () => {
  const firstSent = '2026-12-18T22:30:00Z'; // Saturday 00:30 local
  const oneDay = addCountingDays(firstSent, 1);
  expect(sastDateKey(oneDay)).toBe('2026-12-21');
  expect(new Date(oneDay).toISOString()).toBe('2026-12-20T22:30:00.000Z');
  expect(sastDateKey('2026-12-21')).toBe('2026-12-21');
  const outreach: OutreachRecord[] = [{
    id: 'o1', leadId: lead.id, stage: 'OPENING', channel: 'EMAIL', sequence: 'COLD',
    direction: 'OUTBOUND', content: 'Test only', status: 'SENT', createdAt: firstSent, sentAt: firstSent,
  }];
  const { prompt, cold } = buildAssistPrompt({ lead, request, outreach, activities: [], now: Date.parse(firstSent) });
  expect(prompt).toContain('due: 2026-12-23; due now: false');
  expect(cold.dueAt).toBe('2026-12-22T22:30:00.000Z');
});

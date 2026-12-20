import { describe, expect, it } from 'vitest';
import type { Lead, OutreachRecord } from '../types';
import { buildLeadPriorities, compareLeadPriority, followUpDateState, hasRecordedText, isActionable } from './lead-priority';

const today = '2026-12-13';
type PriorityLead = Parameters<typeof buildLeadPriorities>[0][number];
const lead = (id: string, fields: Partial<Lead> = {}): PriorityLead => ({
  id, status: 'NEW', problem: '', nextAction: '', followUpDate: '', ...fields,
});
const record = (leadId: string, fields: Partial<OutreachRecord> = {}) => ({
  leadId, direction: 'INBOUND' as const, status: 'RECEIVED' as const, content: 'Tell me more',
  createdAt: '2026-12-12T10:00:00Z', ...fields
});

describe('MOSES lead priority', () => {
  it('does not confuse documentation, an invented amount, a self-assigned stage, or a draft for buying intent', () => {
    const documented = lead('a', { email: 'qa@example.test', website: 'https://example.test', estimatedValue: 90000, status: 'PROPOSAL', scoreTier: 'HOT', leadScore: 100, problem: 'Unconfirmed hypothesis' });
    const priorities = buildLeadPriorities([documented], [record('a', { direction: 'OUTBOUND', status: 'DRAFT' })], today);
    expect(priorities.get('a')?.bucket).toBe('RESEARCH');
    expect(isActionable(priorities.get('a'))).toBe(false);
  });
  it('prioritizes reviewed need and real recent inbound without relying on CRM stage counts', () => {
    const rows = buildLeadPriorities([
      lead('confirmed', { problemVerified: true, problem: 'Quote requests missed after hours.' }),
      lead('placeholder', { problemVerified: true, problem: 'Research required' }),
      lead('engaged'), lead('stale'), lead('wrong'), lead('future')
    ], [record('engaged'), record('stale', { createdAt: '2026-08-12T10:00:00Z' }), record('wrong', { direction: 'OUTBOUND', status: 'SENT' }), record('future', { createdAt: '2027-01-12T10:00:00Z' })], today);
    expect(rows.get('confirmed')?.bucket).toBe('QUALIFIED');
    expect(rows.get('placeholder')?.bucket).toBe('RESEARCH');
    expect(rows.get('engaged')?.bucket).toBe('ENGAGED');
    expect(rows.get('stale')?.bucket).toBe('RESEARCH');
    expect(rows.get('wrong')?.bucket).toBe('RESEARCH');
    expect(rows.get('future')?.bucket).toBe('RESEARCH');
  });
  it('ranks due before engaged and the earliest due task first', () => {
    const rows = buildLeadPriorities([lead('due', { followUpDate: today }), lead('stale', { followUpDate: '2026-12-11' }), lead('reply')], [record('reply')], today);
    expect(rows.get('due')?.due).toBe('due');
    expect(rows.get('stale')?.due).toBe('overdue');
    expect(compareLeadPriority(rows.get('stale'), rows.get('due'))).toBeLessThan(0);
    expect(compareLeadPriority(rows.get('due'), rows.get('reply'))).toBeLessThan(0);
  });
  it('never recommends outreach for opt-outs, do-not-contact notes, declined, closed or archived leads', () => {
    const leads = [lead('opt', { contactRestriction: 'OPT_OUT' }), lead('note', { notes: 'Do not contact. QA no send.' }), lead('won', { status: 'WON' }), lead('lost', { status: 'LOST' }), lead('declined', { proposalStatus: 'DECLINED' }), lead('archived', { archivedAt: '2026-12-12' })];
    const rows = buildLeadPriorities(leads.map(l => ({ ...l, followUpDate: today })), leads.map(l => record(l.id)), today);
    expect([...rows.values()].map(row => row.bucket)).toEqual(['DO_NOT_CONTACT', 'DO_NOT_CONTACT', 'CLOSED', 'CLOSED', 'CLOSED', 'ARCHIVED']);
    expect([...rows.values()].some(isActionable)).toBe(false);
  });
  it('does not parse invalid calendar dates or unanchored legacy labels as due', () => {
    expect(followUpDateState('2026-02-30', today)).toBe('unknown');
    expect(followUpDateState('Today', today)).toBe('unknown');
    expect(followUpDateState('2026-12-14', today)).toBe('scheduled');
    expect(hasRecordedText('Research required')).toBe(false);
  });
});

it('ignores malformed reply content and keeps legacy opt-outs out of the action queue', () => {
  const rows = buildLeadPriorities([
    lead('malformed'),
    lead('legacy', { contactRestriction: 'DO_NOT_CONTACT' as Lead['contactRestriction'], followUpDate:today }),
  ], [
    record('malformed', { content: 42 as unknown as string }),
    record('legacy'),
  ], today);
  expect(rows.get('malformed')?.bucket).toBe('RESEARCH');
  expect(rows.get('legacy')?.bucket).toBe('DO_NOT_CONTACT');
});

it('keeps a separately saved outreach date distinct from a calendar task', () => {
  const rows = buildLeadPriorities(
    [lead('calendar'), lead('plan', { followUpDate: '2026-12-11' }), lead('stop', { contactRestriction:'OPT_OUT' })],
    [], today, new Map([['calendar',today],['plan','2026-12-15'],['stop',today]]),
  );
  expect(rows.get('calendar')).toMatchObject({bucket:'FOLLOW_UP_DUE',reason:expect.stringContaining('An open calendar follow-up')});
  expect(rows.get('plan')).toMatchObject({bucket:'FOLLOW_UP_DUE',reason:expect.stringContaining('The follow-up date saved on this lead')});
  expect(rows.get('stop')?.bucket).toBe('DO_NOT_CONTACT');
});

it('keeps a do-not-contact next action out of the queue despite an inbound reply and a due task', () => {
  const rows = buildLeadPriorities(
    [lead('stop', { nextAction: 'Do not contact. Keep this lead on hold.' })],
    [record('stop')], today, new Map([['stop', today]]),
  );
  expect(rows.get('stop')?.bucket).toBe('DO_NOT_CONTACT');
  expect(isActionable(rows.get('stop'))).toBe(false);
});

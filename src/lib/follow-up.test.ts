import { describe, expect, it } from 'vitest';
import { matchFollowUpCommand, parseFollowUpFields, recordId } from './follow-up';

describe('follow-up broker input', () => {
  it('proposes a follow-up only on an explicit command', () => {
    expect(matchFollowUpCommand('Create a follow-up task for Atlas Studio.')).toEqual({ business: 'Atlas Studio' });
    expect(matchFollowUpCommand('Please add a follow up task')).toEqual({ business: '' });
    expect(matchFollowUpCommand('How do I create a follow-up task?')).toBeNull();
    expect(matchFollowUpCommand('Send a follow-up email to Atlas Studio')).toBeNull();
  });
  it('validates calendar dates without inventing a date', () => {
    expect(parseFollowUpFields({ title: ' Review ', dueDate: '2028-02-29' })).toEqual({ title: 'Review', dueDate: '2028-02-29' });
    expect(parseFollowUpFields({ title: 'Review', dueDate: '2027-02-29' })).toBeNull();
    expect(parseFollowUpFields({ title: 'Review', dueDate: 'tomorrow' })).toBeNull();
    expect(parseFollowUpFields({ title: ' ', dueDate: '2028-02-29' })).toBeNull();
  });
  it('allows exact record IDs only', () => {
    expect(recordId('follow-up-1')).toBe(true);
    expect(recordId('a&workspace_id=another')).toBe(false);
    expect(recordId('a,b')).toBe(false);
  });
});

it('recognizes an explicit date in a Command scheduling request without inventing a due date', () => {
  expect(matchFollowUpCommand('Schedule a follow-up for "Fictional Maple" on 2026-12-18')).toEqual({ business: 'Fictional Maple', dueDate: '2026-12-18' });
  expect(matchFollowUpCommand('Schedule a follow-up for "Fictional Maple" on 2026-02-31')).toEqual({ business: 'Fictional Maple' });
});

it('puts only open, accurately dated follow-ups on their saved calendar days', async () => {
  const { followUpAgenda } = await import('./follow-up');
  const rows = [
    { id: 'two', dueDate: '2026-12-11', status: 'OPEN' },
    { id: 'archived', dueDate: '2026-12-10', status: 'ARCHIVED' },
    { id: 'one', dueDate: '2026-12-06', status: 'OPEN' },
    { id: 'done', dueDate: '2026-12-06', status: 'DONE' },
    { id: 'other-month', dueDate: '2027-01-05', status: 'OPEN' },
    { id: 'bad-date', dueDate: '2026-12-32', status: 'OPEN' },
  ] as const;
  expect(followUpAgenda([...rows], '2026-12').map(group => [group.date,group.tasks.map(t=>t.id)])).toEqual([
    ['2026-12-06',['one']], ['2026-12-11',['two']],
  ]);
  const moved = rows.map(row => row.id === 'one' ? { ...row, dueDate: '2027-01-01' } : row);
  expect(followUpAgenda(moved, '2026-12').map(group => group.date)).toEqual(['2026-12-11']);
  expect(followUpAgenda(moved, '2027-01').map(group => group.date)).toEqual(['2027-01-01','2027-01-05']);
});

it('does not place paused follow-ups on the active calendar', async () => {
  const { followUpAgenda } = await import('./follow-up');
  const task = { status: 'OPEN' as const, dueDate: '2026-12-18' };
  const rows = [
    { ...task, id: 'active' },
    { ...task, id: 'archived', hold: 'LEAD_ARCHIVED' as const },
    { ...task, id: 'stop', hold: 'DO_NOT_CONTACT' as const },
    { ...task, id: 'missing', hold: 'LEAD_UNAVAILABLE' as const },
  ];
  expect(followUpAgenda(rows, '2026-12')[0].tasks.map(row => row.id)).toEqual(['active']);
});

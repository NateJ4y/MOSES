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

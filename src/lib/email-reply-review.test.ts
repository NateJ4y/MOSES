import { describe, expect, it } from 'vitest';
import { prepareEmailReply } from './email-reply-review';

const record = { id: 'qa-1', from: 'customer@example.com', to: 'inbox@example.com', subject: 'Quote', status: 'RECEIVED' as const };

describe('email reply review', () => {
  it('replies to an inbound sender and not the logged inbox', () => {
    expect(prepareEmailReply(record, 'Thanks').to).toBe(record.from);
    expect(prepareEmailReply({ ...record, status: 'SENT' }, 'Thanks').to).toBe(record.to);
  });
  it('does not authorize blank replies or multiple recipients', () => {
    expect(prepareEmailReply(record, ' ').valid).toBe(false);
    expect(prepareEmailReply({ ...record, from: 'a@example.com,b@example.com' }, 'Thanks').valid).toBe(false);
  });
  it('invalidates review when the draft or delivery target changes', () => {
    const key = prepareEmailReply(record, 'Thanks').key;
    expect(prepareEmailReply(record, 'Thanks!').key).not.toBe(key);
    expect(prepareEmailReply({ ...record, from: 'other@example.com' }, 'Thanks').key).not.toBe(key);
    expect(prepareEmailReply({ ...record, id: 'qa-2' }, 'Thanks').key).not.toBe(key);
  });
});

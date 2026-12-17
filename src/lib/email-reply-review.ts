import type { EmailMessage } from '../types';

export function prepareEmailReply(record: Pick<EmailMessage, 'id' | 'from' | 'to' | 'subject' | 'status'>, draft: string) {
  const to = (record.status === 'RECEIVED' ? record.from : record.to).trim();
  const subject = (/^re:/i.test(record.subject.trim()) ? record.subject.trim() : 'Re: ' + record.subject.trim());
  const text = draft.trim();
  const validRecipient = to.length <= 320 && /^[a-z0-9.!#$%&'*+/=?^_`{|}~-]+@[a-z0-9-]+(?:\.[a-z0-9-]+)+$/i.test(to);
  const valid = validRecipient && !!record.subject.trim() && subject.length <= 240 && !!text && text.length <= 20000;
  return { to, subject, text, validRecipient, valid, key: JSON.stringify([record.id, record.status, to, subject, draft]), payloadKey: JSON.stringify([record.id, to, subject, text]) };
}

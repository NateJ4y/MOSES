export type FollowUpHold = 'LEAD_ARCHIVED' | 'DO_NOT_CONTACT' | 'LEAD_UNAVAILABLE';

export interface FollowUp {
  id: string;
  kind: 'lead-follow-up';
  leadId: string;
  business: string;
  ownerId: string;
  ownerName: string;
  title: string;
  dueDate: string;
  status: 'OPEN' | 'DONE' | 'ARCHIVED';
  createdAt: string;
  hold?: FollowUpHold; // Derived on read, never persisted.
}

export const recordId = (value: unknown): value is string =>
  typeof value === 'string' && /^[a-z0-9_-]{1,200}$/i.test(value);

export function parseFollowUpFields(input: Record<string, unknown>) {
  const title = typeof input.title === 'string' ? input.title.trim() : '';
  const dueDate = typeof input.dueDate === 'string' ? input.dueDate : '';
  if (title.length < 1 || title.length > 160 || !/^\d{4}-\d{2}-\d{2}$/.test(dueDate)) return null;
  const date = new Date(dueDate + 'T00:00:00Z');
  if (!Number.isFinite(date.valueOf()) || date.toISOString().slice(0, 10) !== dueDate || date.getUTCFullYear() < 2000) return null;
  return { title, dueDate };
}

export function matchFollowUpCommand(message: string) {
  const match = message.trim().match(/^(?:please\s+)?(?:create|add|schedule|set up)\s+(?:me\s+)?(?:a\s+)?follow[- ]?up(?:\s+task)?(?:\s+for(?:\s+(.+?))?)?[.!?]?$/i);
  if (!match) return null;
  const target = (match[1] || '').trim();
  const dated = target.match(/^(.*?)\s+on\s+(\d{4}-\d{2}-\d{2})$/i);
  const business = (dated ? dated[1] : target).trim().replace(/^["“']|["”']$/g, '');
  const fields = dated ? parseFollowUpFields({ title: 'Follow up', dueDate: dated[2] }) : null;
  return { business, ...(fields ? { dueDate: fields.dueDate } : {}) };
}

export function followUpAgenda<T extends Pick<FollowUp, 'dueDate' | 'status' | 'hold'>>(rows: T[], month: string) {
  const dates = new Map<string, T[]>();
  if (!/^\d{4}-(?:0[1-9]|1[0-2])$/.test(month)) return [];
  for (const task of rows) {
    if (task.status !== 'OPEN' || task.hold || !task.dueDate.startsWith(month + '-') ||
        !parseFollowUpFields({ title: 'Check date', dueDate: task.dueDate })) continue;
    dates.set(task.dueDate, [...(dates.get(task.dueDate) || []), task]);
  }
  return [...dates].sort(([a], [b]) => a.localeCompare(b)).map(([date, tasks]) => ({ date, tasks }));
}

export function localCalendarMonth(now = new Date()) {
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;
}

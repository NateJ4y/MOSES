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
  return { business: (match[1] || '').trim().replace(/^["“']|["”']$/g, '') };
}

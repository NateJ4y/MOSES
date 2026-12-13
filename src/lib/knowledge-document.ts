import type { KnowledgeDoc } from '../types';

type EditableKnowledge = Pick<KnowledgeDoc, 'title' | 'category' | 'content'>;
export const MAX_KNOWLEDGE_REVISIONS = 5;

export function reviseKnowledge(doc: KnowledgeDoc, update: EditableKnowledge, now = new Date()): KnowledgeDoc {
  const next = { title: update.title.trim(), content: update.content.trim(), category: update.category };
  if (doc.title === next.title && doc.content === next.content && doc.category === next.category) return doc;
  const snapshot = { title: doc.title, content: doc.content, category: doc.category, capturedAt: now.toISOString() };
  return { ...doc, ...next, lastUpdated: now.toISOString().slice(0,10), revisions: [snapshot, ...(doc.revisions || [])].slice(0, MAX_KNOWLEDGE_REVISIONS) };
}

export function setKnowledgeArchived(doc: KnowledgeDoc, archived: boolean, now = new Date()): KnowledgeDoc {
  return { ...doc, archivedAt: archived ? now.toISOString() : undefined };
}

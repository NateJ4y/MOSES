import type { ChatMessage } from '../types';

export const LEGACY_CHAT = 'previous-command-history';
export const validCommandChatId = (id: unknown): id is string =>
  typeof id === 'string' && (id === LEGACY_CHAT || /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(id));

// History is resumed only by an explicit active selection, never by "most recent".
export function commandPromptThread(selected: unknown, continueSelected: boolean, makeId = () => crypto.randomUUID()) {
  return continueSelected && validCommandChatId(selected) ? selected : makeId();
}

export const commandChatId = (message: ChatMessage) =>
  validCommandChatId(message.threadId) ? message.threadId : LEGACY_CHAT;

function time(message: ChatMessage) {
  const created = Date.parse(message.createdAt || '');
  if (Number.isFinite(created)) return created;
  return Number(message.id.match(/(?:^|-)\b(\d{13})(?:-|$)/)?.[1] || 0);
}

export function commandChatMessages(messages: ChatMessage[], id: string) {
  return messages.filter(message => commandChatId(message) === id).sort((a,b) => time(a) - time(b));
}

export function commandChats(messages: ChatMessage[]) {
  const chats = new Map<string, { id: string; title: string; lastActivity: number }>();
  for (const message of [...messages].sort((a,b) => time(a) - time(b))) {
    const id = commandChatId(message);
    const thread = chats.get(id) ?? { id, title: id === LEGACY_CHAT ? 'Previous Command history' : 'New chat', lastActivity: 0 };
    if (id !== LEGACY_CHAT && thread.title === 'New chat' && message.sender !== 'MOSES' && message.text.trim()) {
      thread.title = message.text.replace(/\s+/g, ' ').trim().slice(0, 58);
    }
    thread.lastActivity = Math.max(time(message), thread.lastActivity);
    chats.set(id, thread);
  }
  return [...chats.values()].sort((a,b) => b.lastActivity - a.lastActivity);
}

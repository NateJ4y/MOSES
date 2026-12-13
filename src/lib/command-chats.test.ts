import { expect, it } from 'vitest';
import type { ChatMessage } from '../types';
import { LEGACY_CHAT, commandChats, commandChatMessages, commandPromptThread } from './command-chats';

it('keeps old messages and groups new chats by ID, not by overlapping text', () => {
  const threadId = 'f42972cf-3584-4cc7-b122-50516a5078ec';
  const otherId = 'f42972cf-3584-4cc7-b122-50516a5078ed';
  const records: ChatMessage[] = [
    { id: '4', sender: 'MOSES', text: 'second', timestamp: '', threadId, createdAt: '2026-12-13T11:00:00Z' },
    { id: 'usr-1797130000000', sender: 'NATE', text: 'old', timestamp: '' },
    { id: '2', sender: 'NATE', text: 'another', timestamp: '', threadId: otherId, createdAt: '2026-12-13T10:00:00Z' },
    { id: '3', sender: 'NATE', text: 'first', timestamp: '', threadId, createdAt: '2026-12-13T10:30:00Z' },
  ];
  expect(commandChats(records).map(chat => chat.title)).toEqual(['first','another','Previous Command history']);
  expect(commandChatMessages(records, threadId).map(message => message.text)).toEqual(['first','second']);
  expect(commandChatMessages(records, LEGACY_CHAT).map(message => message.text)).toEqual(['old']);
});

it('starts Home or a module prompt in a new thread even after an older chat was selected', () => {
  const old = 'f42972cf-3584-4cc7-b122-50516a5078ec';
  const fresh = 'f42972cf-3584-4cc7-b122-50516a5078ed';
  const next = () => fresh;
  expect(commandPromptThread(old, false, next)).toBe(fresh);
  expect(commandPromptThread(LEGACY_CHAT, false, next)).toBe(fresh);
  expect(commandPromptThread(null, true, next)).toBe(fresh);
  expect(commandPromptThread(old, true, next)).toBe(old);
  expect(commandPromptThread(LEGACY_CHAT, true, next)).toBe(LEGACY_CHAT);
});

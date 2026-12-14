import { expect, it, vi } from 'vitest';
import { copyDraftToClipboard } from './draftClipboard';

it('copies only the requested draft, adding the subject for email', async () => {
  const clipboard = { writeText: vi.fn().mockResolvedValue(undefined) };
  expect(await copyDraftToClipboard({ body: 'Hello', subject: 'A quick question', blocked: false, clipboard })).toBe('copied');
  expect(await copyDraftToClipboard({ body: 'Hello', blocked: false, clipboard })).toBe('copied');
  expect(clipboard.writeText.mock.calls).toEqual([['Subject: A quick question\n\nHello'], ['Hello']]);
});

it('reports missing and denied clipboard access rather than success', async () => {
  const clipboard = { writeText: vi.fn().mockRejectedValue(new Error('Permission denied')) };
  expect(await copyDraftToClipboard({ body: 'Hello', blocked: false })).toBe('unavailable');
  expect(await copyDraftToClipboard({ body: 'Hello', blocked: false, clipboard })).toBe('unavailable');
});

it('does not touch the clipboard for blocked drafts', async () => {
  const clipboard = { writeText: vi.fn() };
  expect(await copyDraftToClipboard({ body: 'Hello', blocked: true, clipboard })).toBe('blocked');
  expect(clipboard.writeText).not.toHaveBeenCalled();
});

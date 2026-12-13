import { expect, it } from 'vitest';
import { conciseSpeech, plainSpeech, splitSpokenReply } from './spoken-reply';

it('leaves written details intact and gives voice plain, short speech', () => {
  const input = '## Update\n**Project saved.**\nID: PJ-4A781\n\n[SPOKEN REPLY]\nThe project’s saved. You can pick it up in Digital Operations.';
  expect(splitSpokenReply(input)).toEqual({
    reply: '## Update\n**Project saved.**\nID: PJ-4A781',
    spokenReply: 'The project’s saved. You can pick it up in Digital Operations.',
  });
});

it('drops visual markup and serials, not useful numbers', () => {
  const formatted = '## **Good news**\n- Your 2 calls are booked. Budget is R 4,500.\n**Serial:** AX-204533\nTags: ops, cold\nRef: https://example.test/draft\n#internal ABC-1290\n```js\nconst a = 2;\n```';
  expect(plainSpeech(formatted)).toBe('Good news Your 2 calls are booked. Budget is 4,500 rand.');
});

it('does not read a full long report aloud', () => {
  expect(conciseSpeech('A usable first sentence. ' + 'extra detail '.repeat(60))).toBe('A usable first sentence. The full details are on your screen.');
});

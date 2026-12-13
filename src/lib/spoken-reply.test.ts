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

it.each([
  ['R4500', '4500 rand'],
  ['R4500.50', '4500.50 rand'],
  ['R 120000', '120000 rand'],
  ['R4,500', '4,500 rand'],
  ['ZAR120000.00', '120000.00 rand'],
])('preserves the whole amount %s through both sanitation passes', (amount, spoken) => {
  const written = '**The quote is ' + amount + ' incl. VAT.**\nQuote ref: R123456';
  const result = splitSpokenReply(written + '\n[SPOKEN REPLY]\nThe quote is ' + amount + ' incl. VAT.');
  expect(result.reply).toBe(written);
  expect(conciseSpeech(result.reply, result.spokenReply)).toBe('The quote is ' + spoken + ' incl. VAT.');
  expect(conciseSpeech(written)).toBe('The quote is ' + spoken + ' incl. VAT.');
});

it('drops inline reference numbers without dropping the amount or changing punctuation', () => {
  expect(plainSpeech('The quote is R4500.50. For your records, quote ref: R123456.'))
    .toBe('The quote is 4500.50 rand. For your records.');
  expect(plainSpeech('Quote ref: R123456\nThe quote is R4500.')).toBe('The quote is 4500 rand.');
  expect(plainSpeech('The code R4500ABC is for internal use.')).toBe('The code is for internal use.');
});

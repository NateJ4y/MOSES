import { describe, expect, it } from 'vitest';
import { sastDateKey } from './index';

describe('Outreach contact dates', () => {
  it('records the South African date at midnight without changing the message timestamp', () => {
    const justBefore = '2026-12-17T21:59:59.999Z';
    const justAfter = '2026-12-17T22:00:00.000Z';
    expect(sastDateKey(justBefore)).toBe('2026-12-17');
    expect(sastDateKey(justAfter)).toBe('2026-12-18');
  });
});

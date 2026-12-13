import { afterEach, describe, expect, it, vi } from 'vitest';
import { saveEmailRecord } from './record-mutation';

afterEach(() => vi.unstubAllGlobals());

describe('manual email records', () => {
  const record = { id: 'qa-email-log', subject: 'Fictional email' };

  it('only posts the new record, never replaces a stale inbox', async () => {
    const fetch = vi.fn(async () => Response.json({ configured: true, result: [{ record_key: record.id }] }));
    vi.stubGlobal('fetch', fetch);
    await expect(saveEmailRecord(record)).resolves.toBeUndefined();
    expect(fetch).toHaveBeenCalledExactlyOnceWith('/api/data?collection=emails', {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(record)
    });
  });

  it('does not treat an unconfirmed write as saved', async () => {
    const fetch = vi.fn(async () => Response.json({ configured: true, result: [{ record_key: 'unrelated-id' }] }));
    vi.stubGlobal('fetch', fetch);
    await expect(saveEmailRecord(record)).rejects.toThrow('did not confirm');
  });
});

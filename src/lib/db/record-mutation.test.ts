import { afterEach, describe, expect, it, vi } from 'vitest';
import { mutateVaultRecord } from './record-mutation';

afterEach(() => vi.unstubAllGlobals());

describe('vault record writes', () => {
  it.each(['knowledge', 'memory'] as const)('saves only the new %s record and requires confirmation for its id', async (collection) => {
    const record = { id: 'new-entry', content: 'QA only' };
    const fetch = vi.fn().mockResolvedValue(new Response(JSON.stringify({
      configured: true, result: [{ record_key: record.id }]
    })));
    vi.stubGlobal('fetch', fetch);
    await mutateVaultRecord(collection, { method: 'POST', record });
    expect(fetch).toHaveBeenCalledExactlyOnceWith('/api/data?collection=' + collection, {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(record)
    });
  });

  it.each([new Response(null, { status: 500 }), new Response('not JSON'),
    new Response(JSON.stringify({ configured: true, result: [{ record_key: 'other' }] }))])(
    'rejects an unconfirmed save', async (response) => {
      vi.stubGlobal('fetch', vi.fn().mockResolvedValue(response));
      await expect(mutateVaultRecord('memory', { method: 'POST', record: { id: 'new-entry' } }))
        .rejects.toThrow('did not confirm');
    }
  );

  it('sends a single id for deletion, never the remaining list', async () => {
    const fetch = vi.fn().mockResolvedValue(new Response(JSON.stringify({ configured: true, result: [] })));
    vi.stubGlobal('fetch', fetch);
    await mutateVaultRecord('knowledge', { method: 'DELETE', id: 'id&other=x' });
    expect(fetch).toHaveBeenCalledExactlyOnceWith('/api/data?collection=knowledge&id=id%26other%3Dx', { method: 'DELETE' });
  });
});

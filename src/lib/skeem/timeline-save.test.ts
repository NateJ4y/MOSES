import { describe, expect, it, vi } from 'vitest';
import { mergeTimelineRow, saveTimelineRow } from './timeline-save';

describe('targeted timeline writes', () => {
  const row = { id: 'a', recordVersion: '2026-12-14T19:30:00.123456Z', content: 'fictional' };
  it('retries uncertain transport with exactly the same row ID and version', async () => {
    const mock = vi.fn().mockRejectedValueOnce(new TypeError('connection dropped')).mockResolvedValueOnce(Response.json({ record: row }));
    expect(await saveTimelineRow('outreach', 'qa', row, mock)).toEqual(row);
    expect(mock.mock.calls[0]).toEqual(mock.mock.calls[1]);
    expect(JSON.parse(mock.mock.calls[0][1].body)).toEqual({ workspaceId: 'qa', version: row.recordVersion, record: { id: 'a', content: 'fictional' } });
  });
  it('does not treat conflicts or an unexpected write receipt as a save', async () => {
    const mock = vi.fn().mockResolvedValueOnce(Response.json({ error: 'Reload this draft' }, { status: 409 })).mockResolvedValueOnce(Response.json({ record: { ...row, id: 'b' } }));
    await expect(saveTimelineRow('outreach', 'qa', row, mock)).rejects.toThrow('Reload this draft');
    await expect(saveTimelineRow('outreach', 'qa', row, mock)).rejects.toThrow('Could not confirm');
    expect(mock).toHaveBeenCalledTimes(2);
  });
  it('merges only the saved row and rejects older microsecond responses', () => {
    const other = { ...row, id: 'b' };
    const older = { ...row, recordVersion: '2026-12-14T21:30:00.123455+02:00' };
    const newer = { ...row, recordVersion: '2026-12-14T19:30:00.123457Z' };
    expect(mergeTimelineRow([row, other], older)).toEqual([row, other]);
    expect(mergeTimelineRow([row, other], newer)).toEqual([newer, other]);
    expect(mergeTimelineRow([row], other)).toEqual([other, row]);
  });
});

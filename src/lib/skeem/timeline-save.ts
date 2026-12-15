export type TimelineRow = { id: string; recordVersion?: string };
export type TimelineCollection = 'outreach' | 'activities';

function revisionTime(value: string) {
  const milliseconds = Date.parse(value);
  const subMillisecond = value.match(/\.(\d+)(?:Z|[+-]\d{2}:\d{2})$/)?.[1]?.padEnd(6, '0').slice(3, 6) || '0';
  return milliseconds * 1000 + Number(subMillisecond);
}

export function mergeTimelineRow<T extends TimelineRow>(rows: T[], saved: T): T[] {
  const index = rows.findIndex(row => row.id === saved.id);
  if (index === -1) return [saved, ...rows];
  if (rows[index].recordVersion && saved.recordVersion && revisionTime(rows[index].recordVersion!) > revisionTime(saved.recordVersion)) return rows;
  return rows.map((row, i) => i === index ? saved : row);
}

export async function saveTimelineRow<T extends TimelineRow>(collection: TimelineCollection, workspaceId: string, row: T, request: typeof fetch = fetch): Promise<T> {
  const { recordVersion, ...record } = row;
  const body = JSON.stringify({ workspaceId, record, version: recordVersion ?? null });
  let response: Response;
  const send = () => request('/api/data?collection=' + collection, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body });
  try { response = await send(); }
  catch { response = await send(); } // Same ID and version even if the first outcome was unknown.
  const data = await response.json().catch(() => ({}));
  if (!response.ok || data.record?.id !== row.id || typeof data.record?.recordVersion !== 'string') {
    throw new Error(typeof data.error === 'string' ? data.error : 'Could not confirm this save. Your previous saved records are unchanged in this view.');
  }
  return data.record as T;
}

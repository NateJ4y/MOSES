import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('@/lib/supabase/server', () => ({ createClient: vi.fn() }));
const record = (i: number, data: Record<string, unknown>) => ({record_key: String(i).padStart(8, '0'), data: {leadId: 'qa-lead', ...data}});
const input = (args: unknown) => new URL(String(args)).searchParams;
beforeEach(() => {
  vi.resetModules();
  vi.stubEnv('SUPABASE_URL', 'https://fictional-db.test');
  vi.stubEnv('SUPABASE_SECRET_KEY', 'fictional-test-key');
});
afterEach(() => { vi.unstubAllGlobals(); vi.unstubAllEnvs(); });

describe('reading only one lead’s priority evidence', () => {
  it('walks scoped reply pages by key and excludes non-replies or other leads', async () => {
    const reply = {direction:'INBOUND', status:'RECEIVED', content:'Fictional reply'};
    const fetcher = vi.fn()
      .mockResolvedValueOnce(Response.json(Array.from({length: 200}, (_, i) => record(i, reply))))
      .mockResolvedValueOnce(Response.json([record(200, reply), record(201, {...reply, leadId:'other'}), record(202, {...reply, status:'DRAFT'})]));
    vi.stubGlobal('fetch', fetcher);
    const {listInboundLeadReplies} = await import('./server');
    expect(await listInboundLeadReplies('qa-workspace', 'qa-lead')).toHaveLength(201);
    for (const [url, options] of fetcher.mock.calls) {
      const query = input(url);
      expect(query.get('workspace_id')).toBe('eq.qa-workspace');
      expect(query.get('data->>leadId')).toBe('eq.qa-lead');
      expect(query.get('data->>direction')).toBe('eq.INBOUND');
      expect(query.get('data->>status')).toBe('eq.RECEIVED');
      expect(query.get('offset')).toBeNull();
      expect(options.signal).toBeInstanceOf(AbortSignal);
    }
    expect(input(fetcher.mock.calls[1][0]).get('record_key')).toBe('gt.00000199');
  });

  it('reads open reminders only and stops if a full page repeats its key', async () => {
    const page = Array.from({length: 200}, (_, i) => record(i, {kind:'lead-follow-up', status:'OPEN', dueDate:'2026-12-15'}));
    const fetcher = vi.fn(async (_url: string) => Response.json(page));
    vi.stubGlobal('fetch', fetcher);
    const {listOpenLeadFollowUps} = await import('./server');
    await expect(listOpenLeadFollowUps('qa-workspace', 'qa-lead')).rejects.toThrow('cursor did not advance');
    expect(fetcher).toHaveBeenCalledTimes(2);
    expect(input(fetcher.mock.calls[0][0]).get('data->>status')).toBe('eq.OPEN');
  });

  it('rejects an incomplete read at its page limit rather than returning a partial history', async () => {
    let call = 0;
    const fetcher = vi.fn(async () => {
      const page = call++;
      return Response.json(Array.from({length: 200}, (_, i) => record(page * 200 + i, {
        direction:'INBOUND', status:'RECEIVED', content:'Fictional reply'
      })));
    });
    vi.stubGlobal('fetch', fetcher);
    const {listInboundLeadReplies} = await import('./server');
    await expect(listInboundLeadReplies('qa-workspace', 'qa-lead')).rejects.toThrow('exceeded its read budget');
    expect(fetcher).toHaveBeenCalledTimes(25);
  });
});

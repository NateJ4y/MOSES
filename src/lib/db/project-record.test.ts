import { afterEach, expect, it, vi } from 'vitest';

vi.mock('@/lib/supabase/server', () => ({ createClient: vi.fn() }));

afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
  vi.resetModules();
});

it('uses compare-and-update and insert-without-overwrite for individual projects', async () => {
  vi.stubEnv('SUPABASE_URL', 'https://supabase.example.test');
  vi.stubEnv('SUPABASE_SECRET_KEY', 'only-test-placeholder');
  const version = '2026-12-13T08:20:00.123456+00:00';
  const project = { id: 'qa-project-a', client: 'Fictional', serviceName: 'Test delivery' };
  const fakeFetch = vi.fn<typeof fetch>()
    .mockResolvedValueOnce(Response.json([]))
    .mockResolvedValueOnce(Response.json([{ record_key: project.id, data: project, updated_at: version }]));
  vi.stubGlobal('fetch', fakeFetch);
  const { writeProject } = await import('./server');
  expect(await writeProject('qa-workspace', project, version)).toBeNull();
  const [patchURL, patch] = fakeFetch.mock.calls[0];
  const filters = new URL(String(patchURL)).searchParams;
  expect(Object.fromEntries(filters)).toEqual({
    select: 'record_key,data,updated_at', workspace_id: 'eq.qa-workspace',
    collection: 'eq.projects', record_key: 'eq.qa-project-a', updated_at: 'eq.' + version,
  });
  expect(patch?.method).toBe('PATCH');
  expect(JSON.parse(String(patch?.body))).toMatchObject({ data: project });
  expect(await writeProject('qa-workspace', project, null)).toEqual({ ...project, projectVersion: version });
  const [postURL, post] = fakeFetch.mock.calls[1];
  expect(new URL(String(postURL)).searchParams.get('on_conflict')).toBe('workspace_id,collection,record_key');
  expect(post?.method).toBe('POST');
  expect(new Headers(post?.headers).get('prefer')).toBe('resolution=ignore-duplicates,return=representation');
});

it('shares the versioned database path without mixing project and Client DNA rows', async () => {
  vi.stubEnv('SUPABASE_URL', 'https://supabase.example.test');
  vi.stubEnv('SUPABASE_SECRET_KEY', 'only-test-placeholder');
  const version = '2026-12-13T11:20:00.123456+00:00';
  const profile = { id: 'dna-qa', businessName: 'Fictional client' };
  const fakeFetch = vi.fn<typeof fetch>()
    .mockResolvedValueOnce(Response.json([{ record_key: profile.id, data: profile, updated_at: version }]))
    .mockResolvedValueOnce(Response.json([]));
  vi.stubGlobal('fetch', fakeFetch);
  const { listClientProfiles, writeClientProfile } = await import('./server');
  expect(await listClientProfiles('qa-workspace')).toEqual([{ ...profile, profileVersion: version }]);
  expect(await writeClientProfile('qa-workspace', profile, version)).toBeNull();
  const query = new URL(String(fakeFetch.mock.calls[1][0])).searchParams;
  expect(query.get('collection')).toBe('eq.client_dna');
  expect(query.get('workspace_id')).toBe('eq.qa-workspace');
  expect(query.get('updated_at')).toBe('eq.' + version);
});

import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { beforeEach, expect, it, vi } from 'vitest';
const db = vi.hoisted(() => ({
  dbConfigured: true, getAuthenticatedUser: vi.fn(), resolveWorkspaceForUser: vi.fn(), dbRequest: vi.fn(),
}));
vi.mock('@/lib/db/server', () => db);
vi.mock('next/navigation', () => ({ redirect: (path:string) => { throw new Error(path); } }));
import HealthPage from './page';
beforeEach(() => {
  vi.resetAllMocks();
  db.getAuthenticatedUser.mockResolvedValue({id:'fixture-user',email:'fixture@example.invalid'});
  db.resolveWorkspaceForUser.mockResolvedValue('fixture-workspace');
  db.dbRequest.mockResolvedValue([]);
});

it('probes only current workspace storage once, treats an empty workspace as healthy, and prints no identifiers', async () => {
  const html = renderToStaticMarkup(await HealthPage());
  expect(html).toContain('Workspace storage available');
  expect(html).not.toContain('fixture');
  expect(db.dbRequest).toHaveBeenCalledExactlyOnceWith(
    'moses_records?select=record_key&workspace_id=eq.fixture-workspace&limit=1',
    {method:'GET',signal:expect.any(AbortSignal)},
  );
});

it('does not expose provider errors', async () => {
  db.dbRequest.mockRejectedValueOnce(new Error('private fixture database error'));
  const html = renderToStaticMarkup(await HealthPage());
  expect(html).toContain('Workspace storage unavailable');
  expect(html).not.toContain('private fixture');
});

it('returns to sign-in without probing storage when signed out', async () => {
  db.getAuthenticatedUser.mockResolvedValueOnce(null);
  await expect(HealthPage()).rejects.toThrow('/login?next=/health');
  expect(db.dbRequest).not.toHaveBeenCalled();
});

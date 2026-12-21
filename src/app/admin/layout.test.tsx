import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { beforeEach, expect, it, vi } from 'vitest';
const db = vi.hoisted(() => ({getAuthenticatedUser:vi.fn(),isPlatformAdmin:vi.fn()}));
vi.mock('@/lib/db/server',()=>db);
vi.mock('next/navigation',()=>({redirect:()=>{throw new Error('redirect to login');}}));
import Layout from './layout';
const controls=<button>Approve requests</button>;
beforeEach(()=>vi.resetAllMocks());
it('never mounts the admin console for a private workspace owner',async()=>{
  db.getAuthenticatedUser.mockResolvedValue({id:'fictional-owner'});
  db.isPlatformAdmin.mockResolvedValue(false);
  const html=renderToStaticMarkup(await Layout({children:controls}));
  expect(html).toContain('Platform administrator access required.');
  expect(html).not.toContain('Approve requests');
});
it('allows the confirmed platform administrator',async()=>{
  db.getAuthenticatedUser.mockResolvedValue({id:'fictional-admin'});
  db.isPlatformAdmin.mockResolvedValue(true);
  expect(await Layout({children:controls})).toBe(controls);
});
it('fails closed when admin authorization cannot be verified',async()=>{
  db.getAuthenticatedUser.mockResolvedValue({id:'fictional-user'});
  db.isPlatformAdmin.mockRejectedValue(new Error('private provider details'));
  const html=renderToStaticMarkup(await Layout({children:controls}));
  expect(html).toContain('Could not verify admin access');
  expect(html).not.toMatch(/Approve requests|private provider details/);
});
it('redirects a signed-out visitor without requesting admin data',async()=>{
  db.getAuthenticatedUser.mockResolvedValue(null);
  await expect(Layout({children:controls})).rejects.toThrow('redirect to login');
  expect(db.isPlatformAdmin).not.toHaveBeenCalled();
});

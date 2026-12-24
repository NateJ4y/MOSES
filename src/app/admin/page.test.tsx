import { renderToStaticMarkup } from 'react-dom/server';
import { expect, it } from 'vitest';
import AdminPage from './page';

it('shows a loading message rather than an empty queue before requests are verified', () => {
  const html = renderToStaticMarkup(<AdminPage />);
  expect(html).toContain('Loading workspace requests');
  expect(html).not.toContain('No pending requests.');
  expect(html).toMatch(/<button[^>]*disabled=""[^>]*>Refresh requests/);
  expect(html).toContain('does not grant access to a shared workspace');
});

it('keeps the private workspace directory separate from shared workspace assignment', () => {
  const html = renderToStaticMarkup(<AdminPage />);
  expect(html).toContain('Private workspace directory');
  expect(html).toContain('Search workspaces');
  expect(html).toContain('Loading private workspaces');
  expect(html).not.toContain('No private workspaces on this page');
  expect(html.indexOf('Private workspace directory')).toBeLessThan(html.indexOf('Add shared workspace access'));
});

it('shows loading rather than falsely empty membership lists and explains shared access',()=>{
 const html=renderToStaticMarkup(<AdminPage />);
 expect(html).toContain('Loading membership and owner lists');
 expect(html).not.toContain('No memberships yet.');
 expect(html).not.toContain('None approved.');
 expect(html).toContain('does not replace');
 expect(html).toMatch(/<button[^>]*disabled=""[^>]*>Add shared access/);
});

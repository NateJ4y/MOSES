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
  expect(html.indexOf('Private workspace directory')).toBeLessThan(html.indexOf('Assign an existing shared workspace'));
});

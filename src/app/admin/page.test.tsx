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

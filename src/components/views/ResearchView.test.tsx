import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { expect, it } from 'vitest';
import { ResearchView } from './ResearchView';

it('gives the Research input a label and keeps the blank form inactive', () => {
  const html = renderToStaticMarkup(<ResearchView onNavigateToOutreach={() => {}} onExecuteMosesCommand={() => {}} />);
  expect(html).toMatch(/<label[^>]*>Research topic<input[^>]*required=""[^>]*maxLength="2000"/);
  expect(html).toMatch(/<button type="submit"[^>]*disabled="">Run Live Research/);
  expect(html).toMatch(/aria-pressed="true"[^>]*>ALL/);
  expect(html).toContain('role="status"');
  expect(html).not.toContain('Radar Active');
});

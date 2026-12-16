import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { SystemsView } from './SystemsView';

describe('Systems workflow preview', () => {
  it('distinguishes a preview and a request from a verified connection or completed run', () => {
    const html = renderToStaticMarkup(<SystemsView />);
    expect(html).toContain('Preview an example workflow');
    expect(html).toContain('Request n8n run');
    expect(html).toContain('aria-describedby="workflow-run-note"');
    expect(html).toContain('contacts n8n');
    expect(html).toContain('No run requested.');
    expect(html).not.toContain('Run Connected Workflow');
  });

  it('exposes preview steps as keyboard-operable selection buttons', () => {
    const html = renderToStaticMarkup(<SystemsView />);
    expect(html).toMatch(/<button type="button" aria-pressed="true" aria-controls="workflow-node-inspector"/);
    expect(html).toMatch(/<button type="button" aria-pressed="false" aria-controls="workflow-node-inspector"/);
    expect(html).toContain('id="workflow-node-inspector"');
  });
});

import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { WhatsAppView } from './WhatsAppView';

describe('WhatsApp template preview', () => {
  it('labels the connection and both templates without implying live traffic', () => {
    const html = renderToStaticMarkup(<WhatsAppView />);
    expect(html).toContain('WhatsApp not connected');
    expect(html.match(/Template only/g)).toHaveLength(2);
    expect(html).toContain('Planned trigger');
    expect(html).not.toMatch(/Leads Qualified|STANDBY|Nate|animate-pulse/);
  });
  it('exposes the selected control and the connection-status view', () => {
    const html = renderToStaticMarkup(<WhatsAppView />);
    expect(html).toMatch(/aria-pressed="true"[^>]*>Workflow Templates/);
    expect(html).toContain('Connection Status');
  });
});

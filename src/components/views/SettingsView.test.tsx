import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { expect, it, vi } from 'vitest';
vi.mock('../WorkspaceSwitcher', () => ({ WorkspaceSettingsCard: () => null }));
import { SettingsView } from './SettingsView';

it('keeps real controls and does not offer a fake configuration save', () => {
  const html = renderToStaticMarkup(<SettingsView />);
  expect(html).toContain('Sign out');
  expect(html).toContain('aria-label="Sound effects"');
  expect(html).toContain('Voice Synthesis');
  expect(html).toContain('Other themes aren’t available yet.');
  expect(html).toContain('does not trigger a webhook');
  expect(html).not.toMatch(/Save Configuration|Settings Saved Successfully|<form|<input|n8n\.coalescedigital/);
});

it('shows workspace counts without a one-click bulk wipe', () => {
  const html = renderToStaticMarkup(<SettingsView leadsCount={2} projectsCount={3} emailsCount={4} />);
  expect(html).toMatch(/2 Leads.*3 Builds.*4 Emails/);
  expect(html).toContain('open the relevant module');
  expect(html).not.toMatch(/Wipe All Records|Reset Workspace/);
});

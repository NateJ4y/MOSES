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

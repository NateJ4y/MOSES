import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { expect, it } from 'vitest';
import type { Lead } from '../../types';
import { HomeView } from './HomeView';

function render(leads: Lead[], voice: { listening?: boolean; transcribing?: boolean } = {}, draft = '') {
  const noop = () => undefined;
  return renderToStaticMarkup(<HomeView onExecutePrompt={async () => true} inputVal={draft} setInputVal={noop} onNavigateTo={noop}
    isListening={voice.listening ?? false} isLiveMode={false} onToggleVoiceMode={noop} onToggleVoice={noop}
    isTranscribing={voice.transcribing ?? false} hasRecordedAudio={false} onSendVoice={noop}
    voiceStatus="" voiceTranscript="" onVoiceTranscriptChange={noop}
    leads={leads} priorities={new Map()} warnings={[]} aiState="IDLE" profileName="Fixture" />);
}
const lead = (id: string, status: Lead['status'], estimatedValue: number, archivedAt?: string): Lead => ({
  id, status, estimatedValue, archivedAt, business: id, website: '', social: '',
  industry: '', location: '', problem: '', potentialService: '', leadScore: 0,
  scoreTier: 'UNSCORED', nextAction: '', lastContact: '', followUpDate: '', scoreExplanation: '', signals: []
});

it('counts only open opportunities and shows only their finite estimates', () => {
  const html = render([lead('Open', 'NEW', 125), lead('Unpriced', 'NEW', NaN),
    lead('Won', 'WON', 850), lead('Lost', 'LOST', 245),
    lead('Archived', 'NEW', 500, '2026-12-18T00:00:00Z')]);
  expect(html).toContain('R125');
  expect(html).toContain('2 Active Opportunities');
});

it('shows no open opportunities when only closed leads remain', () => {
  const html = render([lead('Won', 'WON', 850), lead('Lost', 'LOST', 245)]);
  expect(html).toContain('R0');
  expect(html).toContain('0 Active Opportunities');
});

it('exposes dashboard destinations as keyboard-focusable buttons', () => {
  const html = render([]);
  const metricButtons = [...html.matchAll(/<button type="button"[^>]*focus-visible:ring-2[^>]*>([\s\S]*?)<\/button>/g)];
  expect(metricButtons).toHaveLength(4);
  expect(metricButtons.map(([, body]) => body.match(/<span>(PIPELINE VALUE|PRIORITY LEADS|FOLLOW-UPS|SOLO BANDWIDTH)<\/span>/)?.[1]))
    .toEqual(['PIPELINE VALUE', 'PRIORITY LEADS', 'FOLLOW-UPS', 'SOLO BANDWIDTH']);
});


it.each([{ listening: true }, { transcribing: true }])('disables Home shortcuts while voice input is busy: %j', voice => {
  const shortcuts = [...render([], voice).matchAll(/<button([^>]+)><span[^>]*>›<\/span>/g)];
  expect(shortcuts.length).toBeGreaterThan(0);
  expect(shortcuts.every(([, attrs]) => attrs.includes('disabled=""'))).toBe(true);
});

it('leaves Home shortcuts available when voice input is idle', () => {
  const shortcuts = [...render([]).matchAll(/<button([^>]+)><span[^>]*>›<\/span>/g)];
  expect(shortcuts.length).toBeGreaterThan(0);
  expect(shortcuts.every(([, attrs]) => !attrs.includes('disabled=""'))).toBe(true);
});

it('renders the retained draft supplied by the dashboard', () => {
  expect(render([], {}, 'Fictional recovery prompt')).toContain('value="Fictional recovery prompt"');
});

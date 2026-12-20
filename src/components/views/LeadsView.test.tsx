import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { expect, it } from 'vitest';
import { buildLeadPriorities } from '../../lib/lead-priority';
import type { Lead } from '../../types';
import { LeadsView } from './LeadsView';

function renderDossier(fields: Partial<Lead> = {}, includePriorities = true) {
  const lead: Lead = {
    id: 'fixture', business: 'Fictional Studio', email: 'fixture@example.test',
    phone: '+12025550143', website: 'https://example.test', social: '', industry: '',
    location: '', problem: '', potentialService: '', status: 'NEW', estimatedValue: 0,
    leadScore: 0, scoreTier: 'UNSCORED', nextAction: '', lastContact: '', followUpDate: '',
    scoreExplanation: '', signals: [], ...fields,
  };
  return renderToStaticMarkup(<LeadsView leads={[lead]} initialDossierId={lead.id}
    priorities={includePriorities ? buildLeadPriorities([lead], []) : new Map()}
    onNavigateToOutreach={() => {}} onNavigateToBD={() => {}} />);
}

it('hides direct contact and disables the outreach shortcut for opted-out leads', () => {
  const html = renderDossier({ contactRestriction: 'OPT_OUT' });
  expect(html).toContain('fixture@example.test');
  expect(html).toContain('+12025550143');
  expect(html).not.toContain('https://wa.me/');
  expect(html).toMatch(/<button[^>]+disabled=""[^>]*>(?:(?!<\/button>)[\s\S])*Launch Outreach Workflow/);
});

it('uses the explicit contact instruction even before priority data is available', () => {
  const html = renderDossier({ nextAction: 'Do not contact. Keep this lead on hold.' }, false);
  expect(html).not.toContain('https://wa.me/');
  expect(html).toMatch(/<button[^>]+disabled=""[^>]*>(?:(?!<\/button>)[\s\S])*Launch Outreach Workflow/);
});

it('still offers manual contact and outreach navigation for unrestricted leads', () => {
  const html = renderDossier();
  expect(html).toContain('https://wa.me/12025550143');
  expect(html).not.toMatch(/<button[^>]+disabled=""[^>]*>(?:(?!<\/button>)[\s\S])*Launch Outreach Workflow/);
});

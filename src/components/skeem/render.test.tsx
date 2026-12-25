import React from 'react';
import { describe, expect, it } from 'vitest';
import { renderToString } from 'react-dom/server';
import { OutreachView } from '../views/OutreachView';
import { AccessContext } from '../AccessContext';
import { DraftCard } from './CoachPanel';
import { quickDraft, quickDraftContext } from './quickDraft';
import { canContact, clearRecordedOptOut, coldSequenceStatus, OPT_OUT_NEXT_ACTION } from '../../lib/skeem';
import type { ActivityRecord, Lead, OutreachRecord } from '../../types';

const lead = (over: Partial<Lead>): Lead => ({
  id: 'L1', business: 'Acme Bakery', contactPerson: 'Thandi', location: 'Johannesburg, Gauteng', status: 'CONTACTED',
  potentialService: 'Website', problem: 'Unknown', lastContact: 'Never', nextAction: '', followUpDate: '', ...over
} as unknown as Lead);

const sent = (id: string, leadId: string, iso: string): OutreachRecord => ({
  id, leadId, stage: 'OPENING', channel: 'WHATSAPP', direction: 'OUTBOUND', sequence: 'COLD', content: 'Hi Thandi, quick question', status: 'SENT', createdAt: iso, sentAt: iso
});

function render(leads: Lead[], outreach: OutreachRecord[] = [], admin = false, canPersist = true) {
  const noop = () => undefined;
  return renderToString(
    <AccessContext.Provider value={{ isPlatformAdmin: admin, email: 'owner@example.com' }}>
      <OutreachView leads={leads} outreach={outreach} activities={[] as ActivityRecord[]} onUpdateLead={async () => true}
        onSaveOutreach={noop as never} onSaveActivity={noop as never} canPersist={canPersist} userName="Nate" />
    </AccessContext.Provider>
  );
}

describe('SKEEM Coach screen renders', () => {
  it('shows the empty state with no prospects', () => {
    expect(render([])).toContain('No prospects yet');
  });
  it('shows the prospect rail, next move and conversation for a new lead', () => {
    const html = render([lead({})]);
    expect(html).toContain('Acme Bakery'); expect(html).toContain('No outreach yet'); expect(html).toContain('Ask SKEEM to do this');
    expect(html).toContain('Nothing sent or received yet');
  });
  it('shows history and the cadence for a lead with a sent opener', () => {
    const html = render([lead({})], [sent('o1', 'L1', '2026-11-02T09:00:00Z')]);
    expect(html).toContain('Hi Thandi, quick question'); expect(html).toMatch(/Soft nudge \(Day 4\)/);
  });
  it('blocks everything for an opted-out lead', () => {
    const html = render([lead({ contactRestriction: 'OPT_OUT' })]);
    expect(html).toContain('Opted out'); expect(html).toContain('This prospect has opted out.');
  });
  it('keeps drafts and outreach controls unavailable if the lead has a saved restriction note', () => {
    const held = lead({ notes: 'Do not contact this prospect.', contactRestriction: 'NONE' });
    const existing = { ...sent('o1','L1','2026-11-02T09:00:00Z'), status: 'DRAFT' as const };
    const html = render([held], [existing]);
    expect(html).toContain('This prospect is marked do not contact.');
    expect(html).not.toContain('I sent this');
    expect(html).not.toContain('Clear opt-out');
    expect(quickDraft({lead:held,stage:'OPENING',channel:'EMAIL',tone:'NATURAL',cold:null}).sendable).toBe(false);
  });
  it.each([
    { contactRestriction: 'OPT_OUT', nextAction: OPT_OUT_NEXT_ACTION },
    { notes: 'Do not contact this prospect.' },
    { nextAction: 'Do not contact until invited.' },
  ] as Partial<Lead>[])('pauses new concept and follow-up controls for a restricted lead', restriction => {
    const held = lead(restriction);
    for (const admin of [false, true]) {
      const html = render([held], [], admin);
      expect(html).toContain('New concept requests and approvals are paused');
      expect(html).toMatch(admin
        ? /<button[^>]*disabled=""[^>]*>Approve concept<\/button>/
        : /<button[^>]*disabled=""[^>]*>Request a concept<\/button>/);
      expect(html).toMatch(/Next action<input[^>]*disabled=""/);
      expect(html).toMatch(/Follow-up date<input[^>]*disabled=""/);
    }
  });
  it('keeps ordinary concept and follow-up controls available', () => {
    const html = render([lead({})]);
    expect(html).not.toContain('New concept requests and approvals are paused');
    expect(html).not.toMatch(/<button[^>]*disabled=""[^>]*>Request a concept<\/button>/);
    expect(html).not.toMatch(/Follow-up date<input[^>]*disabled=""/);
  });
  it('clears only the automatic marker when an explicit opt-out is cleared', () => {
    const marker = lead({contactRestriction:'OPT_OUT', nextAction:OPT_OUT_NEXT_ACTION});
    expect(canContact({...marker,...clearRecordedOptOut(marker)})).toBe(true);
    const note = {...marker,notes:'Do not contact until they request it.'};
    expect(canContact({...note,...clearRecordedOptOut(note)})).toBe(false);
    const custom = {...marker,nextAction:'Do not contact until next meeting.'};
    expect(canContact({...custom,...clearRecordedOptOut(custom)})).toBe(false);
  });
  it('tells the user saving is off while records are still loading', () => {
    expect(render([lead({})], [], false, false)).toContain('Saving is switched off');
  });
  it('shows concept approval controls to the super admin and a request button to everyone else', () => {
    expect(render([lead({})], [], true)).toContain('Approve concept');
    expect(render([lead({})], [], false)).toContain('Request a concept');
    expect(render([lead({ conceptStatus: 'REQUESTED' })], [], false)).toContain('Waiting for the super admin');
  });
  it('shows the regional price and suggests a region from the location', () => {
    expect(render([lead({ priceRegion: 'SOUTH_AFRICA' })])).toContain('R1,600');
    const html = render([lead({ location: 'Harare, Zimbabwe' })]);
    expect(html).toContain('Africa (outside South Africa)'); expect(html).toContain('Use it');
  });
});

it('keeps a quick draft tied to its original channel and stage', () => {
  const prospect = lead({});
  const email = quickDraft({ lead: prospect, stage: 'OPENING', channel: 'EMAIL', tone: 'NATURAL', cold: null });
  const chat = quickDraft({ lead: prospect, stage: 'OPENING', channel: 'WHATSAPP', tone: 'NATURAL', cold: null });
  expect(email).toMatchObject({ channel: 'EMAIL', stage: 'OPENING', sendable: true });
  expect(email.subject).not.toBe('');
  expect(chat).toMatchObject({ channel: 'WHATSAPP', subject: '' });
  expect(email.context).toBe(chat.context);
  expect(email.context).not.toBe(quickDraftContext(prospect, 'DISCOVERY', null));
  expect(email.context).not.toBe(quickDraftContext({ ...prospect, notes: 'Do not contact.' }, 'OPENING', null));
});

it('disables draft copy and save when the message body is blank', () => {
  const prospect = lead({});
  const html = renderToString(<DraftCard lead={prospect} draft={{ label: 'Draft', channel: 'EMAIL', body: '   ', subject: 'Draft subject' }}
    stage="OPENING" cold={coldSequenceStatus(prospect, [])} canSave sendable onSave={() => false} />);
  expect(html.match(/<button[^>]*disabled=""[^>]*>/g)).toHaveLength(2);
  expect(html).not.toContain('Saved to history');
});

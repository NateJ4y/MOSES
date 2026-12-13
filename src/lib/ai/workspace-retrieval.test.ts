import { describe, expect, it, vi } from 'vitest';
import { buildMosesContext, selectRelevantCollections, serializeMosesContext } from './context';
import { recordSearchTerms, retrieveWorkspaceContext } from './workspace-retrieval';
import { MOSES_COLLECTION_NAMES, type MosesCollection } from './types';

describe('workspace-wide AI context', () => {
  it('finds module data from navigation and reasonable language, and includes shared guidance', () => {
    for (const [section, collection] of [['SYSTEMS','workflows'],['DIGITAL_OPERATIONS','projects'],['CLIENT_DNA','client_dna'],['EMAIL','emails'],['WHATSAPP','integrations']] as const) {
      const selected = selectRelevantCollections('Help me here', section);
      expect(selected).toContain(collection);
      expect(selected).toEqual(expect.arrayContaining(['memory','knowledge','settings','goals_kpis']));
    }
    expect(selectRelevantCollections('What should I work on this week?')).toEqual([...MOSES_COLLECTION_NAMES]);
  });

  it('prefers older named matches, deduplicates recent rows, and keeps private preferences private', async () => {
    const read = vi.fn(async (collection: MosesCollection) => collection === 'memory' ? [
      { id:'local', ownerId:'u1', rule:'Use concise briefs' }, { id:'foreign', ownerId:'u2', rule:'Private note' },
      { id:'legacy', rule:'Shared rule' }, { id:'disabled', enabled:false, rule:'Do not apply' }
    ] : [{ id:'recent', title:'New project' }, { id:'named', title:'Named current' }]);
    const search = vi.fn(async () => [{ id:'older', title:'Named older' }, { id:'named', title:'Named current' }]);
    const records = await retrieveWorkspaceContext({ userId:'u1', collections:['projects','memory'], primary:new Set(['projects']), message:'Show me "Named older"', read, search });
    expect(records.projects?.records?.map(x => (x as {id:string}).id)).toEqual(['older','named','recent']);
    expect(records.memory?.records?.map(x => (x as {id:string}).id)).toEqual(['older','named','local','legacy']);
  });

  it('never tells the model that a failed or capped lookup is exhaustive', async () => {
    const selected: MosesCollection[] = ['projects','knowledge','memory'];
    const records = await retrieveWorkspaceContext({
      userId:'u1', collections:selected, primary:new Set(['projects']), message:'Project "Atlas Studio"',
      read: async collection => { if(collection === 'memory') throw Error('offline'); return Array.from({length:27}, (_,i) => ({id:'p'+i,title:'task'})); },
      search: async () => { throw Error('unavailable'); }
    });
    const context = buildMosesContext({activeSection:'COMMAND',collections:records});
    expect(context.collections.projects.status).toBe('truncated');
    expect(context.collections.memory.status).toBe('unavailable');
    expect(context.collections.leads.status).toBe('not_queried');
  });

  it('keeps configuration values and legacy sales scores out of the model context', () => {
    const serialized = serializeMosesContext(buildMosesContext({activeSection:'SETTINGS',collections:{
      integrations:{records:[{name:'Email', status:'NOT_CONNECTED', hostname:'private-host', arbitrary:{ hidden:'custom-private' }}]},
      settings:{records:[{tone:'concise', arbitrary:'my-private-config', providerUrl:'secret-private'}]},
      leads:{records:[{business:'QA',leadScore:99,scoreTier:'HOT',scoreExplanation:'do not show legacy score'}]}
    }}));
    for(const notAllowed of ['private-host','custom-private','my-private-config','secret-private','scoreTier','leadScore','do not show legacy score']) expect(serialized).not.toContain(notAllowed);
    expect(serialized).toContain('concise');
    expect(serialized).toContain('NOT_CONNECTED');
  });

  it('limits search tokens to an allowlisted grammar', () => {
    expect(recordSearchTerms('Please find "Atlas Studio" projects')).toContain('atlas studio');
    expect(recordSearchTerms('Look at "x),workspace_id.eq.other"').every(term=>/^[a-z0-9 ]+$/.test(term))).toBe(true);
  });
});

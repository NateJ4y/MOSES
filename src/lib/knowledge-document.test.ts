import { describe, expect, it } from 'vitest';
import { buildMosesContext } from './ai/context';
import { usableWorkspaceRecord } from './ai/workspace-retrieval';
import { reviseKnowledge, setKnowledgeArchived } from './knowledge-document';
import type { KnowledgeDoc } from '../types';

const initial: KnowledgeDoc = { id:'knowledge-qa',title:'Routing rules',content:'Prior instruction',category:'OPERATIONS',tags:['example'],lastUpdated:'2026-12-01' };
const now = new Date('2026-12-13T03:30:00Z');
describe('workspace knowledge revisions and archiving', () => {
  it('updates the existing document without losing its tags or prior copy', () => {
    const edited = reviseKnowledge(initial,{title:' Routing rules ', content:'Current instruction',category:'OPERATIONS'},now);
    expect(edited).toMatchObject({id:initial.id,tags:initial.tags,content:'Current instruction',lastUpdated:'2026-12-13'});
    expect(edited.revisions).toEqual([{title:initial.title,content:initial.content,category:initial.category,capturedAt:now.toISOString()}]);
    expect(reviseKnowledge(edited,edited,now)).toBe(edited);
  });
  it('keeps historical versions out of the Command prompt', () => {
    const edited = reviseKnowledge(initial,{...initial,content:'Current instruction'},now);
    const result = buildMosesContext({activeSection:'KNOWLEDGE',collections:{knowledge:{records:[edited]}}});
    expect(JSON.stringify(result)).toContain('Current instruction');
    expect(JSON.stringify(result)).not.toContain('Prior instruction');
  });
  it('archives the full document and restores the same ID', () => {
    const archived = setKnowledgeArchived(initial,true,now);
    expect(archived).toMatchObject({...initial,archivedAt:now.toISOString()});
    expect(usableWorkspaceRecord('knowledge',archived,'qa')).toBe(false);
    const restored = setKnowledgeArchived(archived,false,now);
    expect(restored).toMatchObject(initial);
    expect(usableWorkspaceRecord('knowledge',restored,'qa')).toBe(true);
  });
});

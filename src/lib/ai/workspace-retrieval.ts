import { isMemoryActive } from './memory-state';
import type { MosesCollection, MosesCollectionInput } from './types';

export const SEARCHABLE_RECORD_FIELDS = {
  companies: ['name', 'business', 'website', 'industry'], contacts: ['name', 'business', 'company', 'role'],
  leads: ['business', 'contactPerson', 'problem', 'potentialService'],
  clients: ['name', 'business', 'company', 'service'],
  client_dna: ['businessName', 'industry', 'description', 'goals'],
  projects: ['client', 'serviceName', 'title', 'notes'], tasks: ['title', 'business', 'client', 'notes'],
  services: ['name', 'title', 'description'], offers: ['name', 'title', 'service', 'description'],
  outreach: ['subject', 'content'], messages: ['text', 'content'], emails: ['subject', 'body'],
  research: ['title', 'query', 'topic', 'summary'], knowledge: ['title', 'content'],
  memory: ['rule', 'content', 'context'], workflows: ['name', 'title', 'description'],
  workflow_runs: ['name', 'title', 'status'], activities: ['summary', 'detail'],
  goals_kpis: ['name', 'title', 'goal', 'description'], documents: ['name', 'title', 'summary']
} as const satisfies Partial<Record<MosesCollection, readonly string[]>>;

const STOP = new Set('a an and are about all also be by can could data do does for from get give going help how i in is it its me my of on or our please record records show tell that the their them this to using was we were what when where which who why will with work workspace would you your understand know need look connect today next most week priority'.split(' '));
const MODULE_WORDS = new Set('lead leads prospect prospects project projects task tasks outreach email emails messages memory research knowledge workflow workflows delivery document documents client clients goals command moses status business'.split(' '));

export function recordSearchTerms(message: string) {
  // Only search tokens consisting of letters/digits/space; never forward raw filter syntax.
  const clean = (x: string) => x.normalize('NFKC').toLowerCase().replace(/[^a-z0-9 ]+/g, ' ').replace(/ +/g, ' ').trim();
  const quotes = [...message.slice(0, 2000).matchAll(/["“]([^"”]{3,70})["”]/g)].map(match => clean(match[1])).filter(Boolean);
  const tokens = clean(message.slice(0, 2000)).split(' ').filter(token => token.length >= 4 && !STOP.has(token) && !MODULE_WORDS.has(token));
  return [...new Set([...quotes, ...tokens.reverse()])].slice(0, 2);
}

export function usableWorkspaceRecord(collection: MosesCollection, record: unknown, userId: string) {
  if (!record || typeof record !== 'object' || Array.isArray(record)) return false;
  const row = record as Record<string, unknown>;
  if (row.archivedAt || row.status === 'ARCHIVED') return false;
  if (collection === 'memory' || collection === 'settings') {
    if (!isMemoryActive(row as { enabled?: boolean; disabled?: boolean })) return false;
    // Legacy records without owner are shared workspace rules; new personal
    // preferences may only be supplied to their authenticated owner.
    if (row.ownerId && row.ownerId !== userId) return false;
    if (row.userId && row.userId !== userId) return false;
    if (row.visibility === 'PRIVATE' && row.ownerId !== userId && row.userId !== userId) return false;
  }
  return true;
}

type Reader = (collection: MosesCollection, limit: number) => Promise<unknown[]>;
type Searcher = (collection: MosesCollection, terms: string[], limit: number) => Promise<unknown[]>;

function mergeRecords(first: unknown[], second: unknown[]) {
  const ids = new Set<string>();
  return [...first, ...second].filter(record => {
    if (!record || typeof record !== 'object') return false;
    const id = (record as Record<string, unknown>).id;
    if (typeof id !== 'string' || !id) return true;
    if (ids.has(id)) return false;
    ids.add(id); return true;
  });
}

export async function retrieveWorkspaceContext(args: {
  message: string; collections: MosesCollection[]; primary: ReadonlySet<MosesCollection>;
  userId: string; read: Reader; search: Searcher;
}): Promise<Partial<Record<MosesCollection, MosesCollectionInput>>> {
  const { message, collections, primary, userId, read, search } = args;
  const terms = recordSearchTerms(message);
  const result: Partial<Record<MosesCollection, MosesCollectionInput>> = {};
  const tasks = [...collections].sort((a,b) => Number(primary.has(b)) - Number(primary.has(a)));
  let next = 0;
  await Promise.all(Array.from({ length: Math.min(tasks.length, 6) }, async () => {
    for (;;) {
      const collection = tasks[next++];
      if (!collection) return;
      // Always read enough to know if the returned context is a sample.
      const overview = collections.length >= 18;
      const max = collection === 'messages' ? (overview ? 3 : 9) : overview ? 5 : 24;
      const wantSearch = terms.length > 0 && collection in SEARCHABLE_RECORD_FIELDS &&
        (primary.has(collection) || terms.some(term => term.includes(' ')));
      const [latest, matching] = await Promise.allSettled([
        read(collection, max + 1),
        wantSearch ? search(collection, terms, 9) : Promise.resolve([])
      ]);
      if (latest.status === 'rejected' && (matching.status === 'rejected' || !wantSearch || !matching.value.length)) {
        result[collection] = { error: true };
        continue;
      }
      const newest = latest.status === 'fulfilled' ? latest.value : [];
      const hits = matching.status === 'fulfilled' ? matching.value : [];
      const visible = (row: unknown) => usableWorkspaceRecord(collection, row, userId);
      const combined = mergeRecords(hits.filter(visible), newest.filter(visible));
      result[collection] = {
        records: combined.slice(0, max),
        fetchedCount: mergeRecords(hits, newest).length,
        sampled: latest.status === 'rejected' || (wantSearch && matching.status === 'rejected') ||
          newest.length > max || hits.length >= 9 || combined.length > max,
      };
    }
  }));
  return result;
}

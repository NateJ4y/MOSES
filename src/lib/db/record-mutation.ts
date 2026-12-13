type VaultCollection = 'knowledge' | 'memory';

type RecordMutation = { method: 'POST'; record: { id: string } } | { method: 'DELETE'; id: string };

async function mutateRecord(collection: VaultCollection | 'emails', mutation: RecordMutation) {
  const params = new URLSearchParams({ collection });
  if (mutation.method === 'DELETE') params.set('id', mutation.id);
  const response = await fetch('/api/data?' + params.toString(), mutation.method === 'POST' ? {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(mutation.record)
  } : { method: 'DELETE' });
  const body = await response.json().catch(() => null);
  const changed = body?.result;
  const id = mutation.method === 'POST' ? mutation.record.id : mutation.id;
  if (!response.ok || body?.configured !== true || !Array.isArray(changed) ||
      (mutation.method === 'POST' && !changed.some((row) => row.record_key === id))) {
    throw new Error('The database did not confirm the change. Please try again.');
  }
}

export function mutateVaultRecord(collection: VaultCollection, mutation: RecordMutation) {
  return mutateRecord(collection, mutation);
}

export function saveEmailRecord(record: { id: string }) {
  return mutateRecord('emails', { method: 'POST', record });
}

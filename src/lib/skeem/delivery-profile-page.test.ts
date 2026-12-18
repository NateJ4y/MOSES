import { expect, it } from 'vitest';
import { deliveryProfilePage } from './delivery-profile-page';

it('keeps a continuation when a full page contains no eligible profiles', () => {
  const archived = Array.from({ length: 50 }, (_, i) => {
    const id = 'client-' + String(i).padStart(3, '0');
    return { record_key: id, data: { id, archivedAt: 'yesterday', businessName: 'Archived' } };
  });
  const older = { record_key: 'client-050', data: { id: 'client-050', businessName: '  Older active profile  ' } };
  expect(deliveryProfilePage([...archived, older])).toEqual({ profiles: [], nextCursor: 'client-049' });
  expect(deliveryProfilePage([older])).toEqual({
    profiles: [{ id: 'client-050', name: 'Older active profile' }], nextCursor: null,
  });
});

it('does not return malformed records or fields beyond ID and name', () => {
  expect(deliveryProfilePage([
    { record_key: 'bad', data: { id: 'different', businessName: 'No' } },
    { record_key: 'empty', data: { id: 'empty', businessName: '  ' } },
    { record_key: 'good', data: { id: 'good', businessName: 'Client', privateNotes: 'Do not expose' } } as never,
  ])).toEqual({ profiles: [{ id: 'good', name: 'Client' }], nextCursor: null });
});

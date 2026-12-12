import { describe, expect, it } from 'vitest';
import { createHydratedWriteGuard } from './hydrated-write-guard';

describe('workspace initial load', () => {
  it('never writes an unhydrated, unchanged, or empty collection on open', () => {
    const guard = createHydratedWriteGuard();
    expect(guard.changed('projects', [])).toBe(false);
    guard.hydrate('projects', []);
    guard.hydrate('leads', [{ id: 'existing' }]);
    expect(guard.changed('projects', [])).toBe(false);
    expect(guard.changed('leads', [{ id: 'existing' }])).toBe(false);
  });
  it('queues real changes once and resets its baseline when rehydrated', () => {
    const guard = createHydratedWriteGuard();
    guard.hydrate('leads', []);
    expect(guard.changed('leads', [{ id: 'added' }])).toBe(true);
    expect(guard.changed('leads', [{ id: 'added' }])).toBe(false);
    expect(guard.changed('leads', [])).toBe(true);
    guard.hydrate('leads', [{ id: 'new baseline' }]);
    expect(guard.changed('leads', [{ id: 'new baseline' }])).toBe(false);
  });
});

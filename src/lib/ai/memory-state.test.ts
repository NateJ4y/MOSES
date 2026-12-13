import { describe, expect, it } from 'vitest';
import { isMemoryActive, setMemoryActive } from './memory-state';
import { usableWorkspaceRecord } from './workspace-retrieval';

describe('pausable workspace memory', () => {
  it('preserves the same rule and metadata while pausing and resuming it', () => {
    const original = { id:'mem-example', rule:'Fictional preference', ownerId:'u1', dateAdded:'2026-12-13', enabled: true };
    const paused = setMemoryActive(original, false);
    expect(paused).toEqual({ ...original, enabled:false, disabled:true });
    expect(isMemoryActive(paused)).toBe(false);
    expect(usableWorkspaceRecord('memory', paused, 'u1')).toBe(false);
    const resumed = setMemoryActive(paused, true);
    expect(usableWorkspaceRecord('memory', resumed, 'u1')).toBe(true);
    expect(usableWorkspaceRecord('memory', resumed, 'u2')).toBe(false);
  });
  it('keeps legacy rules active unless already disabled', () => {
    expect(isMemoryActive({})).toBe(true);
    expect(isMemoryActive({ disabled:true })).toBe(false);
    expect(isMemoryActive(setMemoryActive({ disabled:true }, true))).toBe(true);
  });
});

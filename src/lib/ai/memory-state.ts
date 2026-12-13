export interface MemoryState {
  enabled?: boolean;
  disabled?: boolean;
}

export function isMemoryActive(rule: MemoryState) {
  return rule.enabled !== false && rule.disabled !== true;
}

export function setMemoryActive<T extends MemoryState>(rule: T, enabled: boolean) {
  return { ...rule, enabled, disabled: !enabled };
}

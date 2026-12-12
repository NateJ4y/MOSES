// Hydration is a read, not a request to replace a whole database collection.
export function createHydratedWriteGuard() {
  const observed = new Map<string, string>();
  return {
    hydrate(key: string, value: unknown) {
      observed.set(key, JSON.stringify(value));
    },
    changed(key: string, value: unknown) {
      const previous = observed.get(key);
      if (previous === undefined) return false;
      const next = JSON.stringify(value);
      if (next === previous) return false;
      observed.set(key, next);
      return true;
    },
  };
}

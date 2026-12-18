export const DELIVERY_PROFILE_PAGE_SIZE = 50;
type ProfileRow = { record_key: string; data?: { id?: unknown; archivedAt?: unknown; businessName?: unknown } | null };

export function deliveryProfilePage(rows: ProfileRow[]) {
  const page = rows.slice(0, DELIVERY_PROFILE_PAGE_SIZE);
  return {
    profiles: page.flatMap(({ record_key, data }) =>
      data && data.id === record_key && /^[a-z0-9_-]{1,200}$/i.test(record_key) &&
      !data.archivedAt && typeof data.businessName === 'string' && data.businessName.trim()
        ? [{ id: record_key, name: data.businessName.trim() }]
        : []),
    nextCursor: rows.length > DELIVERY_PROFILE_PAGE_SIZE ? page.at(-1)!.record_key : null,
  };
}

import { NextResponse } from 'next/server';

// Prevent older cached clients from consuming paid speech credits.
export function POST() {
  return NextResponse.json({ error: 'Command now uses browser speech. Refresh MOSES to use it.' }, { status: 410 });
}

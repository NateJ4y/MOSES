import { NextResponse } from 'next/server';
import { dbConfigured, dbRequest } from '@/lib/db/server';

export const dynamic = 'force-dynamic';

export async function GET() {
  const groqKey = process.env.GROQ_API_KEY?.trim();
  const hasGroqKey = Boolean(groqKey && !['MY_GROQ_API_KEY', 'YOUR_GROQ_API_KEY'].includes(groqKey));

  let database: 'CONNECTED' | 'NOT_CONFIGURED' | 'ERROR' = 'NOT_CONFIGURED';
  if (dbConfigured) {
    try {
      const rows = await dbRequest('workspaces?select=id&limit=1', {
        method: 'GET',
        signal: AbortSignal.timeout(4000)
      });
      database = Array.isArray(rows) ? 'CONNECTED' : 'ERROR';
    } catch {
      database = 'ERROR';
    }
  }

  // Preserve the liveness contract. Passing these bounded checks is not proof
  // that the provider accepts the key or that all workspace operations succeed.
  return NextResponse.json({
    status: 'ONLINE',
    coreChecks: hasGroqKey && database === 'CONNECTED' ? 'PASS' : 'INCOMPLETE',
    aiCore: hasGroqKey ? 'CONFIGURED' : 'NOT_CONFIGURED',
    aiConnectivity: 'NOT_TESTED',
    database,
    version: '2.5.0-COALESCE-OS',
    uptime: typeof process.uptime === 'function' ? process.uptime() : 0
  }, { headers: { 'Cache-Control': 'no-store' } });
}

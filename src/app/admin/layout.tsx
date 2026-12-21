import type { ReactNode } from 'react';
import { redirect } from 'next/navigation';
import { getAuthenticatedUser, isPlatformAdmin } from '@/lib/db/server';

export const dynamic = 'force-dynamic';

export default async function AdminLayout({ children }: { children: ReactNode }) {
  let unavailable = false;
  try {
    const user = await getAuthenticatedUser();
    if (user && await isPlatformAdmin(user.id)) return children;
    if (user) return <UnavailableAdmin />;
  } catch {
    unavailable = true;
  }
  if (unavailable) return <UnavailableAdmin unavailable />;
  redirect('/login');
}

function UnavailableAdmin({ unavailable = false }: { unavailable?: boolean }) {
  return (
    <main className="min-h-screen bg-zinc-50 text-zinc-900 p-6">
      <h1 className="text-xl font-bold">Platform administration</h1>
      <p role="alert" className="mt-4">{unavailable ? 'Could not verify admin access. Try again shortly.' : 'Platform administrator access required.'}</p>
      <a href="/" className="mt-4 inline-block underline">Back to MOSES</a>
    </main>
  );
}

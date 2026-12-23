import { NextResponse } from 'next/server';
import { createClient } from '@/lib/supabase/server';
import {confirmedSignOut} from '../../../../lib/auth/session-exit';

export async function POST() {
  const ok=await confirmedSignOut(async()=> (await createClient()).auth.signOut());
  return NextResponse.json(ok?{ok:true}:{ok:false,error:'Could not confirm sign-out. Please retry.'},
    {status:ok?200:503,headers:{'Cache-Control':'private, no-store'}});
}

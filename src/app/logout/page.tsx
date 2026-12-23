'use client';

import { useEffect, useRef, useState } from 'react';
import { localAuthRedirect } from '../../lib/auth/local-redirect';
import { confirmedSignOut } from '../../lib/auth/session-exit';
import { createClient } from '@/lib/supabase/client';

export default function LogoutPage() {
  const [attempt,setAttempt]=useState(0);
  const [failed,setFailed]=useState(false);
  // React's Strict Mode effect replay must observe the same pending sign-out.
  const flight=useRef<Promise<boolean>|null>(null);
  useEffect(() => {
    let cancelled=false;
    const pending=flight.current??=confirmedSignOut(()=>createClient().auth.signOut());
    void pending.then(ok=>{
      if(cancelled)return;
      if(!ok){setFailed(true);return;}
      const requested = new URLSearchParams(window.location.search).get('next');
      try{window.location.replace(localAuthRedirect(requested,'/login'));}
      catch{setFailed(true);}
    });
    return()=>{cancelled=true;};
  }, [attempt]);

  function retry(){
    if(!failed)return;
    flight.current=null;
    setFailed(false);
    setAttempt(n=>n+1);
  }

  return (
    <main className="min-h-screen bg-black text-white flex items-center justify-center p-6">
      <div className="max-w-sm text-center space-y-4">
        <div className="text-xs tracking-[0.3em] text-zinc-500">MOSES // COALESCE OS</div>
        {failed ? <>
          <p role="alert" className="text-sm text-amber-200">We could not confirm sign-out. Retry before signing in as another account.</p>
          <button type="button" onClick={retry} className="bg-white text-black rounded px-4 py-2 min-h-11 text-sm font-semibold">Retry sign-out</button>
        </> : <p role="status" className="text-sm text-zinc-300">TERMINATING SESSION...</p>}
      </div>
    </main>
  );
}

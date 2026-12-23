'use client';

import { useEffect, useRef, useState, type FormEvent } from 'react';
import {confirmedRequest,parseRequestSnapshot,refreshedDraft,requestPayload,type RequestSnapshot} from './request-state';

export default function WorkspaceRequestPage() {
  const [snapshot,setSnapshot]=useState<RequestSnapshot|null>(null);
  const [name,setName]=useState('');
  const [ready,setReady]=useState(false);
  const [sending,setSending]=useState(false);
  const [signedOut,setSignedOut]=useState(false);
  const [error,setError]=useState('');
  const [attempt,setAttempt]=useState(0);
  const latest=useRef<RequestSnapshot|null>(null);
  const draft=useRef('');
  const busy=useRef(false);
  const controller=useRef<AbortController|null>(null);
  const updateName=(value:string)=>{draft.current=value;setName(value);};

  useEffect(()=>{
    const abort=new AbortController();controller.current=abort;
    setReady(false);setError('');setSignedOut(false);
    void(async()=>{
      try{
        const response=await fetch('/api/workspace-request',{cache:'no-store',signal:AbortSignal.any([abort.signal,AbortSignal.timeout(10000)])});
        const data=await response.json().catch(()=>null);
        if(abort.signal.aborted)return;
        if(response.status===401){
          latest.current=null;setSnapshot(null);updateName('');setSignedOut(true);return;
        }
        const current=response.ok?parseRequestSnapshot(data):null;
        if(!current)throw new Error('Cannot verify workspace request');
        updateName(refreshedDraft(latest.current,current,draft.current));
        latest.current=current;setSnapshot(current);setReady(true);
      }catch{
        if(!abort.signal.aborted)setError('Could not check your workspace request. Check your connection and try again.');
      }
    })();
    return()=>abort.abort();
  },[attempt]);

  function refresh(){
    if(busy.current)return;
    setReady(false);setAttempt(n=>n+1);
  }
  async function submit(event:FormEvent){
    event.preventDefault();
    const bound=latest.current;
    if(busy.current||!ready||!bound)return;
    const payload=requestPayload(bound,name);
    if(!payload){setError('Choose a valid workspace name.');return;}
    busy.current=true;setSending(true);setError('');
    const abort=controller.current;
    try{
      if(!abort||abort.signal.aborted)return;
      const response=await fetch('/api/workspace-request',{method:'POST',cache:'no-store',headers:{'Content-Type':'application/json'},
        body:JSON.stringify(payload),signal:AbortSignal.any([abort.signal,AbortSignal.timeout(12000)])});
      const data=await response.json().catch(()=>null);
      if(abort.signal.aborted)return;
      if(response.status===401){latest.current=null;setSnapshot(null);updateName('');setSignedOut(true);setReady(false);return;}
      const stored=response.ok?confirmedRequest(data,bound.userId):null;
      if(!stored)throw new Error('Unconfirmed request');
      // Recheck the currently signed-in subject after the write, also allowing
      // an admin decision that arrived between the save and this read.
      const check=await fetch('/api/workspace-request',{cache:'no-store',signal:AbortSignal.any([abort.signal,AbortSignal.timeout(10000)])});
      const latestData=await check.json().catch(()=>null);
      if(abort.signal.aborted)return;
      if(check.status===401){latest.current=null;setSnapshot(null);updateName('');setSignedOut(true);setReady(false);return;}
      const current=check.ok?parseRequestSnapshot(latestData):null;
      if(!current||current.userId!==bound.userId||!current.request)throw new Error('Request status changed');
      latest.current=current;setSnapshot(current);
    }catch{
      if(!abort?.signal.aborted){
        // A failed response may follow a successful write. Refresh the status
        // before offering another submission; never automatically replay.
        setReady(false);setError('We could not confirm your request. Check its current status before trying again.');
      }
    }finally{busy.current=false;if(!abort?.signal.aborted)setSending(false);}
  }
  const request=ready?snapshot?.request:null;
  const fromSignup=!!snapshot?.signupName;

  return (
    <main className="min-h-screen bg-black text-white p-6 flex items-center justify-center">
      <div className="w-full max-w-md border border-white/20 p-6 space-y-4">
        <h1 className="text-xl font-semibold">Your private workspace</h1>
        {error&&<><p role="alert" className="text-red-400">{error}</p>{!ready&&<button type="button" onClick={refresh} className="underline text-sm min-h-11">Check request status</button>}</>}
        {signedOut?<p role="status">Sign in to check your private workspace. <a href="/login?next=%2Fworkspace-request" className="underline">Go to sign in</a></p>:
         !ready&&!error&&<p role="status">Checking your workspace request…</p>}
        {request&&<><p role="status">
          {request.status==='pending'?<>Waiting for admin approval for <strong>{request.requested_name}</strong>.</>:
            request.status==='approved'?<>Your private workspace request is approved. Open MOSES to view your current access.</>:
            <>The request for <strong>{request.requested_name}</strong> was declined. Contact your administrator if you need help.</>}
        </p><button type="button" className="min-h-11 underline text-sm" onClick={refresh}>Refresh status</button></>}
        {ready&&!request&&snapshot&&!snapshot.emailVerified&&<p role="status">Verify your email before requesting access. Check your inbox and Spam folder for the confirmation email.</p>}
        {ready&&!request&&snapshot?.emailVerified&&(
          <form onSubmit={submit} className="space-y-3">
            <p className="text-sm">{fromSignup?'We’ll use the name you chose at signup.':'Choose the name of your private workspace.'} You’ll get access once the platform admin approves it.</p>
            <label className="block text-sm" htmlFor="private-name">Workspace name</label>
            <input id="private-name" value={name} onChange={e=>updateName(e.target.value)} readOnly={fromSignup} disabled={sending}
              maxLength={120} required className="w-full bg-black border border-white/30 px-3 py-2"/>
            <button disabled={sending||!requestPayload(snapshot,name)} className="bg-white text-black px-4 py-2 font-semibold disabled:opacity-50">
              {sending?'Requesting…':'Request workspace'}
            </button>
            {fromSignup&&name.length>120&&<p role="alert" className="text-sm text-red-400">Your saved name is too long. Contact your administrator for help.</p>}
          </form>
        )}
        <a href="/" className="underline text-sm">Back to MOSES</a>
      </div>
    </main>
  );
}

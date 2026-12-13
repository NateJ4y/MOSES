import { expect, it, vi } from 'vitest';
import { getPlayback, setVoiceMuted, speakText, stopSpeaking, unlockDeepVoice } from './speech';

it('loads only the deep model, waits for browser permission, starts, and ignores stale audio after Stop', async () => {
  let worker: {onmessage?: (e:{data:unknown})=>Promise<void>; record?:{id:number;text:string}}|undefined;
  let allow = false;
  const start=vi.fn(),stop=vi.fn(),browserVoice=vi.fn();
  class TestContext {
    state='suspended';
    destination={};
    async resume() { if (allow) this.state='running'; }
    async decodeAudioData() { return {}; }
    createBufferSource() { return {connect:vi.fn(),disconnect:vi.fn(),start,stop}; }
  }
  class TestWorker {
    onmessage?: (e:{data:unknown})=>Promise<void>;
    record?: {id:number;text:string};
    constructor(){ worker=this; }
    postMessage(data:{id:number;text:string}){this.record=data;}
  }
  vi.stubGlobal('window',{speechSynthesis:{speak:browserVoice}});
  vi.stubGlobal('AudioContext',TestContext);
  vi.stubGlobal('Worker',TestWorker);
  try {
    expect(speakText('Hello MOSES.')).toBe(true);
    expect(getPlayback().state).toBe('loading');
    const id=worker!.record!.id;
    await worker!.onmessage!({data:{id,wav:new ArrayBuffer(0)}});
    expect(getPlayback().state).toBe('awaiting');
    expect(start).not.toHaveBeenCalled();
    allow=true;
    unlockDeepVoice();
    await Promise.resolve();
    await Promise.resolve();
    expect(getPlayback().state).toBe('speaking');
    expect(start).toHaveBeenCalledOnce();
    stopSpeaking();
    expect(stop).toHaveBeenCalledOnce();
    await worker!.onmessage!({data:{id,wav:new ArrayBuffer(0)}});
    expect(getPlayback().state).toBe('idle');
    expect(browserVoice).not.toHaveBeenCalled();
    setVoiceMuted(true);
    expect(speakText('Do not speak this.')).toBe(false);
  } finally { stopSpeaking(); setVoiceMuted(false); vi.unstubAllGlobals(); }
});

it('keeps the reply on screen if deep voice is unavailable without a fallback voice',()=>{
  const speak=vi.fn();
  vi.stubGlobal('window',{speechSynthesis:{speak}});
  vi.stubGlobal('Worker',undefined);
  try {
    expect(speakText('Read this.')).toBe(false);
    expect(getPlayback().state).toBe('error');
    expect(speak).not.toHaveBeenCalled();
  } finally { stopSpeaking(); vi.unstubAllGlobals(); }
});

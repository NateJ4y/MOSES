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

it('terminates a cold worker on Stop, ignores its late events, and starts fresh on request', async () => {
  vi.resetModules();
  const voice = await import('./speech');
  const workers: FakeWorker[] = [];
  class FakeWorker {
    onmessage?: (event: { data: unknown }) => Promise<void>;
    onerror?: () => void;
    postMessage = vi.fn();
    terminate = vi.fn();
    constructor() { workers.push(this); }
  }
  class FakeContext {
    state = 'suspended';
    resume = async () => {};
    decodeAudioData = async () => ({});
  }
  vi.stubGlobal('window', {});
  vi.stubGlobal('AudioContext', FakeContext);
  vi.stubGlobal('Worker', FakeWorker);
  try {
    voice.speakText('Opening the dashboard.');
    const [cold] = workers;
    const firstId = cold.postMessage.mock.calls[0][0].id;
    await cold.onmessage!({ data: { id: firstId, progress: 5 } });
    voice.stopSpeaking();
    expect(cold.terminate).toHaveBeenCalledOnce();
    expect(voice.getPlayback().state).toBe('idle');
    voice.speakText('Try again.');
    const fresh = workers[1];
    const newId = fresh.postMessage.mock.calls[0][0].id;
    await cold.onmessage!({ data: { id: firstId, wav: new ArrayBuffer(0) } });
    cold.onerror!();
    expect(fresh.terminate).not.toHaveBeenCalled();
    expect(voice.getPlayback().state).toBe('loading');
    await fresh.onmessage!({ data: { id: newId, wav: new ArrayBuffer(0) } });
    expect(voice.getPlayback().state).toBe('awaiting');
    voice.stopSpeaking();
    expect(fresh.terminate).not.toHaveBeenCalled();
    voice.speakText('Use the warm model.');
    expect(workers).toHaveLength(2);
    expect(fresh.postMessage).toHaveBeenCalledTimes(2);
  } finally {
    voice.stopSpeaking();
    vi.unstubAllGlobals();
  }
});

it('keeps an explicit device mute across a fresh page without starting a worker', async () => {
  vi.resetModules();
  const prefs = new Map<string, string>();
  const storage = {
    setItem: (key: string, value: string) => prefs.set(key, value),
    getItem: (key: string) => prefs.get(key) ?? null,
  };
  const create = vi.fn();
  vi.stubGlobal('window', { localStorage: storage });
  vi.stubGlobal('AudioContext', function () { create(); });
  vi.stubGlobal('Worker', function () { create(); });
  try {
    const before = await import('./speech');
    expect(before.isVoiceMuted()).toBe(false);
    before.setVoiceMuted(true);
    vi.resetModules();
    const after = await import('./speech');
    expect(after.isVoiceMuted()).toBe(true);
    expect(after.speakText('Dashboard greeting.')).toBe(false);
    expect(create).not.toHaveBeenCalled();
    after.setVoiceMuted(false);
    vi.resetModules();
    const unmuted = await import('./speech');
    expect(unmuted.isVoiceMuted()).toBe(false);
  } finally {
    vi.unstubAllGlobals();
  }
});

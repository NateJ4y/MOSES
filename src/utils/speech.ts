import { conciseSpeech } from '../lib/spoken-reply';

// Web Speech Recognition & Speech Synthesis Utility

export interface SpeechRecognitionResultState {
  isListening: boolean;
  transcript: string;
  isSupported: boolean;
  error: string | null;
}

let recognitionInstance: any = null;
let recognitionActive = false;
let recognitionSession = 0;
let accumulatedFinalTranscript = '';

let activeCallbacks: {
  onResult: (text: string, isFinal: boolean) => void;
  onEnd: () => void;
  onError: (err: string) => void;
} | null = null;

export function isSpeechRecognitionSupported(): boolean {
  if (typeof window === 'undefined') return false;
  return Boolean((window as any).SpeechRecognition || (window as any).webkitSpeechRecognition);
}

function launchRecognitionSession(session: number): boolean {
  if (!recognitionActive || !activeCallbacks || session !== recognitionSession) return false;

  try {
    const SpeechRecognitionClass = (window as any).SpeechRecognition || (window as any).webkitSpeechRecognition;
    const instance = new SpeechRecognitionClass();
    recognitionInstance = instance;
    instance.continuous = true;
    instance.interimResults = true;
    instance.lang = 'en-US';

    instance.onresult = (event: any) => {
      if (session !== recognitionSession || !activeCallbacks) return;
      let interimTranscript = '';
      const firstChangedResult = typeof event.resultIndex === 'number' ? event.resultIndex : 0;

      for (let i = firstChangedResult; i < event.results.length; i++) {
        const result = event.results[i];
        const phrase = result?.[0]?.transcript?.trim() || '';
        if (!phrase) continue;
        if (result.isFinal) {
          accumulatedFinalTranscript = [accumulatedFinalTranscript, phrase].filter(Boolean).join(' ');
        } else {
          interimTranscript = [interimTranscript, phrase].filter(Boolean).join(' ');
        }
      }

      const combinedTranscript = [accumulatedFinalTranscript, interimTranscript].filter(Boolean).join(' ').trim();
      activeCallbacks.onResult(combinedTranscript, !interimTranscript);
    };

    instance.onerror = (event: any) => {
      if (session !== recognitionSession || !activeCallbacks) return;
      const error = event.error || 'Microphone capture error';
      console.warn('Speech recognition error:', error);

      // Browsers commonly emit no-speech when the user pauses. Keep the
      // session alive for recoverable errors; stop only for real permission/
      // device failures.
      const fatalErrors = ['not-allowed', 'service-not-allowed', 'audio-capture'];
      if (fatalErrors.includes(error)) {
        recognitionActive = false;
        const callbacks = activeCallbacks;
        activeCallbacks = null;
        recognitionInstance = null;
        callbacks?.onError(error);
        try { instance.abort(); } catch {}
      }
    };

    instance.onend = () => {
      if (session !== recognitionSession) return;

      if (recognitionActive && activeCallbacks) {
        // SpeechRecognition implementations (including Chromium-based
        // browsers) can end a continuous session after silence. Restart it
        // while the user still intends to record.
        window.setTimeout(() => {
          if (recognitionActive && session === recognitionSession) {
            launchRecognitionSession(session);
          }
        }, 300);
        return;
      }

      recognitionInstance = null;
      const callbacks = activeCallbacks;
      activeCallbacks = null;
      callbacks?.onEnd();
    };

    instance.start();
    return true;
  } catch (err: any) {
    console.error('Failed to start speech recognition:', err);
    if (session === recognitionSession) {
      recognitionActive = false;
      const callbacks = activeCallbacks;
      activeCallbacks = null;
      callbacks?.onError(err.message || 'Could not start live speech recognition.');
      recognitionInstance = null;
    }
    return false;
  }
}

export function startSpeechRecognition(
  onResult: (text: string, isFinal: boolean) => void,
  onEnd: () => void,
  onError: (err: string) => void
): boolean {
  if (!isSpeechRecognitionSupported()) {
    onError('Live speech recognition is not supported in this browser.');
    return false;
  }

  // Invalidate any previous recognition session before starting a new one.
  recognitionActive = false;
  recognitionSession += 1;
  const session = recognitionSession;
  try { recognitionInstance?.abort(); } catch {}

  accumulatedFinalTranscript = '';
  activeCallbacks = { onResult, onEnd, onError };
  recognitionActive = true;
  return launchRecognitionSession(session);
}

export function stopSpeechRecognition() {
  recognitionActive = false;
  // Keep the session id until the browser fires onend so the final callback
  // can run; a subsequent start increments it and invalidates this instance.
  if (recognitionInstance) {
    try {
      recognitionInstance.stop();
    } catch {
      recognitionInstance = null;
      const callbacks = activeCallbacks;
      activeCallbacks = null;
      callbacks?.onEnd();
    }
  } else if (activeCallbacks) {
    const callbacks = activeCallbacks;
    activeCallbacks = null;
    callbacks.onEnd();
  }
}

export const speechRecognizer = {
  start: (onResult: (text: string, isFinal?: boolean) => void, onError: (err: string) => void) => {
    return startSpeechRecognition(
      (text, isFinal) => onResult(text, isFinal),
      () => {},
      onError
    );
  },
  stop: () => {
    stopSpeechRecognition();
  }
};

type Playback = { state: 'idle' | 'loading' | 'awaiting' | 'speaking' | 'error'; message?: string };
let playback: Playback = { state: 'idle' };
const observers = new Set<() => void>();
export const getPlayback = () => playback;
export function observePlayback(listener: () => void) {
  observers.add(listener);
  return () => { observers.delete(listener); };
}
function publish() { for (const listener of observers) listener(); }
function setPlayback(next: Playback) { playback = next; publish(); }

let speechGeneration = 0;
const voiceMuteKey = 'moses.voice.muted';
let localMute: boolean | undefined;
export function isVoiceMuted(): boolean {
  if (localMute !== undefined) return localMute;
  try { return typeof window !== 'undefined' && window.localStorage?.getItem(voiceMuteKey) === 'true'; }
  catch { return false; }
}
let worker: Worker | null = null;
// Keep the warmed model for normal stops. A cold stop must end the worker
// because it owns both the model fetch and first synthesis.
let workerHasAudio = false;
let audioContext: AudioContext | null = null;
let source: AudioBufferSourceNode | null = null;
let waiting: { generation: number; buffer: AudioBuffer } | null = null;
const unavailable = 'Deep voice is unavailable. The reply is still on screen.';

function resetPlayback() {
  speechGeneration += 1;
  waiting = null;
  if (source) { try { source.stop(); } catch {} source.disconnect(); source = null; }
  setPlayback({ state: 'idle' });
}

export function stopSpeaking() {
  if (worker && !workerHasAudio) {
    const coldWorker = worker;
    worker = null;
    coldWorker.terminate();
  }
  resetPlayback();
}

export function setVoiceMuted(value: boolean) {
  localMute = value;
  try { if (typeof window !== 'undefined') window.localStorage?.setItem(voiceMuteKey, String(value)); }
  catch { /* Storage can be unavailable; keep the choice for this page. */ }
  if (value) stopSpeaking();
  else publish();
}

function playReadyAudio() {
  const ctx = audioContext;
  const request = waiting;
  if (!request || request.generation !== speechGeneration || isVoiceMuted() || !ctx || ctx.state !== 'running') return;
  waiting = null;
  try {
    const next = ctx.createBufferSource();
    next.buffer = request.buffer;
    next.connect(ctx.destination);
    next.onended = () => {
      if (request.generation === speechGeneration) { source = null; setPlayback({ state: 'idle' }); }
      next.disconnect();
    };
    source = next;
    next.start();
    setPlayback({ state: 'speaking' });
  } catch {
    setPlayback({ state: 'error', message: unavailable });
  }
}

// Use from a real dashboard interaction when the browser suspends autoplay.
export function unlockDeepVoice() {
  const ctx = audioContext;
  if (!ctx || isVoiceMuted()) return;
  if (ctx.state === 'running') { playReadyAudio(); return; }
  try { void ctx.resume().then(playReadyAudio).catch(() => {}); } catch {}
}

function neuralSpeak(text: string, generation: number): boolean {
  const failed = () => {
    if (generation === speechGeneration) setPlayback({ state: 'error', message: unavailable });
  };
  if (typeof AudioContext === 'undefined' || typeof Worker === 'undefined') { failed(); return false; }
  try {
    const ctx = audioContext ??= new AudioContext();
    unlockDeepVoice();
    if (!worker) {
      worker = new Worker(new URL('./natural-voice.worker.ts', import.meta.url), { type: 'module' });
      workerHasAudio = false;
    }
    const currentWorker = worker;
    currentWorker.onerror = () => {
      if (worker !== currentWorker) return;
      worker = null;
      workerHasAudio = false;
      currentWorker.terminate();
      failed();
    };
    currentWorker.onmessage = async ({ data }) => {
      if (worker !== currentWorker) return;
      if (data.wav instanceof ArrayBuffer) workerHasAudio = true;
      if (data.id !== speechGeneration || data.id !== generation) return;
      if (data.error) { failed(); return; }
      if (typeof data.progress === 'number') {
        setPlayback({ state: 'loading', message: 'Downloading the deep voice… ' + data.progress + '%' });
        return;
      }
      try {
        const buffer = await ctx.decodeAudioData(data.wav);
        if (generation !== speechGeneration) return;
        waiting = {generation, buffer};
        if (ctx.state === 'running') playReadyAudio();
        else setPlayback({ state: 'awaiting', message: 'Deep voice is ready. Tap Enable sound to hear it.' });
      } catch { failed(); }
    };
    currentWorker.postMessage({ id: generation, text });
    return true;
  } catch { failed(); return false; }
}

export function speakText(text: string, enabled = true): boolean {
  if (!enabled || isVoiceMuted() || typeof window === 'undefined') return false;
  const cleaned = conciseSpeech(text);
  if (!cleaned) return false;
  resetPlayback();
  setPlayback({ state: 'loading', message: 'Getting the deep voice ready…' });
  return neuralSpeak(cleaned, speechGeneration);
}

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

type Playback = { state: 'idle' | 'loading' | 'speaking' | 'error'; message?: string };
let playback: Playback = { state: 'idle' };
const observers = new Set<() => void>();
export const getPlayback = () => playback;
export function observePlayback(listener: () => void) {
  observers.add(listener);
  return () => { observers.delete(listener); };
}
function setPlayback(next: Playback) {
  playback = next;
  for (const listener of observers) listener();
}
let speechGeneration = 0;
let naturalVoice = false;
export const isNaturalVoiceEnabled = () => naturalVoice;
let worker: Worker | null = null;
let audioContext: AudioContext | null = null;
let source: AudioBufferSourceNode | null = null;

export function isSpeechSynthesisSupported(): boolean {
  return typeof window !== 'undefined' && 'speechSynthesis' in window && typeof SpeechSynthesisUtterance !== 'undefined';
}

export function stopSpeaking() {
  speechGeneration += 1;
  if (isSpeechSynthesisSupported()) window.speechSynthesis.cancel();
  if (source) { try { source.stop(); } catch {} source.disconnect(); source = null; }
  setPlayback({ state: 'idle' });
}

export function useNaturalVoice(enabled: boolean) {
  stopSpeaking();
  naturalVoice = enabled;
  if (enabled && typeof AudioContext !== 'undefined') {
    try {
      audioContext ??= new AudioContext();
      void audioContext.resume().catch(() => {});
    } catch {}
  }
}

export function chooseSpeechVoice<T extends Pick<SpeechSynthesisVoice, 'lang' | 'name' | 'localService'>>(voices: readonly T[]): T | null {
  const english = voices.filter(voice => /^en(-|$)/i.test(voice.lang));
  const male = /\b(male|daniel|george|guy|ryan|david|james|thomas|oliver|mark|gordon|liam|aaron|alex|reeder)\b/i;
  const natural = /natural|neural|premium|enhanced/i;
  return english.find(voice => male.test(voice.name) && natural.test(voice.name))
    ?? english.find(voice => male.test(voice.name) && voice.localService && /^en-ZA$/i.test(voice.lang))
    ?? english.find(voice => male.test(voice.name) && voice.localService)
    ?? english.find(voice => male.test(voice.name))
    ?? english.find(voice => voice.localService && /^en-ZA$/i.test(voice.lang))
    ?? english.find(voice => voice.localService && natural.test(voice.name))
    ?? english.find(voice => voice.localService)
    ?? english[0] ?? null;
}

function browserSpeak(text: string, generation: number, pitch: number, rate: number) {
  const utterance = new SpeechSynthesisUtterance(text);
  const voice = chooseSpeechVoice(window.speechSynthesis.getVoices());
  utterance.pitch = pitch;
  utterance.rate = rate;
  utterance.lang = voice?.lang || 'en-GB';
  if (voice) utterance.voice = voice;
  utterance.onstart = () => { if (generation === speechGeneration) setPlayback({ state: 'speaking' }); };
  utterance.onend = () => { if (generation === speechGeneration) setPlayback({ state: 'idle' }); };
  utterance.onerror = () => {
    if (generation === speechGeneration) setPlayback({ state: 'error', message: 'Your browser couldn’t play this voice. The reply is still on screen.' });
  };
  window.speechSynthesis.speak(utterance);
}

function neuralSpeak(text: string, generation: number) {
  const ctx = audioContext;
  const failed = () => {
    if (generation === speechGeneration) setPlayback({ state: 'error', message: 'Deep voice couldn’t play. Try again, or switch to browser voice.' });
  };
  if (!ctx || typeof Worker === 'undefined') { failed(); return; }
  try {
    worker ??= new Worker(new URL('./natural-voice.worker.ts', import.meta.url), { type: 'module' });
    worker.onerror = () => { worker?.terminate(); worker = null; failed(); };
    worker.onmessage = async ({ data }) => {
      if (data.id !== speechGeneration || data.id !== generation) return;
      if (data.error) { failed(); return; }
      if (typeof data.progress === 'number') {
        setPlayback({ state: 'loading', message: 'Downloading the deep voice… ' + data.progress + '%' });
        return;
      }
      try {
        const buffer = await ctx.decodeAudioData(data.wav);
        if (generation !== speechGeneration) return;
        if (ctx.state !== 'running') { failed(); return; }
        const next = ctx.createBufferSource();
        next.buffer = buffer;
        next.connect(ctx.destination);
        next.onended = () => {
          if (generation === speechGeneration) { source = null; setPlayback({ state: 'idle' }); }
          next.disconnect();
        };
        source = next;
        next.start();
        setPlayback({ state: 'speaking' });
      } catch { failed(); }
    };
    worker.postMessage({ id: generation, text });
  } catch { failed(); }
}

export function speakText(text: string, enabled = true, pitch = 0.88, rate = 0.97): boolean {
  if (!enabled || typeof window === 'undefined') return false;
  const cleaned = conciseSpeech(text);
  if (!cleaned) return false;
  stopSpeaking();
  const generation = speechGeneration;
  setPlayback({ state: 'loading', message: naturalVoice ? 'Getting the deep voice ready…' : 'Getting playback ready…' });
  if (naturalVoice) neuralSpeak(cleaned, generation);
  else if (isSpeechSynthesisSupported()) {
    try { browserSpeak(cleaned, generation, pitch, rate); }
    catch { setPlayback({ state: 'error', message: 'Browser voice couldn’t start. The reply is still on screen.' }); return false; }
  } else {
    setPlayback({ state: 'error', message: 'This browser does not provide speech playback. The reply is still on screen.' });
    return false;
  }
  return true;
}

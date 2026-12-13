import { expect, it, vi } from 'vitest';
import { chooseSpeechVoice, speakText } from './speech';

it('prefers a local South African English voice without depending on a vendor', () => {
  const library = [
    { lang: 'en-GB', name: 'Remote Neural', localService: false },
    { lang: 'en-US', name: 'Local Default', localService: true },
    { lang: 'en-ZA', name: 'Local ZA', localService: true },
  ];
  expect(chooseSpeechVoice(library)?.name).toBe('Local ZA');
  expect(chooseSpeechVoice(library.slice(0, 2))?.name).toBe('Local Default');
});

it('uses speech synthesis directly and never calls a server', () => {
  const fetch = vi.fn(), speak = vi.fn();
  vi.stubGlobal('fetch', fetch);
  vi.stubGlobal('window', { speechSynthesis: { getVoices: () => [], speak, cancel: vi.fn() } });
  vi.stubGlobal('SpeechSynthesisUtterance', class { constructor(public text: string) {} });
  try {
    expect(speakText('Hello MOSES.')).toBe(true);
    expect(speak).toHaveBeenCalledWith(expect.objectContaining({ text: 'Hello MOSES.' }));
    expect(fetch).not.toHaveBeenCalled();
  } finally { vi.unstubAllGlobals(); }
});

it('reports browser playback failure and ignores old events after Stop', async () => {
  const { getPlayback, stopSpeaking } = await import('./speech');
  let captured: { onstart?: () => void; onerror?: () => void } | undefined;
  const cancel = vi.fn();
  vi.stubGlobal('window', { speechSynthesis: { getVoices: () => [], speak: (u: object) => { captured = u; }, cancel } });
  vi.stubGlobal('SpeechSynthesisUtterance', class {});
  try {
    speakText('A natural line.');
    expect(getPlayback().state).toBe('loading');
    captured?.onstart?.();
    expect(getPlayback().state).toBe('speaking');
    captured?.onerror?.();
    expect(getPlayback().state).toBe('error');
    stopSpeaking();
    captured?.onstart?.();
    expect(getPlayback().state).toBe('idle');
    expect(cancel).toHaveBeenCalled();
  } finally { vi.unstubAllGlobals(); }
});

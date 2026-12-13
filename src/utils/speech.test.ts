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

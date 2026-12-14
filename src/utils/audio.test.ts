import { afterEach, expect, it, vi } from 'vitest';

afterEach(() => { vi.unstubAllGlobals(); vi.resetModules(); });

function installBrowser() {
  const stored = new Map<string, string>();
  const browser = new EventTarget();
  const getItem = vi.fn((key: string) => stored.get(key) ?? null);
  const setItem = vi.fn((key: string, value: string) => { stored.set(key, value); });
  const audio = vi.fn();
  vi.stubGlobal('window', Object.assign(browser, { localStorage: { getItem, setItem }, AudioContext: audio }));
  return { browser, audio, stored, setItem };
}

it('shares one browser preference, prevents muted playback, and keeps it on reload', async () => {
  const { audio, stored } = installBrowser();
  const first = await import('./audio');
  const header = vi.fn();
  const settings = vi.fn();
  const unsubscribeHeader = first.observeAudioEnabled(header);
  const unsubscribeSettings = first.observeAudioEnabled(settings);
  expect(first.isAudioEnabled()).toBe(true);
  first.setAudioEnabled(false);
  expect(first.isAudioEnabled()).toBe(false);
  expect(header).toHaveBeenCalledOnce();
  expect(settings).toHaveBeenCalledOnce();
  first.playCyberSound('click');
  expect(audio).not.toHaveBeenCalled();
  expect(stored.get('moses.effects.enabled')).toBe('false');
  expect(stored.has('moses.voice.muted')).toBe(false);
  unsubscribeHeader();
  unsubscribeSettings();
  vi.resetModules();
  const reloaded = await import('./audio');
  expect(reloaded.isAudioEnabled()).toBe(false);
  reloaded.setAudioEnabled(true);
  expect(reloaded.isAudioEnabled()).toBe(true);
});

it('still mutes for the current page when storage refuses writes', async () => {
  const { setItem, audio } = installBrowser();
  setItem.mockImplementation(() => { throw new Error('Storage blocked'); });
  const effects = await import('./audio');
  effects.setAudioEnabled(false);
  expect(effects.isAudioEnabled()).toBe(false);
  effects.playCyberSound('boot');
  expect(audio).not.toHaveBeenCalled();
});

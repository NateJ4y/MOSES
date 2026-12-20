import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';
import { CommandFeedView } from './CommandFeedView';

const props: React.ComponentProps<typeof CommandFeedView> = {
  messages: [], profileName: 'QA', onSendMessage: vi.fn(), currentChat: null,
  recentChats: [], chatSaveError: '', onNewChat: vi.fn(), onSelectChat: vi.fn(),
  isProcessing: false, isListening: false, isLiveMode: false, onToggleVoiceMode: vi.fn(),
  isTranscribing: false, hasRecordedAudio: false, onToggleVoice: vi.fn(), onSendVoice: vi.fn(),
  voiceStatus: '', voiceTranscript: '', onVoiceTranscriptChange: vi.fn()
};

describe('Command composer accessibility', () => {
  it('keeps a stable message label while the placeholder changes with recording', () => {
    for (const isListening of [true, false]) {
      const html = renderToStaticMarkup(<CommandFeedView {...props} isListening={isListening} />);
      expect(html).toMatch(/<textarea[^>]* aria-label="Message to MOSES"/);
    }
  });

  it('exposes the active voice input mode and announces recording status', () => {
    for (const isLiveMode of [true, false]) {
      const html = renderToStaticMarkup(<CommandFeedView {...props} isLiveMode={isLiveMode} voiceStatus="Recording" />);
      expect(html).toContain('role="group" aria-label="Voice input mode"');
      expect(html).toMatch(new RegExp('aria-pressed="' + !isLiveMode + '"[^>]*>Record'));
      expect(html).toMatch(new RegExp('aria-pressed="' + isLiveMode + '"[^>]*>Live'));
      expect(html).toMatch(/<p role="status"[^>]*>Recording<\/p>/);
    }
  });
});

describe('Command suggested prompts', () => {
  const promptButtons = (propsForRender: React.ComponentProps<typeof CommandFeedView>) => {
    const html = renderToStaticMarkup(<CommandFeedView {...propsForRender} />);
    return [...html.matchAll(/<button([^>]+)>(?:(?!<\/button>)[\s\S])*?lucide-zap/g)].map(match => match[1]);
  };

  it.each(['isListening', 'isTranscribing', 'isProcessing'] as const)('pauses suggestions while %s', flag => {
    const buttons = promptButtons({ ...props, [flag]: true });
    expect(buttons).toHaveLength(4);
    expect(buttons.every(attrs => attrs.includes('disabled=""'))).toBe(true);
  });

  it('shows enabled non-submit suggestions when the composer is idle', () => {
    const buttons = promptButtons(props);
    expect(buttons).toHaveLength(4);
    expect(buttons.every(attrs => attrs.includes('type="button"') && !attrs.includes('disabled=""'))).toBe(true);
  });
});

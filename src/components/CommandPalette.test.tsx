import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';
import { CommandPalette } from './CommandPalette';

const props = { onClose: vi.fn(), onNavigate: vi.fn(), onExecutePrompt: vi.fn(), onTriggerVoice: vi.fn() };
describe('workspace search controls', () => {
  it('is absent while closed', () => {
    expect(renderToStaticMarkup(<CommandPalette {...props} isOpen={false} />)).toBe('');
  });
  it('has a named native dialog, input, and visible close button without relying on Escape', () => {
    const html = renderToStaticMarkup(<CommandPalette {...props} isOpen />);
    expect(html).toContain('<dialog');
    expect(html).toContain('aria-label="Search workspace"');
    expect(html).toContain('aria-label="Search commands or ask MOSES"');
    expect(html).toContain('aria-label="Close search"');
  });
});

/**
 * Phone tour fault F23: the AI Assistant showed three key fields before the chat, so on a phone the chat began under
 * the fold even for someone whose key was long saved, and every control was 20 to 26 px high. On a phone the key
 * fields fold to one row once a key is saved, and the panel takes the finger size of the dialogs.
 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

vi.mock('@/services/aiChatService', () => ({
  sendMessage: vi.fn(), stopStreaming: vi.fn(), refreshVendorModels: vi.fn(async () => undefined),
  checkAIStatus: vi.fn(async () => ({ available: true })),
}));
const size = vi.hoisted(() => ({ isPhone: true, isMobile: true, width: 390, height: 660 }));
vi.mock('@/contexts/ResponsiveContext', () => ({ useResponsiveSafe: () => size, useResponsive: () => size }));

import { AIPanel } from '../AIPanel';
import { useAIStore } from '@stores/useAIStore';
import { useAIKeysStore } from '@stores/useAIKeysStore';

afterEach(() => { cleanup(); size.isPhone = true; useAIKeysStore.setState({ keys: {} as never }); });

const open = (keys: Record<string, string>) => {
  useAIKeysStore.setState({ keys: keys as never });
  useAIStore.setState({ isOpen: true, provider: 'free', model: 'auto', panelTab: 'chat' } as never);
  render(<AIPanel />);
};
const fields = () => screen.queryAllByText(/API Key$/).length;

describe('the AI Assistant on a phone', () => {
  it('with a key saved the key fields are folded to one row; a tap shows them, a second tap folds them', () => {
    open({ openrouter: 'sk-or-test' });
    const fold = screen.getByTestId('ai-keys-fold');
    expect(fold.getAttribute('aria-expanded')).toBe('false');
    expect(fields()).toBe(0);
    fireEvent.click(fold);
    expect(fields()).toBeGreaterThanOrEqual(3);
    fireEvent.click(screen.getByTestId('ai-keys-fold'));
    expect(fields()).toBe(0);
  });

  it('with no key saved the fields are open, since nothing works without one', () => {
    open({});
    expect(screen.getByTestId('ai-keys-fold').getAttribute('aria-expanded')).toBe('true');
    expect(fields()).toBeGreaterThanOrEqual(3);
  });

  it('does not name a key of the keyboard a phone does not have', () => {
    open({ openrouter: 'sk-or-test' });
    expect(screen.queryByText(/Ctrl\+L/)).toBeNull();
    cleanup();
    size.isPhone = false;
    open({ openrouter: 'sk-or-test' });
    expect(screen.getByText(/Press Ctrl\+L/)).toBeTruthy();
  });

  it('a desktop has no fold and always shows the fields', () => {
    size.isPhone = false;
    open({ openrouter: 'sk-or-test' });
    expect(screen.queryByTestId('ai-keys-fold')).toBeNull();
    expect(fields()).toBeGreaterThanOrEqual(3);
  });

  it('the panel takes the finger size of the dialogs: 44 px for every button, field, select and tab', () => {
    open({});
    expect(screen.getByTestId('ai-panel').className.split(/\s+/)).toContain('phone-touch');
    const css = readFileSync(join(process.cwd(), 'src', 'index.css'), 'utf-8');
    const at = css.indexOf(":where(html[data-phone] :is(.dialog-screen, .phone-touch))\n  :where(button, input:not(");
    expect(at).toBeGreaterThan(-1);
    expect(css.slice(at, css.indexOf('}', at))).toMatch(/select, \[role='tab'\], \[role='combobox'\][\s\S]*min-height: 44px;/);
  });
});

/**
 * Owner 2026-12-27: "the ai assistant panel the inputs/text have no padding left some
 * components look flat and dont match the theme". The key fields sat against the panel
 * edge, and Send / Stop were inline buttons whose colour classes (bg-accent/20,
 * text-accent) do not exist in the Tailwind config, so no theme rule drew them.
 */
import { describe, it, expect, vi } from 'vitest';
import { render, screen } from '@testing-library/react';

vi.mock('@/services/aiChatService', () => ({
  sendMessage: vi.fn(),
  stopStreaming: vi.fn(),
  checkAIStatus: vi.fn(async () => ({ available: true })),
}));
vi.mock('@/contexts/ResponsiveContext', () => ({
  useResponsiveSafe: () => ({ isMobile: false }),
}));

import { AIPanel } from '../AIPanel';
import { AIInput } from '../AIInput';
import { useAIStore } from '@stores/useAIStore';

const classes = (el: Element) => el.className.split(/\s+/);

describe('AI Assistant panel fits the theme', () => {
  it('the API key fields are padded away from the panel edge', () => {
    useAIStore.setState({ isOpen: true, provider: 'free', model: 'auto' });
    const { unmount } = render(<AIPanel />);
    const section = screen.getByTestId('ai-keys-section');
    expect(section.contains(screen.getByLabelText('OpenRouter API Key'))).toBe(true);
    expect(classes(section)).toContain('px-3');
    unmount();
  });

  it('Send and Stop are design-system buttons, and no class uses the missing "accent" colour', () => {
    const noop = () => {};
    for (const [streaming, label, variant] of [[false, 'Send', 'btn-primary'], [true, 'Stop', 'btn-danger']] as const) {
      const { container, unmount } = render(<AIInput onSend={noop} onStop={noop} isStreaming={streaming} />);
      expect(classes(screen.getByText(label).closest('button')!)).toContain(variant);
      expect(container.innerHTML).not.toMatch(/[:-]accent(\/|["\s])/);
      unmount();
    }
  });
});

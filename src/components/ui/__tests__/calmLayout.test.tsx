/** Calmer Modern Dark: every control behind More still works, and no other theme changes. */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { useState } from 'react';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { CalmGroup, useMoreControls } from '../CalmLayout';
import { useThemeStore } from '@stores/useThemeStore';

const before = useThemeStore.getState().currentThemeId;
afterEach(() => { cleanup(); useThemeStore.setState({ currentThemeId: before }); });

const Bar: React.FC<{ onRare: () => void; onMount: () => void }> = ({ onRare, onMount }) => {
  const more = useMoreControls();
  return (
    <div data-testid="bar">
      <CalmGroup label="Tempo"><button>Common</button></CalmGroup>
      {more.wrap(<button ref={(el) => { if (el) onMount(); }} onClick={onRare}>Rare</button>)}
      {more.button}
    </div>
  );
};

describe('More in the Modern Dark theme', () => {
  it('hides the rare controls until More is pressed, keeps them mounted, and they work once shown', () => {
    useThemeStore.setState({ currentThemeId: 'modern' });
    const onRare = vi.fn();
    const onMount = vi.fn();
    render(<Bar onRare={onRare} onMount={onMount} />);
    const rare = screen.getByText('Rare');
    // Mounted while hidden: a control that owns an effect (remote link, vocoder) keeps running.
    expect(onMount).toHaveBeenCalled();
    expect(rare.parentElement?.className).toBe('hidden');
    const more = screen.getByRole('button', { name: /More/ });
    expect(more.getAttribute('aria-expanded')).toBe('false');
    fireEvent.click(more);
    expect(more.getAttribute('aria-expanded')).toBe('true');
    // `contents`: the control is back in its own place in the row.
    expect(rare.parentElement?.className).toBe('contents');
    expect(screen.getByText('Rare')).toBe(rare);
    fireEvent.click(rare);
    expect(onRare).toHaveBeenCalledTimes(1);
    fireEvent.click(more);
    expect(rare.parentElement?.className).toBe('hidden');
    expect(screen.getByText('Tempo').parentElement?.contains(screen.getByText('Common'))).toBe(true);
  });

  it('draws a flat group without a box, and a hidden label only as the accessible name', () => {
    useThemeStore.setState({ currentThemeId: 'modern' });
    render(<><CalmGroup label="Transport" flat hideLabel><button>Play</button></CalmGroup><CalmGroup label="Decks"><button>A</button></CalmGroup></>);
    const flat = screen.getByRole('group', { name: 'Transport' });
    expect(screen.queryByText('Transport')).toBeNull();
    expect(flat.className).not.toMatch(/border|bg-/);
    expect(flat.contains(screen.getByText('Play'))).toBe(true);
    expect(screen.getByRole('group', { name: 'Decks' }).className).toContain('bg-dark-bgSecondary');
    expect(screen.getByText('Decks')).toBeTruthy();
  });

  it('has no More and hides nothing while the whole row fits on one line, and brings both back when it does not', () => {
    useThemeStore.setState({ currentThemeId: 'modern' });
    let resized = (): void => undefined;
    vi.stubGlobal('ResizeObserver', class { constructor(cb: () => void) { resized = cb; } observe() { /* fired by hand */ } disconnect() { /* nothing held */ } });
    let secondLine = false;
    // The last group drops to the next line when the row, with everything shown, is too narrow.
    const rects = vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function (this: HTMLElement) {
      const allShown = !document.querySelector('[data-more-content].hidden');
      const top = this.dataset.calmGroup === 'Last' && secondLine && allShown ? 40 : 0;
      return { top, bottom: top + 32 } as DOMRect;
    });
    const Row: React.FC = () => {
      const [row, setRow] = useState<HTMLDivElement | null>(null);
      const more = useMoreControls('sm', 'default', row);
      return <div ref={setRow}><CalmGroup label="First"><i>a</i></CalmGroup>{more.wrap(<button>Rare</button>)}<CalmGroup label="Last"><i>b</i></CalmGroup>{more.button}</div>;
    };
    render(<Row />);
    const rare = screen.getByText('Rare');
    expect(screen.queryByRole('button', { name: /More/ })).toBeNull();
    expect(rare.parentElement?.className).toBe('contents');
    secondLine = true;
    act(() => resized());
    expect(screen.getByRole('button', { name: /More/ })).toBeTruthy();
    expect(rare.parentElement?.className).toBe('hidden');
    act(() => resized());
    expect(rare.parentElement?.className).toBe('hidden');
    secondLine = false;
    act(() => resized());
    expect(screen.queryByRole('button', { name: /More/ })).toBeNull();
    expect(screen.getByText('Rare')).toBe(rare);
    rects.mockRestore();
    vi.unstubAllGlobals();
  });

  it.each(['custom', 'tb303', 'silver'])('changes nothing in another theme: %s', (id) => {
    useThemeStore.setState({ currentThemeId: id });
    render(<Bar onRare={() => undefined} onMount={() => undefined} />);
    const bar = screen.getByTestId('bar');
    expect(screen.queryByRole('button', { name: /More/ })).toBeNull();
    expect(screen.queryByText('Tempo')).toBeNull();
    // No wrapper element at all: the bar holds the two controls directly.
    expect([...bar.children].map((el) => el.textContent)).toEqual(['Common', 'Rare']);
  });
});

/** Every control the draft moves behind More is inside a `more.wrap(` of its bar, and each bar has the More button. */
describe('what sits behind More', () => {
  const read = (...p: string[]): string => readFileSync(resolve(import.meta.dirname, '..', '..', ...p), 'utf8');
  /** The text of every `more.wrap(...)`: up to the first line that closes an element and the call. */
  const wrapped = (source: string): string => source.split('more.wrap(').slice(1).map((part) => part.slice(0, part.search(/(<\/>|<\/div>|<\/Button>)\)\}\s*$/m))).join('\n');

  it.each([
    ['tracker toolbar', ['tracker', 'FT2Toolbar', 'FT2Toolbar.tsx'], ['label="Rows"', 'label="Edit Step"', 'label="Speed"', 'TapTempoButton', 'label="Song Len"', 'label="Channels"']],
    ['DJ bar', ['dj', 'DJView.tsx'], ['DJControllerSelector', 'DJFxQuickPresets', 'Deck C', 'AutoDubPanel', 'DJVocoderControl', 'DJRemoteControlButton', 'Panels', 'DJSetBrowser']],
    ['top bar', ['layout', 'NavBar.tsx'], ['ServerStatusBadges', 'Desktop App', 'dataUi="learn-menu"', 'Sign In']],
  ] as const)('%s', (_name, path, controls) => {
    const source = read(...path);
    expect(source).toContain('{more.button}');
    const inside = wrapped(source);
    for (const control of controls) expect(inside, control).toContain(control);
    for (const kept of ['label="Position"', 'label="BPM"', 'data-transport', 'fileMenuItems', '<MainMenu', 'data-view-switcher', 'data-settings-button']) expect(inside, kept).not.toContain(kept);
  });
});

/** Owner 2026-12-23: a built-in instrument's panel is darker than the bars around it, in the Modern Dark theme only. */
describe('the synth cards of the synth browser', () => {
  const read = (...p: string[]): string => readFileSync(resolve(import.meta.dirname, '..', '..', '..', ...p), 'utf8');
  const luminance = (hex: string): number => {
    const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255).map((c) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
    return 0.2126 * r + 0.7152 * g + 0.0722 * b;
  };
  const contrast = (a: string, b: string): number => { const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x); return (hi + 0.05) / (lo + 0.05); };

  it('are darker than the dialog around them, only in Modern Dark', () => {
    const css = read('index.css');
    const selector = 'html[data-theme="modern"]:not([data-format-device], [data-format-treatments], [data-silver-look])';
    expect(css).toContain(`${selector} [data-synth-card] {\n  background-color: var(--color-bg);`);
    expect(css).toContain(`${selector} [data-synth-browser-ground] {\n  background-color: var(--color-bg-secondary);`);
    // All three card layouts (phone rows, full, compact) carry the mark; the search header and the browser popup carry the lighter ground.
    const cards = read('components', 'instruments', 'shared', 'CategorizedSynthSelector.tsx');
    expect(cards.split("data-synth-card={isSelected ? undefined : ''}").length).toBe(4);
    expect(cards).toContain('data-synth-browser-ground');
    expect(read('components', 'instruments', 'EditInstrumentModal.tsx')).toContain('data-synth-browser-ground');
  });

  it('have a darker ground than the dialog, and readable text on it', async () => {
    const { modernTheme } = await import('@stores/useThemeStore');
    const c = modernTheme.colors;
    expect(luminance(c.bg)).toBeLessThan(luminance(c.bgSecondary));
    expect(luminance(c.bg)).toBeLessThan(luminance(c.bgTertiary));
    for (const text of [c.text, c.textSecondary, c.textMuted, c.accent, c.accentHighlight]) expect(contrast(text, c.bg), text).toBeGreaterThanOrEqual(4.5);
  });
});

/** Calmer Modern Dark: every control behind More still works, and no other theme changes. */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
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

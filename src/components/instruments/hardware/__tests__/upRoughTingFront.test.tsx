/**
 * The drawn front of Up Rough Ting: every control of the box inventory has a place, each calls back, and the
 * measured places (thoughts/shared/research/up-rough-ting-front-2026-12-26.md) hold.
 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import {
  TING_FADER_TARGETS, TING_GROUPS, TING_MODES, TING_PAD_LABELS, UpRoughTingFront, UpRoughTingVoiceFront, type UpRoughTingFrontProps, type UpRoughTingVoiceFrontProps,
} from '../up-rough-ting/UpRoughTingFront';
import { TING_ACCENT, TING_DIM, TING_MATERIAL_SETS } from '../up-rough-ting/tingMaterials';
import { contrastRatio } from '@/components/ui/controlColor';
import { useThemeStore } from '@stores/useThemeStore';
import { MODERN_LIGHT_THEME_ID } from '@/lib/persistence/migrations/themeFormatThemesV2';

afterEach(cleanup);

const props = (over: Partial<UpRoughTingFrontProps> = {}): UpRoughTingFrontProps => ({
  group: 0, mode: 'sound', faderTarget: 0, choosingTarget: false, keys: false, fine: false, recording: false, playing: false,
  volume: 0.5, x: 0.5, y: 0.5, fader: 0.5, display: { lines: ['line one', 'line two'], readout: '', readoutKind: 'Sound', page: 0, pages: 1, groupLevels: [], groupSounding: [], loaded: false, noSoundYet: false },
  onGroup: vi.fn(), onMode: vi.fn(), onPad: vi.fn(), onFaderTarget: vi.fn(), onChoosingTarget: vi.fn(), onKeys: vi.fn(),
  onFine: vi.fn(), onRecord: vi.fn(), onPlay: vi.fn(), onStep: vi.fn(), onVolume: vi.fn(), onX: vi.fn(), onY: vi.fn(), onFader: vi.fn(),
  ...over,
});
const button = (name: string) => screen.getByRole('button', { name });

describe('Up Rough Ting front', () => {
  it('has a place for every control of the inventory', () => {
    const { container } = render(<UpRoughTingFront {...props()} />);
    // 4 groups + 12 pads + 14 modes + Keys, Fader, Fine, Minus, Plus, Record, Play
    expect(screen.getAllByRole('button')).toHaveLength(4 + 12 + 14 + 7);
    for (const name of TING_GROUPS) button(`Group ${name}`);
    for (const mode of Object.values(TING_MODES)) button(mode.label);
    for (const name of TING_PAD_LABELS) button(`Pad ${name}`);
    // Volume, X, Y and the fader
    expect(screen.getAllByRole('slider')).toHaveLength(4);
    screen.getByRole('slider', { name: 'Fader: Level' });
    for (const target of TING_FADER_TARGETS) expect(container.textContent).toContain(target);
    screen.getByRole('img', { name: 'Up Rough Ting' });
    for (const word of ['Output', 'Input', 'Sync', 'MIDI', 'USB', 'Power', 'line one', 'line two']) expect(container.textContent).toContain(word);
    expect(container.querySelector('[data-speaker]')).not.toBeNull();
  });

  it('calls back from every button', () => {
    const p = props();
    render(<UpRoughTingFront {...p} />);
    fireEvent.click(button('Group C Chords')); expect(p.onGroup).toHaveBeenCalledWith(2);
    fireEvent.click(button('Chop')); expect(p.onMode).toHaveBeenCalledWith('chop');
    fireEvent.click(button('Timing')); expect(p.onMode).toHaveBeenCalledWith('timing');
    fireEvent.click(button('Keys')); expect(p.onKeys).toHaveBeenCalledWith(true);
    fireEvent.click(button('Fader')); expect(p.onChoosingTarget).toHaveBeenCalledWith(true);
    fireEvent.click(button('Fine')); expect(p.onFine).toHaveBeenCalledWith(true);
    fireEvent.click(button('Minus')); expect(p.onStep).toHaveBeenCalledWith(-1);
    fireEvent.click(button('Plus')); expect(p.onStep).toHaveBeenCalledWith(1);
    fireEvent.click(button('Record')); expect(p.onRecord).toHaveBeenCalled();
    fireEvent.click(button('Play')); expect(p.onPlay).toHaveBeenCalled();
    fireEvent.pointerDown(button('Pad 5')); expect(p.onPad).toHaveBeenCalledWith(4, true);
    fireEvent.pointerUp(button('Pad 5')); expect(p.onPad).toHaveBeenLastCalledWith(4, false);
    fireEvent.keyDown(button('Pad Enter'), { key: 'Enter' }); expect(p.onPad).toHaveBeenLastCalledWith(11, true);
    fireEvent.keyDown(screen.getByRole('slider', { name: 'Fader: Level' }), { key: 'ArrowUp' }); expect(p.onFader).toHaveBeenCalled();
  });

  it('a pad chooses what the fader moves while Fader is on, and does not play', () => {
    const p = props({ choosingTarget: true, faderTarget: 3 });
    render(<UpRoughTingFront {...p} />);
    screen.getByRole('slider', { name: 'Fader: Low Pass' });
    const pad = button('Pad 6: fader moves Send');
    fireEvent.pointerDown(pad); fireEvent.click(pad);
    expect(p.onFaderTarget).toHaveBeenCalledWith(5);
    expect(p.onPad).not.toHaveBeenCalled();
  });

  it('tells the release of a held pad once, also when it loses its pointer or the focus', () => {
    const p = props();
    render(<UpRoughTingFront {...p} />);
    for (const lose of [fireEvent.pointerCancel, fireEvent.blur]) {
      vi.mocked(p.onPad).mockClear();
      fireEvent.keyDown(button('Pad 5'), { key: ' ' });
      lose(button('Pad 5'));
      lose(button('Pad 5'));
      expect(vi.mocked(p.onPad).mock.calls).toEqual([[4, true], [4, false]]);
    }
  });

  it('tells the release of a pad that was held before Keys or Fader went on', () => {
    for (const on of [{ keys: true }, { choosingTarget: true }]) {
      const p = props();
      const { container, rerender, unmount } = render(<UpRoughTingFront {...p} />);
      const pad = () => container.querySelector('[aria-label^="Pad 5"]')!;
      fireEvent.pointerDown(pad());
      rerender(<UpRoughTingFront {...p} {...on} />);
      fireEvent.pointerUp(pad());
      expect(vi.mocked(p.onPad).mock.calls).toEqual([[4, true], [4, false]]);
      unmount();
    }
  });

  it('names what the two knobs turn in the mode', () => {
    render(<UpRoughTingFront {...props({ mode: 'tempo' })} />);
    screen.getByRole('slider', { name: 'Knob X: BPM' });
    screen.getByRole('slider', { name: 'Knob Y: Metronome' });
  });

  it('keeps the measured proportion of the box and its pad grid', () => {
    const { container } = render(<UpRoughTingFront {...props()} />);
    const [, , width, height] = (container.querySelector('svg')?.getAttribute('viewBox') ?? '').split(' ').map(Number);
    // pictures: 0.732 (photo) and 0.735 (drawing); 8 units above the box for the switch
    expect(width / (height - 8)).toBeCloseTo(0.733, 2);
    // one pitch both ways: 0.1365 of the width
    const well = (name: string) => button(name).querySelector('rect');
    const x = (name: string) => Number(well(name)?.getAttribute('x'));
    const y = (name: string) => Number(well(name)?.getAttribute('y'));
    expect((x('Pad 8') - x('Pad 7')) / width).toBeCloseTo(0.1365, 2);
    expect((y('Pad 4') - y('Pad 7')) / width).toBeCloseTo(0.1365, 2);
    expect(x('Group A Drums')).toBeLessThan(x('Pad 7'));
    expect(y('Record')).toBe(y('Pad 0'));
  });

  it('the voice section calls back from every control of the drawn microphone', () => {
    const voice: UpRoughTingVoiceFrontProps = {
      preset: 2, slot: 3, playing: false, microphone: false, shaking: false, level: 0.5, handle: 0,
      onPreset: vi.fn(), onSlot: vi.fn(), onPlay: vi.fn(), onMicrophone: vi.fn(), onShake: vi.fn(), onLevel: vi.fn(), onHandle: vi.fn(),
    };
    render(<UpRoughTingVoiceFront {...voice} />);
    fireEvent.click(button('Voice Preset: 2'));
    fireEvent.click(button('Voice Sample: 3'));
    fireEvent.click(button('Microphone'));
    expect([voice.onPreset, voice.onSlot, voice.onMicrophone].map((f) => vi.mocked(f).mock.calls.length)).toEqual([1, 1, 1]);
    for (const [name, called] of [['Play Voice Sample', voice.onPlay], ['Shake', voice.onShake]] as const) {
      fireEvent.pointerDown(button(name));
      fireEvent.pointerUp(button(name));
      expect(vi.mocked(called).mock.calls).toEqual([[true], [false]]);
    }
    fireEvent.keyDown(screen.getByRole('slider', { name: 'Handle' }), { key: 'ArrowUp' });
    fireEvent.keyDown(screen.getByRole('slider', { name: /Voice Level/ }), { key: 'ArrowDown' });
    expect(vi.mocked(voice.onHandle).mock.calls[0][0]).toBeGreaterThan(0);
    expect(vi.mocked(voice.onLevel).mock.calls[0][0]).toBeLessThan(0.5);
  });

  it('draws the cream box in a light theme and its dark edition in a dark theme, from one table', () => {
    const { container } = render(<><UpRoughTingFront {...props()} /><UpRoughTingVoiceFront {...({ preset: 0, slot: 1, playing: false, microphone: false, shaking: false, level: 0.5, handle: 0, onPreset: vi.fn(), onSlot: vi.fn(), onPlay: vi.fn(), onMicrophone: vi.fn(), onShake: vi.fn(), onLevel: vi.fn(), onHandle: vi.fn() } as UpRoughTingVoiceFrontProps)} /></>);
    // both drawings carry both sets; the browser picks by the colour scheme of the document
    const roots = [...container.querySelectorAll<SVGGElement>('g')].filter((g) => g.style.getPropertyValue('--ting-case'));
    expect(roots.length).toBe(2);
    for (const root of roots) {
      expect(root.style.getPropertyValue('--ting-case')).toBe('light-dark(#e9e2d0, #2e2f32)');
      expect(root.style.getPropertyValue('--ting-ink')).toBe('light-dark(#0f4a3d, #e9e2d0)');
    }
    // no part is painted with a fixed cream or a fixed dark green
    const paints = [...container.querySelectorAll('[fill], [stroke]')].flatMap((el) => [el.getAttribute('fill'), el.getAttribute('stroke')]);
    expect(paints).toContain('var(--ting-case)');
    expect(paints).toContain('var(--ting-ink)');
    expect(paints.filter((p) => p && ['#e9e2d0', '#ece6d6', '#ebe7db', '#0f4a3d', '#ddd5bf'].includes(p))).toEqual([]);
    // the theme sets the scheme, and a change of theme switches it with nothing remounted
    useThemeStore.getState().setTheme('modern');
    expect(document.documentElement.style.colorScheme).toBe('dark');
    useThemeStore.getState().setTheme(MODERN_LIGHT_THEME_ID);
    expect(document.documentElement.style.colorScheme).toBe('light');
    useThemeStore.getState().setTheme('modern');
    expect(document.documentElement.style.colorScheme).toBe('dark');
    // print against its ground, both sets
    const m = TING_MATERIAL_SETS;
    for (const set of [0, 1] as const) {
      for (const ground of [m.case, m.key, m.white, m.knob]) expect(contrastRatio(m.ink[set], ground[set])).toBeGreaterThanOrEqual(4.5);
      expect(contrastRatio(m.pale[set], m.ink[set])).toBeGreaterThanOrEqual(4.5);
    }
    // the dark edition prints dark on the accent and carries accent print on its plate
    expect(contrastRatio(m.pale[1], TING_ACCENT)).toBeGreaterThanOrEqual(4.5);
    expect(contrastRatio(TING_ACCENT, m.white[1])).toBeGreaterThanOrEqual(4.5);
  });

  // Owner 2026-12-29, page check of the dark look: 13 lamp labels stood at 1.06:1 (a fixed panel ink on the dark case),
  // and "Gain", "X", "Empty", the pad numbers and the "A" of the lit red tile stood under 4.5:1.
  it('prints every label of the dark look at 4.5:1 or more, from the colours the parts are drawn with', () => {
    const { container } = render(<UpRoughTingFront {...props()} />);
    const m = TING_MATERIAL_SETS;
    /** the two colours of a fill: a material of the table, or a fixed colour */
    const sets = (paint: string): readonly [string, string] => {
      const name = /^var\(--ting-([a-z-]+)\)$/.exec(paint)?.[1].replace(/-([a-z])/g, (_, c: string) => c.toUpperCase());
      return name ? m[name as keyof typeof m] : [paint, paint];
    };
    const texts = [...container.querySelectorAll('text')];
    const fillOf = (word: string): string => texts.find((t) => t.textContent === word)!.getAttribute('fill')!;
    // the lamp labels: the left-set print of the label size
    const lamps = texts.filter((t) => t.getAttribute('text-anchor') === 'start' && ['Group', 'Level', 'Pitch', 'Time', 'Low Pass', 'High Pass', 'Send', 'Attack', 'Release', 'Pan', 'Tune', 'Velocity', 'Modulation'].includes(t.textContent ?? ''));
    expect(lamps.length).toBe(13);
    for (const fill of [...lamps.map((t) => t.getAttribute('fill')!), fillOf('Gain'), fillOf('X')]) expect(contrastRatio(sets(fill)[1], m.case[1]), fill).toBeGreaterThanOrEqual(4.5);
    // a dim print on a key (Empty, the pad numbers of the desktop view) is the ink at TING_DIM over the key
    const over = (top: string, under: string, alpha: number): string =>
      `#${[1, 3, 5].map((at) => Math.round(parseInt(top.slice(at, at + 2), 16) * alpha + parseInt(under.slice(at, at + 2), 16) * (1 - alpha)).toString(16).padStart(2, '0')).join('')}`;
    for (const set of [0, 1] as const) expect(contrastRatio(over(m.ink[set], m.key[set], TING_DIM), m.key[set])).toBeGreaterThanOrEqual(4.5);
    // the letter of the lit group tile in the display, against the tile
    const letter = texts.find((t) => t.textContent === 'A' && t.getAttribute('font-size') === '22')!;
    expect(letter.getAttribute('opacity')).toBe('1');
    expect(contrastRatio(letter.getAttribute('fill')!, letter.previousElementSibling!.getAttribute('fill')!)).toBeGreaterThanOrEqual(4.5);
  });
});

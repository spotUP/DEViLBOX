/**
 * The drawn front of Up Rough Ting: every control of the box inventory has a place, each calls back, and the
 * measured places (thoughts/shared/research/up-rough-ting-front-2026-12-26.md) hold.
 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import {
  TING_FADER_TARGETS, TING_GROUPS, TING_MODES, TING_PAD_LABELS, UpRoughTingFront, UpRoughTingVoiceFront, type UpRoughTingFrontProps, type UpRoughTingVoiceFrontProps,
} from '../up-rough-ting/UpRoughTingFront';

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
});

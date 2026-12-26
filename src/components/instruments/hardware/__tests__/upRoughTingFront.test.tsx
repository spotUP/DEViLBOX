/**
 * The drawn front of Up Rough Ting: every control of the box inventory has a place, each calls back, and the
 * measured places (thoughts/shared/research/up-rough-ting-front-2026-12-26.md) hold.
 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import {
  TING_FADER_TARGETS, TING_GROUPS, TING_MODES, TING_PAD_LABELS, UpRoughTingFront, UpRoughTingVoicePlace, type UpRoughTingFrontProps,
} from '../up-rough-ting/UpRoughTingFront';

afterEach(cleanup);

const props = (over: Partial<UpRoughTingFrontProps> = {}): UpRoughTingFrontProps => ({
  group: 0, mode: 'sound', faderTarget: 0, choosingTarget: false, keys: false, fine: false, recording: false, playing: false,
  volume: 0.5, x: 0.5, y: 0.5, fader: 0.5, screen: ['line one', 'line two'],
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
    for (const word of ['Up Rough Ting', 'Output', 'Input', 'Sync', 'MIDI', 'USB', 'Power', 'line one', 'line two']) expect(container.textContent).toContain(word);
    expect(container.querySelector('[data-speaker]')).not.toBeNull();
  });

  it('calls back from every button', () => {
    const p = props();
    render(<UpRoughTingFront {...p} />);
    fireEvent.click(button('Group Chords')); expect(p.onGroup).toHaveBeenCalledWith(2);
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
    expect(x('Group Drums')).toBeLessThan(x('Pad 7'));
    expect(y('Record')).toBe(y('Pad 0'));
  });

  it('the voice place has nothing to press', () => {
    const { container } = render(<UpRoughTingVoicePlace />);
    expect(screen.queryAllByRole('button')).toHaveLength(0);
    expect(container.textContent).toContain('Step two');
  });
});

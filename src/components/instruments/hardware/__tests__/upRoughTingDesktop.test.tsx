/** The desktop view of Up Rough Ting: every row of the parameter table has a control, the ring marks what makes no sound yet, and a control changes the one config both views read. */
import React, { useEffect, useState } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, renderHook, screen } from '@testing-library/react';
import { UP_ROUGH_TING_PARAMS, UP_ROUGH_TING_SILENT, type UpRoughTingBlock, type UpRoughTingConfig } from '@engine/upRoughTing/upRoughTingParams';
import { tingEffectOn, tingKeys, tingValue, withTingKeys } from '@engine/upRoughTing/upRoughTingKit';
import { fireParamLiveSubscribers } from '@/midi/performance/parameterRouter';
import { TING_DESKTOP_FROM, UpRoughTingDesktop, useTingView, type UpRoughTingDesktopProps } from '../up-rough-ting/UpRoughTingDesktop';

const SOUND = { number: 1, name: 'one', rate: 22050, channels: 1 as const, pcm: btoa('\0'.repeat(300)) };
const SAMPLE_PAD: UpRoughTingConfig = { pad: { 0: { sound: 1 } }, sounds: [SOUND] };
const SYNTH_PAD: UpRoughTingConfig = { pad: { 0: { source: 1, synthPreset: 3 } }, sounds: [SOUND] };
const BLOCKS: readonly UpRoughTingBlock[] = ['pad', 'group', 'master', 'synth'];
/** Every row of the four tables but the tempo, which the tracker owns. */
const ROWS = BLOCKS.flatMap((block) => UP_ROUGH_TING_PARAMS[block].map((p) => `${block}.${p.key}`)).filter((row) => row !== 'master.tempo');

let config: UpRoughTingConfig = {};
const calls = { choose: vi.fn(), pad: vi.fn(), tap: vi.fn(), note: vi.fn(), keys: vi.fn(), list: vi.fn(), load: vi.fn() };
const voice: UpRoughTingDesktopProps['voice'] = {
  preset: 0, slot: 1, playing: false, microphone: false, shaking: false, level: 0.5, handle: 0,
  onPreset: () => {}, onSlot: () => {}, onPlay: () => {}, onMicrophone: () => {}, onShake: () => {}, onLevel: () => {}, onHandle: () => {},
};
const display: UpRoughTingDesktopProps['display'] = { lines: ['one'], readout: '1', readoutKind: 'Sound', page: 0, pages: 1, groupLevels: [1, 1, 1, 1], groupSounding: [false, false, false, false], loaded: true, noSoundYet: false };

/** The panel's part: it holds the config and the chosen pad. */
const Desk: React.FC<{ start: UpRoughTingConfig; sounding?: readonly number[]; waiting?: readonly number[] }> = ({ start, sounding = [0, 0, 0, 0], waiting }) => {
  const [now, setNow] = useState(start);
  const [pad, setPad] = useState(0);
  useEffect(() => { config = now; }, [now]);
  return <UpRoughTingDesktop config={now} change={(edit) => setNow(edit)} pad={pad} onChoosePad={(p) => { calls.choose(p); setPad(p); }} sounding={sounding} waiting={waiting} onTapPads={calls.tap}
    onPad={calls.pad} onNote={calls.note} onKeys={calls.keys} onSoundList={calls.list} onLoad={calls.load} display={display} playing={false} recording={false} voice={voice} />;
};
const rowsOf = (container: HTMLElement): Set<string> => new Set([...container.querySelectorAll('[data-row]')].map((el) => el.getAttribute('data-row')!));
/** The rows that carry the hollow ring: the row of the nearest control around each ring. */
const ringedOf = (container: HTMLElement): Set<string> => new Set([...container.querySelectorAll('[data-ring]')].flatMap((el) => el.closest('[data-row]')?.getAttribute('data-row') ?? []));
const knob = (container: HTMLElement, row: string): Element => container.querySelector(`[data-row="${row}"] [role="slider"], [data-row="${row}"][role="slider"]`)!;

afterEach(() => { cleanup(); vi.clearAllMocks(); localStorage.clear(); });

describe('Up Rough Ting desktop view', () => {
  it('has a control for every row of the four tables but the tempo', () => {
    const sample = rowsOf(render(<Desk start={SAMPLE_PAD} />).container);
    cleanup();
    const synth = rowsOf(render(<Desk start={SYNTH_PAD} />).container);
    expect(ROWS.length).toBeGreaterThan(0);
    expect(ROWS.filter((row) => !sample.has(row) && !synth.has(row))).toEqual([]);
    // a sample pad shows every pad, group and master row at once
    expect(ROWS.filter((row) => !row.startsWith('synth.') && !sample.has(row))).toEqual([]);
  });

  it('Layer Out is a choice of four full names on the Output plate', () => {
    render(<Desk start={SAMPLE_PAD} />);
    const names = UP_ROUGH_TING_PARAMS.master.find((p) => p.key === 'layerOut')!.options!;
    expect(names).toHaveLength(4);
    names.forEach((name, i) => {
      fireEvent.click(screen.getByRole('button', { name: `Layer Out: ${name}` }));
      expect(tingValue(config, 'master', 0, 'layerOut')).toBe(i);
      expect(screen.getByRole('button', { name: `Layer Out: ${name}` }).getAttribute('aria-pressed')).toBe('true');
    });
  });

  it('both Send knobs of the chosen bank follow one MIDI route without a render', () => {
    const { container } = render(<Desk start={SAMPLE_PAD} />);
    const pointers = [...container.querySelectorAll('[data-row="group.effectSend"] [role="slider"]')].filter((_, i) => i % 4 === 0).map((el) => el.lastElementChild as SVGGElement);
    // four bank plates, then the four Sends of the effect plate: the two of bank A
    expect(pointers).toHaveLength(2);
    fireParamLiveSubscribers('upRoughTing.group.effectSend', 0.25);
    const turned = pointers.map((p) => p.style.transform);
    expect(turned[0]).toMatch(/rotate\(/);
    expect(turned[1]).toBe(turned[0]);
    fireParamLiveSubscribers('upRoughTing.group.effectSend', 1);
    expect(pointers[0].style.transform).not.toBe(turned[0]);
    expect(pointers[1].style.transform).toBe(pointers[0].style.transform);
  });

  it('shows the ring on exactly the rows that make no sound yet', () => {
    const silent = (row: string) => row.startsWith('synth.') || UP_ROUGH_TING_SILENT.has(row);
    for (const start of [SAMPLE_PAD, SYNTH_PAD]) {
      const { container } = render(<Desk start={start} />);
      const shown = rowsOf(container), ringed = ringedOf(container);
      const table = ROWS.filter((row) => shown.has(row));
      expect(table.filter((row) => silent(row) && !ringed.has(row))).toEqual([]);
      expect(table.filter((row) => !silent(row) && ringed.has(row))).toEqual([]);
      cleanup();
    }
  });

  it('turns a knob into the config, and shows the value of the config after a new mount', () => {
    const first = render(<Desk start={SAMPLE_PAD} />);
    for (const [row, block] of [['pad.amplitude', 'pad'], ['group.level', 'group'], ['master.volume', 'master']] as const) {
      const key = row.split('.')[1], before = tingValue(config, block, 0, key);
      fireEvent.keyDown(knob(first.container, row), { key: 'ArrowDown' });
      expect(tingValue(config, block, 0, key)).toBeLessThan(before);
    }
    const shown = knob(first.container, 'pad.amplitude').getAttribute('aria-valuenow');
    const kept = config;
    cleanup();
    const second = render(<Desk start={kept} />);
    expect(knob(second.container, 'pad.amplitude').getAttribute('aria-valuenow')).toBe(shown);
    expect(shown).not.toBe(knob(render(<Desk start={SAMPLE_PAD} />).container, 'pad.amplitude').getAttribute('aria-valuenow'));
  });

  it('sets a row with its keys: play mode, main effect, sidechain target, fader target', () => {
    render(<Desk start={SAMPLE_PAD} />);
    fireEvent.click(screen.getByRole('button', { name: 'Play mode Loop' }));
    expect(tingValue(config, 'pad', 0, 'playMode')).toBe(3);
    fireEvent.click(screen.getByRole('button', { name: 'Main effect Reverb' }));
    expect(tingEffectOn(config, 2)).toBe(true);
    fireEvent.click(screen.getByRole('button', { name: 'Sidechain ducks C Chords' }));
    expect(tingValue(config, 'master', 0, 'duckTargets')).toBe(1 << 2);
    fireEvent.click(screen.getAllByRole('button', { name: 'Fader moves Pitch' })[0]);
    expect(tingValue(config, 'group', 0, 'faderTarget')).toBe(1);
  });

  it('turns the Keys knobs into the Keys of the config', () => {
    const { container } = render(<Desk start={SAMPLE_PAD} />);
    fireEvent.keyDown(knob(container, 'keys.octave'), { key: 'ArrowUp' });
    expect(tingKeys(config).octave).toBe(1);
  });

  it('chooses and plays a pad as itself, and lights the pads the synth says sound', () => {
    const { container } = render(<Desk start={SAMPLE_PAD} sounding={[0, 1 << 1, 0, 0]} />);
    const pad = container.querySelector('[data-pad="13"]')!;
    fireEvent.pointerDown(pad);
    expect(calls.choose).toHaveBeenCalledWith(13);
    expect(calls.pad).toHaveBeenCalledWith(13, true);
    fireEvent.pointerUp(pad);
    expect(calls.pad).toHaveBeenLastCalledWith(13, false);
    expect(pad.getAttribute('aria-pressed')).toBe('true');
    expect(screen.getByRole('status', { name: 'B Bass sounds' })).toBeTruthy();
    expect(screen.getByRole('status', { name: 'A Drums is silent' })).toBeTruthy();
  });

  it('tells the release of a pad that lost its pointer or the focus', () => {
    const { container } = render(<Desk start={SAMPLE_PAD} />);
    const pad = () => container.querySelector('[data-pad="13"]')!;
    for (const lose of [fireEvent.pointerCancel, fireEvent.blur]) {
      calls.pad.mockClear();
      fireEvent.keyDown(pad(), { key: ' ' });
      expect(calls.pad).toHaveBeenLastCalledWith(13, true);
      lose(pad());
      expect(calls.pad).toHaveBeenLastCalledWith(13, false);
    }
  });

  it('keeps the page still while Space is held on a pad, and plays the pad once', () => {
    const { container } = render(<Desk start={SAMPLE_PAD} />);
    const pad = container.querySelector('[data-pad="13"]')!;
    calls.pad.mockClear();
    expect(fireEvent.keyDown(pad, { key: ' ' })).toBe(false);
    expect(fireEvent.keyDown(pad, { key: ' ', repeat: true })).toBe(false);
    expect(calls.pad).toHaveBeenCalledTimes(1);
  });

  it('lets go of a held key that lost its pointer or the focus', () => {
    render(<Desk start={SAMPLE_PAD} />);
    const key = () => screen.getByRole('button', { name: /^Note repeat/ });
    for (const lose of [fireEvent.pointerCancel, fireEvent.blur]) {
      fireEvent.pointerDown(key());
      expect(key().getAttribute('aria-pressed')).toBe('true');
      lose(key());
      expect(key().getAttribute('aria-pressed')).toBe('false');
    }
  });

  it('tells the release of a pad that was held before Keys went on', () => {
    const { container, rerender } = render(<Desk start={SAMPLE_PAD} />);
    const pad = () => container.querySelector('[data-pad="13"]')!;
    calls.pad.mockClear();
    fireEvent.pointerDown(pad());
    rerender(<Desk key="keys" start={withTingKeys(SAMPLE_PAD, { on: true, pad: 0 })} />);
    fireEvent.pointerUp(pad());
    expect(calls.pad.mock.calls).toEqual([[13, true], [13, false]]);
  });

  it('the switch of a bank presses only its own loops that sound, and brings the same ones back', () => {
    // bank B: loops on pads 12, 13 and 14, a oneshot on 15; bank A: a loop on pad 0
    const loop = { sound: 1, playMode: 3 }, start: UpRoughTingConfig = { pad: { 0: loop, 12: loop, 13: loop, 14: loop, 15: { sound: 1 } }, sounds: [SOUND] };
    const key = () => screen.getByRole('button', { name: /^Loops of B Bass on or off/ });
    const { rerender } = render(<Desk start={start} sounding={[1, 0b1011, 0, 0]} />);
    expect(key().getAttribute('aria-pressed')).toBe('true');
    expect(screen.getByRole('button', { name: /^Loops of C / }).getAttribute('aria-pressed')).toBe('false');
    fireEvent.click(key());
    // the oneshot (place 3) and the loop of bank A are left alone
    expect(calls.tap).toHaveBeenLastCalledWith([12, 13]);
    rerender(<Desk start={start} sounding={[1, 0b1000, 0, 0]} />);
    expect(key().getAttribute('aria-pressed')).toBe('false');
    fireEvent.click(key());
    expect(calls.tap).toHaveBeenLastCalledWith([12, 13]);
    // loops that wait for the bar: the switch says so, and a press takes them back
    rerender(<Desk start={start} sounding={[1, 0, 0, 0]} waiting={[0, 0b100, 0, 0]} />);
    expect(key().textContent).toContain('Waits');
    fireEvent.click(key());
    expect(calls.tap).toHaveBeenLastCalledWith([14]);
    expect(calls.pad).not.toHaveBeenCalled();
  });

  it('a bank with nothing remembered turns on every loop pad that holds a sound, and the logo sits in the right column', () => {
    const loop = { sound: 1, playMode: 3 };
    const { container } = render(<Desk start={{ pad: { 24: loop, 26: loop, 27: { sound: 1 }, 28: { playMode: 3 } }, sounds: [SOUND] }} />);
    fireEvent.click(screen.getByRole('button', { name: /^Loops of C / }));
    expect(calls.tap).toHaveBeenLastCalledWith([24, 26]);
    const logos = container.querySelectorAll('[data-logo]');
    expect(logos.length).toBe(1);
    const plate = logos[0].closest('svg')!, row = plate.parentElement!;
    expect(plate.textContent).toContain('Pad tools');
    expect(row.lastElementChild).toBe(plate);
    expect(screen.getAllByRole('img', { name: /Up Rough/ }).length).toBe(1);
  });

  it('plays the drawn keyboard only with Keys on, and then a pad only chooses', () => {
    const off = render(<Desk start={SAMPLE_PAD} />);
    fireEvent.pointerDown(off.container.querySelector('[data-note="60"]')!);
    expect(calls.note).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: /^Keys: / }));
    expect(calls.keys).toHaveBeenCalledWith(true);
    cleanup();
    const on = render(<Desk start={withTingKeys(SAMPLE_PAD, { on: true, pad: 0 })} />);
    fireEvent.pointerDown(on.container.querySelector('[data-note="61"]')!);
    expect(calls.note).toHaveBeenCalledWith(61, true);
    // a second finger does not keep the first key from ending
    fireEvent.pointerDown(on.container.querySelector('[data-note="64"]')!);
    fireEvent.pointerUp(on.container.querySelector('[data-note="61"]')!);
    expect(calls.note).toHaveBeenLastCalledWith(61, false);
    fireEvent.pointerDown(on.container.querySelector('[data-pad="13"]')!);
    expect(calls.choose).toHaveBeenCalledWith(13);
    expect(calls.pad).not.toHaveBeenCalled();
  });

  it('opens the sound list and the sample file of the pad only when asked, and has no Load Pack of its own', () => {
    const { container } = render(<Desk start={SAMPLE_PAD} />);
    expect(calls.list).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: 'Sound list of this pad' }));
    expect(calls.list).toHaveBeenCalledTimes(1);
    fireEvent.doubleClick(container.querySelector('[role="button"][data-pad="0"]')!);
    expect(calls.list).toHaveBeenCalledTimes(2);
    fireEvent.click(screen.getByRole('button', { name: 'Load one sample onto this pad' }));
    expect(calls.load).toHaveBeenCalledTimes(1);
    // the pack is loaded from the bar of the panel, above both views
    expect(container.textContent).not.toContain('Load Pack');
  });

  it('opens by the width of the window, and keeps the view the user chose', () => {
    const width = (px: number) => { Object.defineProperty(window, 'innerWidth', { value: px, configurable: true }); act(() => { window.dispatchEvent(new Event('resize')); }); };
    width(TING_DESKTOP_FROM - 1);
    const first = renderHook(() => useTingView());
    expect(first.result.current[0]).toBe('hardware');
    width(TING_DESKTOP_FROM);
    expect(first.result.current[0]).toBe('desktop');
    act(() => first.result.current[1]('hardware'));
    expect(first.result.current[0]).toBe('hardware');
    expect(renderHook(() => useTingView()).result.current[0]).toBe('hardware');
  });
});

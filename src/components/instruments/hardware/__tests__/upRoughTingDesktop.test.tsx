/** The desktop view of Up Rough Ting: every row of the parameter table has a control, the ring marks what makes no sound yet, and a control changes the one config both views read. */
import React, { useEffect, useState } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, renderHook, screen } from '@testing-library/react';
import { UP_ROUGH_TING_PARAMS, UP_ROUGH_TING_SILENT, type UpRoughTingBlock, type UpRoughTingConfig } from '@engine/upRoughTing/upRoughTingParams';
import { tingEffectOn, tingKeys, tingValue, withTingKeys } from '@engine/upRoughTing/upRoughTingKit';
import { TING_SYNTH_CONTROLS, TING_SYNTH_NAMES, tingSynthValues } from '@engine/upRoughTing/upRoughTingSynths';
import { fireParamLiveSubscribers } from '@/midi/performance/parameterRouter';
import { useTransportStore } from '@stores/useTransportStore';
import { tingRepeatWait } from '../up-rough-ting/useTingRepeat';
import { TING_DESKTOP_FROM, UpRoughTingDesktop, useTingView, type UpRoughTingDesktopProps } from '../up-rough-ting/UpRoughTingDesktop';

const SOUND = { number: 1, name: 'one', rate: 22050, channels: 1 as const, pcm: btoa('\0'.repeat(300)) };
const SAMPLE_PAD: UpRoughTingConfig = { pad: { 0: { sound: 1 } }, sounds: [SOUND] };
const SYNTH_PAD: UpRoughTingConfig = { pad: { 0: { source: 1, synthPreset: 3 } }, sounds: [SOUND] };
const BLOCKS: readonly UpRoughTingBlock[] = ['pad', 'group', 'master', 'synth'];
/** Every row of the four tables but the tempo, which the tracker owns. */
const ROWS = BLOCKS.flatMap((block) => UP_ROUGH_TING_PARAMS[block].map((p) => `${block}.${p.key}`)).filter((row) => row !== 'master.tempo');

let config: UpRoughTingConfig = {};
const calls = { choose: vi.fn(), pad: vi.fn(), tap: vi.fn(), note: vi.fn(), keys: vi.fn(), list: vi.fn(), load: vi.fn(), chop: vi.fn(), bounce: vi.fn() };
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
    onPad={calls.pad} onNote={calls.note} onKeys={calls.keys} onSoundList={calls.list} onLoad={calls.load} onChop={calls.chop} onBounce={calls.bounce} display={display} playing={false} recording={false} voice={voice} />;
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
    const silent = (row: string) => UP_ROUGH_TING_SILENT.has(row);
    for (const start of [SAMPLE_PAD, SYNTH_PAD]) {
      const { container } = render(<Desk start={start} />);
      const shown = rowsOf(container), ringed = ringedOf(container);
      const table = ROWS.filter((row) => shown.has(row));
      expect(table.filter((row) => silent(row) && !ringed.has(row))).toEqual([]);
      expect(table.filter((row) => !silent(row) && ringed.has(row))).toEqual([]);
      // and none beside a control, as on a drawing
      if (!table.some(silent)) expect(container.querySelectorAll('[data-ring]')).toHaveLength(0);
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
    const key = () => document.querySelector('[data-punch="0"] [role="button"]')!;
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

  it('a bank with nothing remembered turns on every loop pad that holds a sound, and the logo sits in the top row, on the Output plate between its controls', () => {
    const loop = { sound: 1, playMode: 3 };
    const { container } = render(<Desk start={{ pad: { 24: loop, 26: loop, 27: { sound: 1 }, 28: { playMode: 3 } }, sounds: [SOUND] }} />);
    fireEvent.click(screen.getByRole('button', { name: /^Loops of C / }));
    expect(calls.tap).toHaveBeenLastCalledWith([24, 26]);
    const logos = container.querySelectorAll('[data-logo]');
    expect(logos.length).toBe(1);
    const plate = logos[0].closest('[role="group"]')!, row = plate.parentElement!;
    expect(plate.getAttribute('aria-label')).toBe('Output');
    expect(row.parentElement!.firstElementChild).toBe(row);
    // unmeasured, the desk is drawn 1300 wide: the logo (it was at most 56 high) stands at full height between the dials and Layer Out
    const place = (from: ParentNode) => {
      const logo = from.querySelector('[data-logo] svg')!, n = (name: string) => Number(logo.getAttribute(name));
      return { width: Number(logo.closest('[role="group"]')!.getAttribute('width')), x: n('x'), y: n('y'), w: n('width'), h: n('height') };
    };
    const wide = place(container);
    expect(wide.width).toBe(618);
    expect(wide.w).toBeGreaterThan(200);
    expect(wide.x).toBeGreaterThanOrEqual(208);
    expect(wide.x + wide.w).toBeLessThanOrEqual(wide.width - 180);
    expect(wide.y).toBeGreaterThanOrEqual(8);
    expect(wide.y + wide.h).toBeLessThanOrEqual(146);
    expect(screen.getAllByRole('img', { name: /Up Rough/ }).length).toBe(1);
  });

  it('at the narrowest desk the logo is big and stands under the Layer Out keys, left of the Ducks keys', () => {
    // the desk measures itself with a ResizeObserver: here it reports a host narrower than the desk is ever drawn
    vi.stubGlobal('ResizeObserver', class { report: (entries: { contentRect: { width: number } }[]) => void; constructor(report: (entries: { contentRect: { width: number } }[]) => void) { this.report = report; } observe() { this.report([{ contentRect: { width: 900 } }]); } disconnect() {} unobserve() {} });
    try {
      const { container } = render(<Desk start={{ sounds: [SOUND] }} />);
      const logo = container.querySelector('[data-logo] svg')!, n = (name: string) => Number(logo.getAttribute(name));
      const width = Number(logo.closest('[role="group"]')!.getAttribute('width'));
      expect(width).toBe(428);
      expect(n('width')).toBeGreaterThan(140); // it was 40 wide here
      expect(n('x')).toBeGreaterThanOrEqual(208);
      expect(n('x') + n('width')).toBeLessThanOrEqual(width - 60); // the Ducks keys start at width - 52
      expect(n('y')).toBeGreaterThanOrEqual(84); // the Layer Out keys end at 80
      expect(n('y') + n('height')).toBeLessThanOrEqual(146);
    } finally { vi.unstubAllGlobals(); }
  });

  it('plays the drawn keyboard only with Keys on, and then the pads and the bank keys still play the pads', () => {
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
    expect(calls.pad).toHaveBeenLastCalledWith(13, true);
    cleanup();
    render(<Desk start={withTingKeys({ pad: { 12: { sound: 1, playMode: 3 } }, sounds: [SOUND] }, { on: true, pad: 0 })} />);
    const bank = screen.getByRole('button', { name: /^Loops of B Bass on or off/ });
    expect(bank.getAttribute('aria-label')).not.toContain('Not while Keys is on');
    fireEvent.click(bank);
    expect(calls.tap).toHaveBeenLastCalledWith([12]);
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

describe('Up Rough Ting desktop view, synth pads', () => {
  it('a synth pad names its sound on the pad and in the sound section, and the twelve keys choose the sound', () => {
    const { container } = render(<Desk start={SYNTH_PAD} />);
    expect([...container.querySelectorAll('title')].some((t) => /^Pad .*: Wide Lead, synth/.test(t.textContent ?? ''))).toBe(true);
    expect(container.textContent).toContain(': Wide Lead');
    expect(TING_SYNTH_NAMES).toHaveLength(12);
    TING_SYNTH_NAMES.forEach((name, i) => expect(screen.getByRole('button', { name: new RegExp(`^Synth sound ${i + 1}: ${name}`) })).toBeTruthy());
    fireEvent.click(screen.getByRole('button', { name: /^Synth sound 4: Wire Acid/ }));
    expect(tingValue(config, 'pad', 0, 'synthPreset')).toBe(4);
    expect([...container.querySelectorAll('title')].some((t) => /^Pad .*: Wire Acid, synth/.test(t.textContent ?? ''))).toBe(true);
  });

  it('every control of a synth preset has a knob; one without use is shown, says why, and cannot be turned', () => {
    const { container } = render(<Desk start={SYNTH_PAD} />);
    const unused = TING_SYNTH_CONTROLS.filter((c) => c.unused);
    expect(TING_SYNTH_CONTROLS).toHaveLength(56);
    expect(unused.map((c) => c.key)).toEqual(['sendDelay1', 'sendDelay2', 'sendReverb', 'sendChorus', 'wavePosition', 'wavePositionEnvelope', 'wavePositionLfo']);
    for (const c of TING_SYNTH_CONTROLS) {
      const at = container.querySelector(`[data-row="synth.${c.key}"]`);
      expect(at, c.key).toBeTruthy();
      if (!c.unused) { expect(at!.querySelector('[role="slider"]') ?? (at!.getAttribute('role') === 'slider' ? at : null), c.key).toBeTruthy(); continue; }
      expect(at!.getAttribute('aria-disabled'), c.key).toBe('true');
      expect(at!.getAttribute('aria-label'), c.key).toContain(c.unused);
      const inside = at!.querySelector('[role="slider"]');
      if (inside) fireEvent.keyDown(inside, { key: 'ArrowUp' });
    }
    expect(config.synth).toBeUndefined();
  });

  it('a turned knob is stored for the preset of the pad, the rest of the sound stays, and Knob X turns the control it names', () => {
    const { container } = render(<Desk start={SYNTH_PAD} />);
    // preset 3 Wide Lead: Knob X moves the cutoff of the filter
    expect(screen.getByRole('slider', { name: /Knob X: Filter Cutoff/ })).toBeTruthy();
    fireEvent.keyDown(knob(container, 'synth.cutoff'), { key: 'ArrowDown' });
    const cutoff = config.synth?.[2]?.cutoff;
    expect(cutoff).toBeLessThan(175);
    expect(Object.keys(config.synth ?? {})).toEqual(['2']);
    const sent = tingSynthValues(config).filter(([preset]) => preset === 2);
    expect(sent.find(([, id]) => id === 21)?.[2]).toBe(cutoff);
    expect(sent.find(([, id]) => id === 37)?.[2]).toBe(5); // still five voices
    expect(sent.find(([, id]) => id === 12)?.[2]).toBe(2); // the filter is still on
  });
});

describe('Up Rough Ting desktop view: pad tools and output', () => {
  const tools = (): HTMLElement => screen.getByRole('group', { name: 'Pad tools' });

  it('Drive, the sidechain and Effect Solo are drawn without the ring and follow their MIDI routes', () => {
    const { container } = render(<Desk start={SAMPLE_PAD} />);
    const rows = ['master.masterDrive', 'master.duckSource', 'master.duckLength', 'master.duckShape', 'master.effectSolo'];
    expect(rows.filter((r) => !rowsOf(container).has(r))).toEqual([]);
    expect(rows.filter((r) => ringedOf(container).has(r))).toEqual([]);
    for (const key of ['masterDrive', 'duckSource', 'duckLength', 'duckShape']) {
      const pointer = knob(container, `master.${key}`).lastElementChild as SVGGElement;
      fireParamLiveSubscribers(`upRoughTing.master.${key}`, 0.25);
      const at = pointer.style.transform;
      expect(at, key).toMatch(/rotate\(/);
      fireParamLiveSubscribers(`upRoughTing.master.${key}`, 1);
      expect(pointer.style.transform, key).not.toBe(at);
    }
    fireEvent.click(screen.getByRole('button', { name: /^Effect solo/ }));
    expect(tingValue(config, 'master', 0, 'effectSolo')).toBe(1);
  });

  it('Chop to Pads offers 4, 8 and 12 parts, says which pads it fills, and asks the panel for the chop', () => {
    render(<Desk start={SAMPLE_PAD} />);
    expect(ringedOf(tools()).size).toBe(0);
    // the chosen pad is place 0 of group A, printed Dot: the pads after it are 0, Enter, 1, 2 ...
    expect(tools().textContent).toContain('Fills A 0 to A 6');
    fireEvent.click(screen.getByRole('button', { name: 'Chop in 12 parts' }));
    expect(tools().textContent).toContain('Fills A 0 to B Dot');
    fireEvent.click(screen.getByRole('button', { name: 'Chop in 4 parts' }));
    expect(screen.getByRole('button', { name: 'Chop in 4 parts' }).getAttribute('aria-pressed')).toBe('true');
    expect(tools().textContent).toContain('Fills A 0 to A 2');
    fireEvent.click(screen.getByRole('button', { name: /^Chop one in 4 equal parts/ }));
    expect(calls.chop.mock.calls).toEqual([[4]]);
    cleanup();
    render(<Desk start={SYNTH_PAD} />);
    expect(tools().textContent).toContain('A synth pad has no sample to chop');
  });

  it('Bounce to Pad says which pad gets the print, or why none does, and asks the panel for the bounce', () => {
    render(<Desk start={SAMPLE_PAD} />);
    // the chosen pad is the lowest of group A and holds the sample: the first empty pad is the one after it
    const key = screen.getByRole('button', { name: /^Bounce one to a pad: its sound with the main effects and their tails becomes a new sample on an empty pad/ });
    expect(key.getAttribute('aria-label') ?? key.textContent).toContain('The print goes to A 0');
    expect(key.querySelector('title')?.textContent ?? '').not.toContain('no sound yet');
    fireEvent.click(key);
    expect(calls.bounce).toHaveBeenCalledTimes(1);
    cleanup();
    render(<Desk start={{ sounds: [SOUND] }} />);
    expect(screen.getByRole('button', { name: /^Bounce .* No sound on this pad$/ })).toBeTruthy();
  });

  it('Note Repeat: a held pad repeats at the Timing at the song tempo, and stops when it is let go, cancelled, or the focus is lost', () => {
    vi.useFakeTimers();
    try {
      useTransportStore.setState({ bpm: 120, isPlaying: false });
      render(<Desk start={SAMPLE_PAD} />);
      const pad = document.querySelector('[role="button"][data-pad="9"]')!;
      const run = (ms: number): void => { act(() => { vi.advanceTimersByTime(ms); }); };
      fireEvent.pointerDown(pad);
      run(1000);
      expect(calls.pad.mock.calls).toEqual([[9, true]]); // Note Repeat is off: one press
      fireEvent.pointerUp(pad);
      const key = () => screen.getByRole('button', { name: /^Note repeat/ });
      fireEvent.click(key());
      expect(key().getAttribute('aria-pressed')).toBe('true');
      const ways: (() => void)[] = [() => fireEvent.pointerUp(pad), () => fireEvent.pointerCancel(pad), () => fireEvent.blur(pad), () => fireEvent.blur(window)];
      for (const letGo of ways) {
        calls.pad.mockClear();
        fireEvent.pointerDown(pad);
        run(125 * 3 + 10); // Sixteenth at 120 BPM: every 125 ms
        expect(calls.pad.mock.calls).toEqual([[9, true], [9, false], [9, true, 0], [9, false], [9, true, 0], [9, false], [9, true, 0]]);
        letGo();
        run(1000);
        expect(calls.pad.mock.calls).toHaveLength(8);
        expect(calls.pad.mock.calls[7]).toEqual([9, false]);
      }
      // a pen gives each repeat the pressure of that moment
      calls.pad.mockClear();
      fireEvent.pointerDown(pad, { pointerType: 'pen', pressure: 0.2 });
      run(130);
      fireEvent.pointerMove(pad, { pointerType: 'pen', pressure: 0.8 });
      run(125);
      fireEvent.pointerUp(pad);
      expect(calls.pad.mock.calls).toEqual([[9, true], [9, false], [9, true, 51], [9, false], [9, true, 204], [9, false]]);
      // switched off while a pad is held: the repeats end, the pad stays down
      calls.pad.mockClear();
      fireEvent.pointerDown(pad);
      fireEvent.click(key());
      run(1000);
      expect(calls.pad.mock.calls).toEqual([[9, true]]);
    } finally { vi.useRealTimers(); }
  });

  it('Note Repeat waits one step of the Timing at the song tempo, and falls on the grid of the song while it plays', () => {
    expect([0, 1, 2, 3, 4, 5].map((timing) => Math.round(tingRepeatWait(timing, 120, null)))).toEqual([500, 250, 167, 125, 83, 63]);
    expect(tingRepeatWait(3, 60, null)).toBe(250);
    expect(tingRepeatWait(3, 120, 1.1)).toBeCloseTo(75, 6); // to beat 1.25
    expect(tingRepeatWait(3, 120, 1.24)).toBeCloseTo(130, 6); // 1.25 is too near: to beat 1.5
    expect(tingRepeatWait(0, 120, 3.5)).toBeCloseTo(250, 6);
  });

  it('gives the desktop view and the voice plates both sets of materials, so the theme picks the cream box or the dark edition', () => {
    const { container } = render(<Desk start={SAMPLE_PAD} />);
    for (const root of ['[data-drawn-picture]', '[data-voice-plates]']) {
      expect(container.querySelector<HTMLElement>(root)!.style.getPropertyValue('--ting-case')).toBe('light-dark(#e9e2d0, #2e2f32)');
      expect(container.querySelector<HTMLElement>(root)!.style.getPropertyValue('--ting-white')).toBe('light-dark(#f8f6f0, #1f2022)');
    }
    const paints = [...container.querySelectorAll('[fill], [stroke]')].flatMap((el) => [el.getAttribute('fill'), el.getAttribute('stroke')]);
    expect(paints).toContain('var(--ting-white)');
    expect(paints).toContain('var(--ting-ink)');
    expect(paints.filter((p) => p && ['#e9e2d0', '#ece6d6', '#ebe7db', '#0f4a3d'].includes(p))).toEqual([]);
  });
});

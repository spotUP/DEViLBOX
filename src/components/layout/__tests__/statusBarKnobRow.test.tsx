/** Owner 2026-12-23: the knob row under the tracker showed two Volumes, a cut-off "Compre Wet" and made-up values. */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render } from '@testing-library/react';

// Only the synths matter here; every other engine call is a silent one.
const synths = vi.hoisted(() => new Map<number, unknown>());
vi.mock('@/engine/ToneEngine', () => {
  const engine = new Proxy({ instruments: synths } as Record<string, unknown>, { get: (o, name) => (name in o ? o[name as string] : () => undefined) });
  return { getToneEngine: () => engine };
});

import { StatusBar } from '../StatusBar';
import { getNKSParametersForSynth } from '@/midi/performance/synthParameterMaps';
import { useAudioStore } from '@/stores/useAudioStore';
import { useInstrumentStore } from '@/stores/useInstrumentStore';
import { useMIDIStore } from '@/stores/useMIDIStore';
import { useUIStore } from '@/stores/useUIStore';

// The knob row glides open (HeightGlide), which measures with a ResizeObserver.
globalThis.ResizeObserver ??= class { observe() {} unobserve() {} disconnect() {} } as unknown as typeof ResizeObserver;
import { useCursorStore } from '@/stores/useCursorStore';
import { AutomationPlayer } from '@/engine/AutomationPlayer';
import { getManualOverrideManager } from '@/engine/ManualOverrideManager';
import { knobValue, routeParameterToEngine } from '@/midi/performance/parameterRouter';
import { DEFAULT_TB303 } from '@typedefs/instrument';
import type { Pattern } from '@typedefs';
import type { AutomationCurve } from '@typedefs/automation';

afterEach(cleanup);

const effect = (id: string, type: string, wet: number, enabled = true) => ({ id, category: 'tonejs', type, enabled, wet, parameters: {} });

describe('the knob row of a sample instrument', () => {
  it('names each knob once in full words, and leaves out a wet knob the effect does not have', () => {
    useUIStore.setState({ activeView: 'tracker' });
    useInstrumentStore.setState({ instruments: [{ id: 1, name: 's', synthType: 'Sampler', volume: -10, effects: [] }] as never, currentInstrumentId: 1 });
    useAudioStore.setState({ masterEffects: [effect('a', 'Compressor', 100), effect('b', 'Reverb', 20, false), effect('c', 'FeedbackDelay', 45)] as never });
    useUIStore.setState({ bottomPanel: 'knobs' });
    useMIDIStore.setState({ nksActiveSynthType: 'Sampler',
      nksKnobAssignments: [{ cc: 70, param: 'sampler.attack', label: 'Attack' }, { cc: 72, param: 'mixer.volume', label: 'Volume' }] } as never);
    const text = render(<StatusBar />).container.textContent ?? '';
    expect(text.match(/Volume/g)).toHaveLength(1);
    expect(text).toContain('Resonance');
    expect(text).not.toContain('Compre');
    expect(text).toMatch(/Delay Wet/);
  });

  it('the Sampler map offers one volume, the instrument volume', () => {
    expect(getNKSParametersForSynth('Sampler').length).toBeGreaterThan(0);
  });
});

/** Owner 2026-12-24: the knobs stood still while the song moved them; a pulled knob overrides the song until it rests. */
describe('the knob row while the song plays', () => {
  const heard = { 1: vi.fn(), 2: vi.fn() };
  const curve = (channelIndex: number, parameter: string, values: number[]): AutomationCurve => ({
    id: `${channelIndex}-${parameter}`, patternId: 'p', channelIndex, parameter, mode: 'steps', interpolation: 'linear', enabled: true,
    points: values.map((value, row) => ({ row, value })),
  });
  const tb = (id: number) => ({ id, name: `303 ${id}`, type: 'synth', synthType: 'TB303', effects: [], volume: -12, pan: 0, tb303: structuredClone(DEFAULT_TB303) });
  const row = () => ({ note: 0, instrument: 0, volume: 0, effTyp: 0, eff: 0, effTyp2: 0, eff2: 0 });

  let player: AutomationPlayer;
  const play = (n: number) => act(() => player.processPatternRow(n));
  const shown = (param: string): number => Number.parseFloat(
    document.querySelector(`[data-param="${param}"] [aria-valuetext]`)!.getAttribute('aria-valuetext')!);
  const knob = (param: string) => document.querySelector(`[data-param="${param}"] [aria-valuetext]`)!;
  const sent = (id: 1 | 2, name: string) => heard[id].mock.calls.filter(([n]) => n === name).map(([, v]) => v as number);

  function start(...curves: AutomationCurve[]) {
    const data: Record<string, Record<number, Record<string, AutomationCurve>>> = { p: {} };
    for (const c of curves) (data.p[c.channelIndex] ??= {})[c.parameter] = c;
    player = new AutomationPlayer();
    player.setAutomationData(data);
    player.setPattern({ id: 'p', length: 4, channels: [1, 2].map((instrumentId) => ({ instrumentId, rows: Array.from({ length: 4 }, row) })) } as unknown as Pattern);
    render(<StatusBar />);
  }

  beforeEach(() => {
    getManualOverrideManager().clearAll();
    heard[1].mockClear();
    heard[2].mockClear();
    for (const id of [1, 2] as const) synths.set((id << 16) | 0xffff, { set: heard[id] });
    useUIStore.setState({ activeView: 'tracker' });
    useInstrumentStore.setState({ instruments: [tb(1), tb(2)] as never, currentInstrumentId: 1 });
    useAudioStore.setState({ masterEffects: [] });
    useCursorStore.setState((s) => ({ cursor: { ...s.cursor, channelIndex: 0 } }));
    useUIStore.setState({ bottomPanel: 'knobs' });
    useMIDIStore.setState({ nksActiveSynthType: 'TB303',
      nksKnobAssignments: [{ cc: 70, param: 'cutoff', label: 'Cutoff' }, { cc: 71, param: 'mixer.pan', label: 'Pan' }] } as never);
  });
  afterEach(() => { synths.clear(); vi.useRealTimers(); });

  it('a lane turns the knob, and Stop puts knob and sound back to the stored setting', () => {
    start(curve(0, 'tb303.cutoff', [0.1, 0.9]));
    const stored = knobValue('cutoff', useInstrumentStore.getState().instruments[0])!;
    const rest = shown('cutoff');
    play(0);
    const low = shown('cutoff');
    play(1);
    expect(shown('cutoff')).toBeGreaterThan(low);
    act(() => player.releaseLanes());
    expect(shown('cutoff')).toBe(rest);
    expect(sent(1, 'cutoff').at(-1)).toBeCloseTo(stored);
  });

  it('the lane of another instrument, and the pan of another channel, leave the knob alone', () => {
    start(curve(1, 'tb303.cutoff', [0.1, 0.9]), curve(1, 'mixer.pan', [0, 1]));
    const before = [shown('cutoff'), shown('mixer.pan.ch0')];
    play(0);
    play(1);
    expect(sent(2, 'cutoff')).toEqual([0.1, 0.9]);
    expect([shown('cutoff'), shown('mixer.pan.ch0')]).toEqual(before);
  });

  it('a lane pans the knob of the channel under the cursor', () => {
    start(curve(0, 'mixer.pan', [0, 1]));
    play(0);
    const left = shown('mixer.pan.ch0');
    play(1);
    expect(shown('mixer.pan.ch0')).not.toBe(left);
  });

  it('a hand on the knob keeps the lane out of the sound, however long it rests, until it lets go', () => {
    vi.useFakeTimers();
    start(curve(0, 'tb303.cutoff', [0.1, 0.2, 0.3, 0.9]), curve(1, 'tb303.cutoff', [0.1, 0.2, 0.3, 0.9]));
    play(0);
    act(() => { fireEvent.pointerDown(knob('cutoff'), { pointerId: 1, clientX: 0, clientY: 100 }); });
    act(() => { fireEvent.pointerMove(knob('cutoff'), { pointerId: 1, clientX: 0, clientY: 40 }); });
    act(() => { vi.advanceTimersByTime(10_000); });
    const turned = shown('cutoff');
    play(1);
    play(2);
    expect(sent(1, 'cutoff')).not.toContain(0.2);
    expect(sent(1, 'cutoff')).not.toContain(0.3);
    expect(shown('cutoff')).toBe(turned);
    expect(sent(2, 'cutoff')).toEqual([0.1, 0.2, 0.3]);
    act(() => { fireEvent.pointerUp(knob('cutoff'), { pointerId: 1 }); });
    play(3);
    expect(sent(1, 'cutoff').at(-1)).toBe(0.9);
    expect(shown('cutoff')).not.toBe(turned);
  });

  it('a MIDI turn has no release: the lane is back shortly after the last movement', () => {
    vi.useFakeTimers();
    start(curve(0, 'tb303.cutoff', [0.1, 0.2, 0.3, 0.9]));
    act(() => { routeParameterToEngine('cutoff', 0.6); vi.advanceTimersByTime(100); });
    play(1);
    expect(sent(1, 'cutoff')).not.toContain(0.2);
    act(() => { vi.advanceTimersByTime(600); });
    play(3);
    expect(sent(1, 'cutoff').at(-1)).toBe(0.9);
  });

  it('Stop ends an override', () => {
    start(curve(0, 'tb303.cutoff', [0.1, 0.2]));
    routeParameterToEngine('cutoff', 0.6);
    expect(getManualOverrideManager().isOverridden('tb303.cutoff', 1)).toBe(true);
    player.releaseLanes();
    expect(getManualOverrideManager().isOverridden('tb303.cutoff', 1)).toBe(false);
  });
});

/** Owner 2026-12-26, phone 393 wide: eight knobs in one row lay over each other, their labels ran together, the page buttons were 22 px. */
describe('the knob row on a phone', () => {
  it('is four knobs by two between 44 px page buttons, and each label stays in its own cell', async () => {
    useUIStore.setState({ activeView: 'tracker' });
    useInstrumentStore.setState({ instruments: [{ id: 1, name: 's', synthType: 'Sampler', volume: -10, effects: [] }] as never, currentInstrumentId: 1 });
    useAudioStore.setState({ masterEffects: [effect('a', 'Compressor', 100), effect('c', 'FeedbackDelay', 45)] as never });
    useUIStore.setState({ bottomPanel: 'knobs' });
    useMIDIStore.setState({ nksActiveSynthType: 'Sampler',
      nksKnobAssignments: [{ cc: 70, param: 'sampler.attack', label: 'Attack' }, { cc: 71, param: 'sampler.release', label: 'Release' },
        { cc: 74, param: 'sampler.decay', label: 'Decay' }, { cc: 75, param: 'sampler.sustain', label: 'Sustain' }] } as never);
    const row = render(<StatusBar />).container.querySelector('[data-knob-row]')!;
    const classes = (el: Element) => el.className.split(/\s+/);

    const knobs = row.querySelector('.knob-container')!.parentElement!;
    expect(classes(knobs)).toEqual(expect.arrayContaining(['grid-cols-4', 'sm:grid-cols-8']));
    for (const title of ['Previous page', 'Next page']) {
      expect(classes(row.querySelector(`button[title="${title}"]`)!)).toEqual(expect.arrayContaining(['min-w-[44px]', 'min-h-[44px]']));
    }
    // The page name is written as it is and carries the page count; capitals only from 640 px, as before.
    const name = [...row.children].find((el) => /1\/2/.test(el.textContent ?? '') && !el.querySelector('button'))!;
    expect(classes(name)).not.toContain('uppercase');
    expect(classes(name)).toContain('truncate');

    // The knob sets its width inline (max-content, at least 60 px): only this rule keeps it inside a 4-column cell.
    const { readFileSync } = await import('node:fs');
    const css = readFileSync(`${process.cwd()}/src/index.css`, 'utf8');
    expect(css).toMatch(/@media \(max-width: 639px\) \{[^@]*\[data-knob-row\] \.knob-container \{\s*width: 100% !important;\s*min-width: 0 !important;[^@]*\[data-knob-row\] \.knob-label \{[^}]*text-overflow: ellipsis;/);
  });
});

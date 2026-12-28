/**
 * BBE 362: every control of the drawn front and of the editor reaches the stored parameters and from there the machine's
 * worklet, the lamps show what the machine reports, and each parameter has a MIDI route.
 * Inventory: thoughts/shared/research/lemus-bbe362-parameter-audit-2026-12-28.md
 */
import React, { useState } from 'react';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render } from '@testing-library/react';
import type { EffectConfig } from '@typedefs/instrument';
import { installRealWebAudio, resolveWorkletsFromPublic, servePublicToFetch } from '@/test/audio/realWebAudio';
import { BBE362_PARAMS, type Bbe362ParamKey } from '@engine/lemus/lemusEffects';
import type { LemusEffect } from '@engine/lemus/LemusEffect';

const live = vi.hoisted(() => ({ nodes: [] as unknown[] }));
vi.mock('@engine/ToneEngine', () => ({ getToneEngine: () => ({ getEffectNodes: () => live.nodes }) }));

type Message = { type: string; index?: number; value?: number };
type Port = { postMessage: (m: Message) => void; onmessage: (e: { data: unknown }) => void };
let Bbe362Editor: typeof import('../../editors/Bbe362Editor').Bbe362Editor;
let applyDiff: typeof import('@engine/tone/EffectParameterEngine').applyEffectParametersDiff;
let Effect: typeof import('@engine/lemus/LemusEffect').LemusEffect;
let route: typeof import('@/midi/performance/parameterRouter').routeParameterToEngine;
let store: typeof import('@stores/useInstrumentStore').useInstrumentStore;

beforeAll(async () => {
  installRealWebAudio();
  resolveWorkletsFromPublic();
  servePublicToFetch();
  const Tone = await import('tone');
  Tone.setContext(new Tone.Context(new OfflineAudioContext(2, 48000, 48000) as unknown as AudioContext));
  ({ LemusEffect: Effect } = await import('@engine/lemus/LemusEffect'));
  ({ applyEffectParametersDiff: applyDiff } = await import('@engine/tone/EffectParameterEngine'));
  ({ Bbe362Editor } = await import('../../editors/Bbe362Editor'));
  ({ routeParameterToEngine: route } = await import('@/midi/performance/parameterRouter'));
  ({ useInstrumentStore: store } = await import('@stores/useInstrumentStore'));
}, 120000);

const portOf = (effect: LemusEffect) => (effect as unknown as { node: { port: Port } | null }).node?.port;
const isReady = (effect: LemusEffect) => (effect as unknown as { ready: boolean }).ready;
let effect: LemusEffect;
let sent: Message[] = [];
/** The machine reports its lamps, as the worklet posts them */
const lamps = (bits: number) => act(() => portOf(effect)!.onmessage({ data: { type: 'lamps', lamps: bits } }));

beforeEach(async () => {
  effect = new Effect('LemusBbe362');
  await vi.waitFor(() => expect(isReady(effect)).toBe(true), { timeout: 30000 });
  sent = [];
  vi.spyOn(portOf(effect)!, 'postMessage').mockImplementation((m) => { sent.push(m); });
  live.nodes = [effect];
}, 60000);
afterEach(() => { cleanup(); effect.dispose(); live.nodes = []; });

/** The effect slot of the app: an edit is stored, and what changed goes to the running machine */
let stored: Record<string, number | string> = {};
const Slot: React.FC<{ parameters?: Record<string, number> }> = ({ parameters = {} }) => {
  const [values, setValues] = useState<Record<string, number | string>>(parameters);
  return (
    <Bbe362Editor
      effect={{ id: 'fx', category: 'wasm', type: 'LemusBbe362', enabled: true, wet: 100, parameters: values } as EffectConfig}
      onUpdateParameter={(key, value) => {
        stored = { ...stored, [key]: value };
        setValues((v) => ({ ...v, [key]: value }));
        applyDiff(effect, 'LemusBbe362', { [key]: value });
      }}
      onUpdateWet={() => undefined}
    />
  );
};
beforeEach(() => { stored = {}; });

const index = (key: Bbe362ParamKey) => BBE362_PARAMS.findIndex((p) => p.key === key);
const reached = (key: Bbe362ParamKey, value: number) => {
  expect(stored[key]).toBe(value);
  expect(effect.getParam(key)).toBe(value);
  expect(sent.at(-1)).toEqual({ type: 'setParam', index: index(key), value });
};
const control = (container: HTMLElement, key: string) => container.querySelector<SVGElement>(`svg [data-param="${key}"]`)!;

describe('the drawn BBE 362', () => {
  it('has exactly one control for each parameter and shows its three lamps', () => {
    const { container } = render(<Slot />);
    for (const p of BBE362_PARAMS) expect(container.querySelectorAll(`svg [data-param="${p.key}"]`).length, p.key).toBe(1);
    for (const lamp of ['clipA', 'clipB', 'functionLamp']) expect(control(container, lamp), lamp).not.toBeNull();
  });

  it.each(['lo', 'process', 'input'] as const)('the %s knob reaches the machine at both ends, and a double click returns it', (key) => {
    const { container } = render(<Slot />);
    const p = BBE362_PARAMS[index(key)];
    const knob = control(container, key).querySelector('[role="slider"]')!;
    fireEvent.keyDown(knob, { key: 'End' });
    reached(key, p.max);
    fireEvent.keyDown(knob, { key: 'Home' });
    reached(key, p.min);
    fireEvent.doubleClick(knob);
    reached(key, p.def);
  });

  it.each(['function', 'power'] as const)('the %s switch reaches the machine, by click and by key', (key) => {
    const { container } = render(<Slot />);
    const knob = () => control(container, key);
    expect(knob().getAttribute('aria-checked')).toBe('true');
    fireEvent.click(knob());
    reached(key, 0);
    expect(knob().getAttribute('aria-checked')).toBe('false');
    fireEvent.keyDown(knob(), { key: 'Enter' });
    reached(key, 1);
  });

  it('two controls moved in turn keep each other', () => {
    const { container } = render(<Slot />);
    fireEvent.keyDown(control(container, 'lo').querySelector('[role="slider"]')!, { key: 'End' });
    fireEvent.keyDown(control(container, 'process').querySelector('[role="slider"]')!, { key: 'Home' });
    expect(stored).toEqual({ lo: 9, process: 1 });
  });

  it('points each knob at the first and the last printed dot at its ends', () => {
    const { container } = render(<Slot parameters={{ lo: 1, process: 9 }} />);
    const pointer = (key: string) => control(container, key).querySelector<SVGGElement>('g[style*="rotate"]')!.style.transform;
    expect(pointer('lo')).toBe('rotate(-120deg)');
    expect(pointer('process')).toBe('rotate(120deg)');
  });

  it('shows the lamps the machine reports, with the brightness of Clip', () => {
    const { container } = render(<Slot />);
    const level = (id: string) => Number(control(container, id).getAttribute('data-level'));
    lamps(0x100 | 15 | (3 << 4));
    expect([level('clipA'), level('clipB'), level('functionLamp')]).toEqual([1, 0.2, 1]);
    expect(control(container, 'functionLamp').getAttribute('aria-label')).toBe('Function Lamp: Green, In');
    lamps(0x200);
    expect([level('clipA'), level('clipB')]).toEqual([0, 0]);
    expect(control(container, 'functionLamp').getAttribute('aria-label')).toBe('Function Lamp: Red, Out');
    lamps(0);
    expect(level('functionLamp')).toBe(0);
  });

  // The worklet reports changes only: the lamp of a unit that was already on stayed dark in a panel opened later
  it('shows the lamps as they stand when it opens after the machine reported them', () => {
    lamps(0x100);
    const { container } = render(<Slot />);
    expect(control(container, 'functionLamp').getAttribute('data-level')).toBe('1');
  });

  it('is dark, and does not fail, while no copy runs', () => {
    live.nodes = [];
    const { container } = render(<Slot />);
    expect(control(container, 'functionLamp').getAttribute('data-level')).toBe('0');
  });

  it('names its origin and carries no maker claim', () => {
    const { container } = render(<Slot />);
    expect(container.textContent).toContain('AGPL-3.0');
    expect(container.textContent).toContain('Not affiliated with BBE Sound');
  });
});

describe('the BBE 362 editor', () => {
  it('has a control for each parameter that reaches the machine, and the three lamps', () => {
    const { container, getByText, getByRole } = render(<Slot />);
    fireEvent.click(getByText('Show Knobs'));
    expect(container.querySelector('svg[aria-label$="front panel"]')).toBeNull();
    for (const key of ['lo', 'process', 'input'] as const) {
      const p = BBE362_PARAMS[index(key)];
      fireEvent.doubleClick(getByRole('slider', { name: p.label }));
      reached(key, p.def);
    }
    fireEvent.click(container.querySelector('[aria-label="Function"]')!);
    reached('function', 0);
    fireEvent.click(container.querySelector('[aria-label="Power"]')!);
    reached('power', 0);
    lamps(0x200 | 15);
    const level = (name: string) => container.querySelector(`[data-lamp="${name}"]`)!.getAttribute('data-level');
    expect([level('Clip A'), level('Clip B'), level('Function Lamp')]).toEqual(['1', '0', '1']);
  });
});

describe('BBE 362 by MIDI', () => {
  it.each(BBE362_PARAMS.map((p) => [p.key, p] as const))('bbe362.%s sets the effect of the instrument', (key, p) => {
    const fx = { id: 'fx', category: 'wasm', type: 'LemusBbe362', enabled: true, wet: 100, parameters: {} };
    const updateEffect = vi.spyOn(store.getState(), 'updateEffect').mockImplementation(() => undefined);
    store.setState({ instruments: [{ id: 1, name: 'Test', synthType: 'Synth', effects: [fx] } as never], currentInstrumentId: 1, updateEffect });
    route(`bbe362.${key}`, 1, 1);
    expect(updateEffect).toHaveBeenCalledWith(1, 'fx', { parameters: { [key]: p.max } });
  });
});

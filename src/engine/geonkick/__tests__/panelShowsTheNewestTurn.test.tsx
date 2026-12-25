/**
 * A MIDI turn is stored beside the preset and applied after it. The panel showed the preset's value instead, and an edit
 * on the panel of an instrument without a preset was stored nowhere, so the older turn came back when the song was opened.
 */
import { afterEach, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';

type KnobProps = { label: string; value: number; onChange: (v: number) => void };
const knobs = vi.hoisted(() => new Map<string, unknown>());
const posted = vi.hoisted(() => [] as number[]);
vi.mock('@components/controls/Knob', () => ({ Knob: (p: KnobProps) => { knobs.set(p.label, p); return null; } }));
vi.mock('../GeonkickEngine', async (original) => ({
  ...(await original<object>()),
  GeonkickEngine: class {
    static ofInstrument = () => null;
    output = {};
    ready = () => Promise.resolve();
    setLimiter = (v: number) => { posted.push(v); };
    constructor() { return new Proxy(this, { get: (t, key) => Reflect.get(t, key) ?? (() => {}) }); }
  },
}));
vi.stubGlobal('fetch', async () => ({ ok: true, json: async () => ({ bundles: [] }) }));

import { GeonkickControls } from '@/components/instruments/controls/GeonkickControls';
import type { GeonkickConfig } from '@typedefs/instrument';
import { GeonkickSynth } from '../GeonkickSynth';

const knob = (label: string) => knobs.get(label) as KnobProps;
/** Opens the panel on this config; the returned function gives the config after the edits made there. */
async function open(config: GeonkickConfig): Promise<() => GeonkickConfig> {
  cleanup();
  knobs.clear();
  let now = config;
  render(<GeonkickControls config={config} instrumentId={1} onChange={(u: Partial<GeonkickConfig>) => { now = { ...now, ...u }; }} />);
  fireEvent.click(await screen.findByRole('tab', { name: /^kick$/i }));
  return () => now;
}
async function limiterOfNewKick(config: GeonkickConfig): Promise<number> {
  posted.length = 0;
  new GeonkickSynth(config, 1);
  await vi.waitFor(() => expect(posted.length).toBeGreaterThan(0));
  return posted.at(-1)!;
}
afterEach(cleanup);

it.each([
  ['with a preset', { preset: { kick: { limiter: 1, ampl_env: { length: 300 } } } }],
  ['without a preset', {}],
])('%s, the panel shows the MIDI turn, and a later panel edit wins on reopen', async (_, start) => {
  const midi = { ...start, knobs: { limiter: 0.3, length: 2 } } as unknown as GeonkickConfig;
  const edited = await open(midi);
  expect(knob('Limiter').value).toBeCloseTo(0.3);
  expect(knob('Length').value).toBeCloseTo(2);
  expect(await limiterOfNewKick(midi)).toBeCloseTo(0.3);

  knob('Limiter').onChange(1.2);
  const saved = structuredClone(edited());
  await open(saved);
  expect(knob('Limiter').value).toBeCloseTo(1.2);
  expect(knob('Length').value).toBeCloseTo(2); // the other turn stays
  expect(await limiterOfNewKick(saved)).toBeCloseTo(1.2);
});

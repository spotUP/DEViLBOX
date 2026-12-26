// The Raffo Minimoog had only the knob page. Its drawn panel must carry every one of the 32 engine parameters,
// and each control must reach the stored config over its whole range and have a MIDI route.
// Inventory: thoughts/shared/research/raffo-minimoog-parameter-audit-2026-12-26.md.
import { describe, it, expect, afterEach } from 'vitest';
import { render, cleanup, fireEvent } from '@testing-library/react';
import { ConfigHardwareUI, hasHardwareUI, hardwareUIIsDefault } from '../HardwareUIWrapper';
import { DEFAULT_RAFFO, RaffoParam } from '@engine/raffo/RaffoSynth';
import { RAFFO_LAYOUT } from '@constants/synthLayouts/raffo';
import { storedPathOfLane, engineSettingOfLane } from '@/midi/performance/parameterRouter';
import type { InstrumentConfig } from '@typedefs/instrument';

afterEach(cleanup);

type Range = { key: string; min: number; max: number };
/** Every control of the layout page: the panel must reach the same ranges. */
function layoutRanges(): Map<string, Range> {
  const found = new Map<string, Range>();
  const walk = (node: unknown): void => {
    if (Array.isArray(node)) return node.forEach(walk);
    if (!node || typeof node !== 'object') return;
    const c = node as { key?: string; min?: number; max?: number; options?: Array<{ value: string }> };
    if (typeof c.key === 'string' && c.key in DEFAULT_RAFFO) {
      const values = c.options?.map((o) => Number(o.value));
      found.set(c.key, { key: c.key, min: values ? Math.min(...values) : c.min ?? 0, max: values ? Math.max(...values) : c.max ?? 1 });
    }
    Object.values(node).forEach(walk);
  };
  walk(RAFFO_LAYOUT.sections);
  return found;
}

const SLIDERS: Array<[label: string, key: string]> = [
  ['Glide', 'glide'], ['Volume', 'volume'],
  ...[0, 1, 2, 3].flatMap((i): Array<[string, string]> => [
    [`Oscillator ${i + 1} Range`, `range${i}`], [`Oscillator ${i + 1} Frequency`, `tuning${i}`],
    [`Oscillator ${i + 1} Waveform`, `wave${i}`], [`Oscillator ${i + 1} Volume`, `vol${i}`],
  ]),
  ['Cutoff Frequency', 'filterCutoff'], ['Emphasis', 'filterResonance'],
  ['Filter Contour Attack Time', 'filterAttack'], ['Filter Contour Decay Time', 'filterDecay'],
  ['Filter Contour Sustain Level', 'filterSustain'], ['Filter Contour Release', 'filterRelease'],
  ['Loudness Contour Attack Time', 'attack'], ['Loudness Contour Decay Time', 'decay'],
  ['Loudness Contour Sustain Level', 'sustain'], ['Loudness Contour Release', 'release'],
];
const SWITCHES: Array<[label: string, key: string]> = [0, 1, 2, 3].map((i) => [`Oscillator ${i + 1} On`, `oscButton${i}`]);

function panel() {
  let stored: Record<string, unknown> = { ...DEFAULT_RAFFO };
  const view = render(<ConfigHardwareUI synthType="RaffoSynth" config={stored} onConfigChange={(next) => { stored = next; }} instrumentId={1} />);
  return { ...view, stored: () => stored };
}

describe('Minimoog panel of the Raffo synth', () => {
  it('is the default view and one drawn front panel', () => {
    expect(hasHardwareUI('RaffoSynth')).toBe(true);
    expect(hardwareUIIsDefault('RaffoSynth')).toBe(true);
    const { container } = panel();
    expect(container.querySelectorAll('svg[aria-label$="front panel"]').length).toBe(1);
    expect(container.querySelector('svg[aria-label="Minimoog front panel"]')).toBeTruthy();
    // Drawn with the realistic parts (wooden case, skirted knobs); static paint only, no filter.
    expect(container.querySelector('svg[aria-label="Minimoog front panel"] #rp-wood')).toBeTruthy();
    expect(container.querySelectorAll('svg[aria-label="Minimoog front panel"] [fill="url(#rp-metal)"]').length).toBe(28);
    expect(container.querySelector('filter, [filter]')).toBeNull();
  });

  it('has one control per engine parameter and no other', () => {
    const { getAllByRole } = panel();
    const keys = [...SLIDERS, ...SWITCHES].map(([, key]) => key).sort();
    expect(keys).toEqual(Object.keys(DEFAULT_RAFFO).sort());
    expect(keys.length).toBe(Object.keys(RaffoParam).length);
    expect(getAllByRole('slider').length).toBe(SLIDERS.length);
    expect(getAllByRole('switch').length).toBe(SWITCHES.length);
  });

  it.each(SLIDERS)('%s reaches the stored config over its whole range', (label, key) => {
    const range = layoutRanges().get(key)!;
    const { getByRole, stored } = panel();
    const knob = getByRole('slider', { name: label });
    fireEvent.keyDown(knob, { key: 'End' });
    expect(stored()[key]).toBeCloseTo(range.max, 6);
    fireEvent.keyDown(knob, { key: 'Home' });
    expect(stored()[key]).toBeCloseTo(range.min, 6);
  });

  it.each(SWITCHES)('%s switches the oscillator in the stored config', (label, key) => {
    const { getByRole, stored } = panel();
    const before = Number((DEFAULT_RAFFO as unknown as Record<string, number>)[key]);
    fireEvent.click(getByRole('switch', { name: label }));
    expect(stored()[key]).toBe(before ? 0 : 1);
  });

  it('every parameter has a MIDI route to the same stored key', () => {
    const instrument = { id: 1, name: 'Test', synthType: 'RaffoSynth', raffo: { ...DEFAULT_RAFFO } } as unknown as InstrumentConfig;
    for (const key of Object.keys(DEFAULT_RAFFO)) {
      expect(storedPathOfLane(`raffo.${key}`, instrument), key).toBe(`raffo.${key}`);
      expect(engineSettingOfLane(`raffo.${key}`, instrument, 1)?.key, key).toBe(key);
    }
  });
});

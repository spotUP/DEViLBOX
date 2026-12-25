/** KNOBSTORE-LEFT: the Synare panel wrote osc2.*, which the synth never reads (its config has oscillator2), and showed 0-1 values as 0% or 1%. */
import { expect, it } from 'vitest';
import { SYNARE_LAYOUT } from '../synare';
import { DEFAULT_SYNARE } from '@typedefs/instrument';

const controls = (SYNARE_LAYOUT.tabs ?? []).flatMap((t) => t.sections).flatMap((s) => s.controls).filter((c) => !c.key.startsWith('~'));
const stored = (key: string) => key.split('.').reduce<unknown>((node, k) => (node as Record<string, unknown> | undefined)?.[k], DEFAULT_SYNARE);

it('every Synare control edits a setting the synth has, with its default on the knob', () => {
  const wrong = controls.filter((c) => {
    const value = stored(c.key);
    return value === undefined || (c.type === 'knob' && !(Number(value) >= Number(c.min) && Number(value) <= Number(c.max)));
  });
  expect(wrong.map((c) => c.key)).toEqual([]);
});

it('the second oscillator is tuned in semitones, the noise colour runs to 100, a 0-1 setting reads in percent', () => {
  const knob = (key: string) => controls.find((c) => c.key === key);
  expect(knob('oscillator2.detune')).toMatchObject({ min: -24, max: 24 });
  expect(knob('noise.color')).toMatchObject({ min: 0, max: 100 });
  for (const key of ['oscillator2.mix', 'noise.mix', 'envelope.sustain']) {
    const c = knob(key);
    expect(c?.type === 'knob' && c.formatValue?.(0.5)).toBe('50%');
  }
});

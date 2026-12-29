/**
 * presets.ts - sounds made for this port. The factory patches of the unit are in its ROM, which is not part of DEViLBOX;
 * a user's own .syx files load in the editor (sysex.ts).
 */
import { DESTINATIONS, PARAMS, SOURCES } from './machine';

type Values = Readonly<Record<string, number>>;

/** Matrix routes as [source, amount, destination], from bus 1 on */
const buses = (...routes: ReadonlyArray<readonly [source: typeof SOURCES[number], amount: number, dest: string]>): Values =>
  Object.fromEntries(routes.flatMap(([source, amount, dest], i) => {
    const to = DESTINATIONS.indexOf(dest);
    if (to < 1) throw new Error(`no destination ${dest}`);
    return [[`mod${i + 1}_source`, SOURCES.indexOf(source)], [`mod${i + 1}_amount`, amount], [`mod${i + 1}_dest`, to]];
  }));

const env = (n: 1 | 2 | 3, attack: number, decay: number, sustain: number, release: number, more: Values = {}): Values => ({
  [`env${n}_attack`]: attack, [`env${n}_decay`]: decay, [`env${n}_sustain`]: sustain, [`env${n}_release`]: release, [`env${n}_amount`]: 63,
  ...Object.fromEntries(Object.entries(more).map(([key, value]) => [`env${n}_${key}`, value])),
});
/** Both oscillators as sawtooths, a little apart, into a filter that follows the keys */
const TWO_SAWS: Values = { osc1_wave: 2, osc2_wave: 2, osc2_detune: 6, mix: 31, filter_keys: 2 };
/** Lever 2 brings the vibrato in on both oscillators */
const WHEEL: Values = { osc1_levers: 3, osc2_levers: 3, vib_speed: 58 };

const PRESETS: ReadonlyArray<readonly [name: string, values: Values]> = [
  ['Init', {}],
  ['Brass Section', { ...TWO_SAWS, ...WHEEL, cutoff: 46, resonance: 8, filter_env1: 50, ...env(1, 22, 34, 30, 24, { velocity: 20 }), ...env(2, 12, 30, 52, 22) }],
  ['Warm Strings', { ...TWO_SAWS, ...WHEEL, osc2_detune: 9, cutoff: 78, ...env(2, 36, 20, 60, 38), osc1_wave: 3, osc1_width_lfo2: 44, lfo2_speed: 38, lfo2_amount: 40 }],
  ['Wide Pad', { ...TWO_SAWS, osc2_detune: 12, cutoff: 60, resonance: 14, filter_env1: 40, ...env(1, 46, 48, 30, 46), ...env(2, 40, 30, 60, 48), lfo1_speed: 22, lfo1_amount: 40, ...buses(['LFO 1', 38, 'Filter Frequency'], ['LFO 1', -34, 'Oscillator 2 Frequency']) }],
  ['Fat Bass', { ...TWO_SAWS, osc2_wave: 3, osc2_freq: 0, osc2_detune: 4, cutoff: 34, resonance: 20, filter_env1: 48, ...env(1, 0, 26, 8, 14, { velocity: 24 }), ...env(2, 0, 34, 44, 12), key_mode: 0 }],
  ['Rubber Bass', { osc1_wave: 1, osc1_width: 20, osc2_wave: 2, osc2_freq: 0, osc2_shape: 63, mix: 36, cutoff: 28, resonance: 44, filter_env1: 47, filter_keys: 2, ...env(1, 4, 22, 0, 16), ...env(2, 0, 36, 30, 14) }],
  ['Unison Lead', { ...TWO_SAWS, ...WHEEL, osc2_detune: 8, key_mode: 2, cutoff: 80, resonance: 10, filter_env1: 40, ...env(1, 0, 34, 30, 20), ...env(2, 0, 20, 63, 18), osc1_porta: 1, osc2_keys: 1, porta_rate: 18, vca1: 40 }],
  ['Sync Lead', { ...WHEEL, sync: 3, osc1_wave: 2, osc2_wave: 2, osc2_freq: 7, mix: 20, cutoff: 100, filter_keys: 2, ...env(1, 0, 36, 10, 20), ...env(2, 0, 20, 60, 18), ...buses(['Envelope 1', 62, 'Oscillator 2 Frequency']) }],
  ['Sync Sweep', { sync: 3, osc1_wave: 2, osc2_wave: 2, mix: 10, cutoff: 108, ...env(1, 40, 46, 20, 30), ...env(2, 4, 20, 63, 28), ...buses(['Envelope 1', 63, 'Oscillator 2 Frequency']) }],
  ['Electric Piano', { osc1_wave: 2, osc1_shape: 63, osc2_wave: 1, osc2_width: 8, osc2_freq: 12, mix: 44, cutoff: 62, filter_keys: 2, filter_env1: 44, ...env(1, 0, 30, 0, 22, { velocity: 40 }), ...env(2, 0, 44, 12, 24, { velocity: 24, amount: 48 }) }],
  ['Clavinet', { osc1_wave: 1, osc1_width: 6, osc2_wave: 1, osc2_width: 12, osc2_freq: 12, mix: 40, cutoff: 58, resonance: 26, filter_keys: 2, filter_env1: 46, ...env(1, 0, 20, 6, 10, { velocity: 36 }), ...env(2, 0, 34, 10, 8) }],
  ['Organ', { osc1_wave: 2, osc1_shape: 63, osc2_wave: 2, osc2_shape: 63, osc2_freq: 12, mix: 34, cutoff: 96, filter_keys: 2, osc1_click: 1, osc2_click: 1, ...env(2, 0, 0, 63, 4) }],
  ['Glass Bell', { osc1_wave: 2, osc1_shape: 63, osc2_wave: 2, osc2_shape: 63, osc2_freq: 19, osc2_detune: 7, mix: 34, cutoff: 70, filter_keys: 2, fm: 0, fm_env3: 56, ...env(3, 0, 40, 0, 36), ...env(2, 0, 48, 0, 46) }],
  ['Metal Hit', { osc1_wave: 2, osc1_freq: 19, osc2_wave: 1, osc2_freq: 31, osc2_detune: 13, mix: 50, cutoff: 74, resonance: 30, fm: 50, filter_env1: 40, ...env(1, 0, 30, 0, 26), ...env(2, 0, 38, 0, 34) }],
  ['Pluck', { ...TWO_SAWS, cutoff: 40, resonance: 22, filter_env1: 54, ...env(1, 0, 22, 0, 20), ...env(2, 0, 36, 0, 26) }],
  ['Harp', { osc1_wave: 2, osc1_shape: 40, osc2_wave: 1, osc2_width: 16, mix: 42, cutoff: 56, filter_keys: 2, filter_env1: 46, ...env(1, 0, 30, 0, 30), ...env(2, 0, 44, 0, 40) }],
  ['Pulse Width Pad', { osc1_wave: 1, osc2_wave: 1, osc2_detune: 7, mix: 31, osc1_width_lfo2: 48, osc2_width_lfo2: -48, lfo2_speed: 36, lfo2_amount: 50, cutoff: 72, resonance: 6, filter_keys: 2, ...env(2, 34, 20, 60, 42) }],
  ['Resonant Sweep', { ...TWO_SAWS, cutoff: 30, resonance: 50, filter_env1: 57, ...env(1, 50, 52, 20, 44), ...env(2, 10, 20, 63, 40) }],
  ['Random Filter', { ...TWO_SAWS, cutoff: 62, resonance: 40, lfo1_speed: 58, lfo1_wave: 4, lfo1_amount: 63, ...env(2, 0, 20, 63, 24), ...buses(['LFO 1', 50, 'Filter Frequency']) }],
  ['Tempo Gate', { ...TWO_SAWS, cutoff: 84, resonance: 12, lfo1_sync: 14, lfo1_speed: 60, lfo1_wave: 3, lfo1_amount: 63, vca2_env2: 0, ...env(2, 0, 0, 63, 10), env1_amount: 63, env1_decay: 24, env1_sustain: 0, env1_release: 10, env1_lfo: 1, ...buses(['Envelope 1', 63, 'Amplifier 2']) }],
  ['Velocity Stab', { ...TWO_SAWS, osc1_wave: 3, cutoff: 40, resonance: 16, filter_env1: 40, ...env(1, 0, 28, 6, 18), ...env(2, 0, 34, 20, 16), ...buses(['Velocity', 50, 'Filter Frequency']) }],
  ['Soft Flute', { ...WHEEL, osc1_wave: 2, osc1_shape: 63, osc2_wave: 4, mix: 58, cutoff: 66, filter_keys: 2, ...env(2, 22, 20, 58, 20), ...env(1, 0, 24, 0, 10), ...buses(['Envelope 1', -40, 'Oscillator Mix'], ['Ramp 1', 34, 'Oscillator 1 Pulse Width']), ramp1_rate: 40 }],
  ['Wind', { osc1_wave: 0, osc2_wave: 4, mix: 0, cutoff: 100, resonance: 30, lfo1_speed: 18, lfo1_amount: 63, ...env(2, 34, 20, 63, 46), ...buses(['LFO 1', 48, 'Filter Frequency']) }],
  ['Noise Snare', { osc1_wave: 2, osc1_shape: 63, osc2_wave: 4, mix: 30, cutoff: 127, resonance: 4, ...env(1, 0, 14, 0, 12), ...env(2, 0, 28, 0, 20), ...buses(['Envelope 1', 56, 'Oscillator 1 Frequency']) }],
];

/** Every row of a sound is written; what belongs to the player (levers, pedals, volume, tuning, the unit) stays as it is. */
const STAYS = new Set(['Performance', 'Unit']);

export const MATRIX_PRESETS: ReadonlyArray<{ name: string; config: { params: (number | null)[] } }> = PRESETS.map(([name, values]) => {
  for (const key of Object.keys(values)) if (!PARAMS.some((p) => p.key === key)) throw new Error(`${name}: no parameter ${key}`);
  return { name, config: { params: PARAMS.map((p) => (STAYS.has(p.section) ? null : values[p.key] ?? p.def)) } };
});

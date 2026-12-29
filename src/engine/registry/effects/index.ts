/**
 * Effect registrations — imported eagerly at startup.
 *
 * Eager: Tone.js + custom effects, WASM effects, WAM plugins
 * Lazy: Buzzmachine, Neural effects (loaded on first use)
 */

import { EffectRegistry } from '../EffectRegistry';

// ── Eager registrations ───────────────────────────────────────────────────
import './tonejs';
import './wasm';
import './lemus';
import './pedals';
import './pitchFormant';
import './tumult';
import './rebirth';
import './tapesimulator';
import './wam'; // the plugins themselves load when one is made

// ── Lazy: Neural effects ─────────────────────────────────────────────────
EffectRegistry.registerLazy(
  ['Neural'],
  () => import('./neural').then(() => {}),
);

// ── Lazy: Buzzmachine effects (22 effects) — loads the buzz WASM engine on first use ──
EffectRegistry.registerLazy(
  [
    'ArguruDistortion', 'ElakSVF', 'ElakDist2', 'JeskolaDistortion', 'GeonikOverdrive',
    'GraueSoftSat', 'WhiteNoiseStereoDist', 'CyanPhaseNotch', 'QZfilter', 'FSMPhilta',
    'JeskolaDelay', 'JeskolaCrossDelay', 'JeskolaFreeverb', 'FSMPanzerDelay', 'FSMChorus',
    'FSMChorus2', 'WhiteNoiseWhiteChorus', 'BigyoFrequencyShifter', 'GeonikCompressor',
    'LdSLimit', 'OomekExciter', 'DedaCodeStereoGain',
  ],
  () => import('./buzzmachine').then(() => {}),
);

/**
 * The four pedals that were plugins on another server: pedals-wasm/PedalsWASM.cpp has the sound, this table the controls.
 * `kind` and the order of `params` are the C++ enum and its PARAMS table (pedals.test.ts holds them together).
 */
import type { MutableParam } from '@constants/cloudsWarps';
import type { EffectPreset } from '@typedefs/instrument';

export interface Pedal {
  kind: number;
  name: string;
  group: string;
  description: string;
  credit: string;
  prefix: string;
  params: readonly (MutableParam & { unit: string; log?: true })[];
  presets: readonly EffectPreset[];
}

export const PEDALS = {
  BigMuff: {
    kind: 0, name: 'Big Muff', group: 'Distortion', prefix: 'bigMuff',
    description: 'Big Muff Pi style fuzz pedal: Drive, a Tone that blends lows and highs, and a clean share through Output',
    credit: 'Sound after the Big Muff of the Guitarix project (GPL-2.0-or-later). Electro-Harmonix and Big Muff are names of their owners.',
    params: [
      { key: 'input', label: 'Input', min: -24, max: 12, def: 0, unit: 'dB' },
      { key: 'drive', label: 'Drive', min: -3, max: 100, def: 1, unit: '' },
      { key: 'tone', label: 'Tone', min: 0, max: 100, def: 50, unit: '%' },
      { key: 'output', label: 'Output', min: 50, max: 100, def: 100, unit: '%' },
    ],
    presets: [
      { name: 'Warm Push', params: { input: 0, drive: 1, tone: 50, output: 100 } },
      { name: 'Wall of Fuzz', params: { input: 6, drive: 60, tone: 45, output: 100 } },
      { name: 'Doom Bass', params: { input: 3, drive: 80, tone: 10, output: 80 } },
      { name: 'Thin Lead', params: { input: 6, drive: 45, tone: 95, output: 100 } },
      { name: 'Half Clean Drums', params: { input: -6, drive: 30, tone: 60, output: 60 } },
      { name: 'Everything Right', params: { input: 12, drive: 100, tone: 70, output: 100 } },
      { name: 'Soft Edge', params: { input: -9, drive: 12, tone: 35, output: 90 } },
    ],
  },
  TS9Overdrive: {
    kind: 1, name: 'TS-9 Overdrive', group: 'Distortion', prefix: 'ts9',
    description: 'Tube Screamer style overdrive pedal: Drive, Tone and Level, with the middle pushed forward',
    credit: 'Sound of the Guitarix project: Hermann Meyer, James Warden, Andreas Degert, Pete Shorthose (GPL-2.0-or-later). Ibanez and Tube Screamer are names of their owners.',
    params: [
      { key: 'drive', label: 'Drive', min: 0, max: 100, def: 50, unit: '%' },
      { key: 'tone', label: 'Tone', min: 100, max: 1000, def: 400, unit: 'Hz', log: true },
      { key: 'level', label: 'Level', min: -20, max: 4, def: -16, unit: 'dB' },
    ],
    presets: [
      { name: 'Middle of Everything', params: { drive: 50, tone: 400, level: -16 } },
      { name: 'Clean Boost', params: { drive: 0, tone: 800, level: -8 } },
      { name: 'Before the Amp', params: { drive: 15, tone: 600, level: -10 } },
      { name: 'Singing Lead', params: { drive: 85, tone: 700, level: -17 } },
      { name: 'Dark Crunch', params: { drive: 65, tone: 200, level: -13 } },
      { name: 'Bass Growl', params: { drive: 40, tone: 150, level: -11 } },
      { name: 'Full Drive', params: { drive: 100, tone: 1000, level: -18 } },
    ],
  },
  StonePhaser: {
    kind: 2, name: 'Stone Phaser', group: 'Modulation', prefix: 'stonePhaser',
    description: 'Four-stage analog phaser like the Small Stone, in stereo, with the Color switch for a deeper sweep',
    credit: 'Stone Phaser by Jean Pierre Cimalando (CC0-1.0).',
    params: [
      { key: 'color', label: 'Color', min: 0, max: 1, def: 0, step: true, unit: '' },
      { key: 'rate', label: 'Rate', min: 0.01, max: 5, def: 0.2, unit: 'Hz', log: true },
      { key: 'feedback', label: 'Feedback', min: 0, max: 99, def: 75, unit: '%' },
      { key: 'lowCut', label: 'Feedback Low Cut', min: 10, max: 5000, def: 500, unit: 'Hz', log: true },
      { key: 'blend', label: 'Phaser Blend', min: 0, max: 100, def: 50, unit: '%' },
      { key: 'stereoPhase', label: 'Stereo Phase', min: -180, max: 180, def: 0, unit: '°' },
    ],
    presets: [
      { name: 'Slow Stone', params: { color: 0, rate: 0.2, feedback: 75, lowCut: 500, blend: 50, stereoPhase: 0 } },
      { name: 'Color On', params: { color: 1, rate: 0.15, feedback: 75, lowCut: 500, blend: 50, stereoPhase: 0 } },
      { name: 'Wide Drift', params: { color: 0, rate: 0.08, feedback: 60, lowCut: 300, blend: 50, stereoPhase: 90 } },
      { name: 'Jet Sweep', params: { color: 1, rate: 0.05, feedback: 95, lowCut: 200, blend: 55, stereoPhase: 0 } },
      { name: 'Fast Wobble', params: { color: 0, rate: 3.5, feedback: 40, lowCut: 500, blend: 50, stereoPhase: 0 } },
      { name: 'Left Against Right', params: { color: 1, rate: 0.4, feedback: 70, lowCut: 800, blend: 50, stereoPhase: 180 } },
      { name: 'Vibrato Only', params: { color: 0, rate: 2, feedback: 0, lowCut: 500, blend: 100, stereoPhase: 0 } },
    ],
  },
  QuadraFuzz: {
    kind: 3, name: 'QuadraFuzz', group: 'Distortion', prefix: 'quadraFuzz',
    description: 'Fuzz in four bands, each with its own gain, so the lows stay firm under a torn top',
    credit: 'After the QuadraFuzz example of the Web Audio Modules group.',
    params: [
      { key: 'low', label: 'Low Gain', min: 0, max: 100, def: 60, unit: '%' },
      { key: 'lowMid', label: 'Low Mid Gain', min: 0, max: 100, def: 80, unit: '%' },
      { key: 'highMid', label: 'High Mid Gain', min: 0, max: 100, def: 50, unit: '%' },
      { key: 'high', label: 'High Gain', min: 0, max: 100, def: 50, unit: '%' },
    ],
    presets: [
      { name: 'Four Bands Burning', params: { low: 60, lowMid: 80, highMid: 50, high: 50 } },
      { name: 'Firm Lows', params: { low: 5, lowMid: 40, highMid: 60, high: 60 } },
      { name: 'Bass Only', params: { low: 90, lowMid: 30, highMid: 0, high: 0 } },
      { name: 'Radio Voice', params: { low: 0, lowMid: 20, highMid: 95, high: 10 } },
      { name: 'Air Tear', params: { low: 0, lowMid: 0, highMid: 20, high: 100 } },
      { name: 'Gentle Heat', params: { low: 8, lowMid: 8, highMid: 8, high: 8 } },
      { name: 'All the Way', params: { low: 100, lowMid: 100, highMid: 100, high: 100 } },
    ],
  },
} as const satisfies Record<string, Pedal>;

export type PedalType = keyof typeof PEDALS;
export const PEDAL_TYPES = Object.keys(PEDALS) as PedalType[];
export const pedalDefaults = (type: PedalType): Record<string, number> => Object.fromEntries(PEDALS[type].params.map((p) => [p.key, p.def]));

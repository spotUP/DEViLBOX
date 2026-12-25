/**
 * fzpcmCurves.ts - the wave and the envelope of the Casio FZ PCM chip, as curves.
 * Waves: harmonic() of wasm/chip-players/mame-wasm/fz/FZSynth.cpp. Envelope: its process(), two straight lines;
 * setParameter() makes neither shorter than 1 ms.
 */
import type { CurveDescriptor } from '@/types/synthPanel';

type Get = (key: string) => number;
type Points = Array<[number, number]>;

const PERIOD = 256;
const HARMONICS = 48;

const scatter = (n: number): number => {
  const x = Math.sin(n * 12.9898) * 43758.5453;
  return x - Math.floor(x);
};

/** Level and phase (in turns) of harmonic h. */
function harmonic(wave: number, h: number): [level: number, turns: number] {
  const odd = h % 2 === 1;
  switch (wave) {
    case 2: return [odd ? (((h - 1) / 2) % 2 ? -1 : 1) / (h * h) : 0, 0];
    case 3: return [1 / h, 0];
    case 4: return [odd ? 1 / h : 0, 0];
    case 5: return [Math.sin((Math.PI * h) / 4) / h, 0.25];
    case 6: return [h <= 2 ? 1 : 0, 0];
    case 7: return odd ? [2 / (Math.PI * h * h), 0.25] : [1 / h, 0];
    case 8: return [h === 1 ? 1 : scatter(h), scatter(h + HARMONICS)];
    case 9: return [h <= 4 ? 1 / h : h === 6 || h === 8 ? 0.15 : 0, 0];
    case 10: return [odd ? 0.7 ** h / h : 0, 0];
    case 11: return [1 / Math.sqrt(h), (h * h) / (2 * HARMONICS)];
    default: return [h === 1 ? 1 : 0, 0]; // Sine, and the sine that is loaded until another sample is
  }
}

/** One cycle of a wave, peak 1. */
export function fzWave(wave: number): Points {
  const y = new Array<number>(PERIOD + 1).fill(0);
  for (let h = 1; h <= HARMONICS; h++) {
    const [level, turns] = harmonic(wave, h);
    if (level) for (let i = 0; i <= PERIOD; i++) y[i] += level * Math.sin(2 * Math.PI * ((h * i) / PERIOD + turns));
  }
  const peak = Math.max(...y.map(Math.abs));
  return y.map((v, i) => [i / PERIOD, v / peak]);
}

const ms = (get: Get, key: string): number => Math.max(1, get(key) * 1000);

/** A key held for as long as the attack and the release together, then released. */
export function fzEnvelopePoints(get: Get): Points {
  const attack = ms(get, 'attack'), release = ms(get, 'release');
  const up = 2 * attack + release;
  return [[0, 0], [attack, 1], [up, 1], [up + release, 0]];
}

export const FZPCM_ENVELOPE_CURVE: CurveDescriptor = {
  label: 'Envelope',
  height: 96,
  xDomain: (get) => [0, fzEnvelopePoints(get)[3][0]],
  yDomain: [0, 1.05],
  xUnit: 'ms',
  series: (get) => [{ points: fzEnvelopePoints(get), fill: true }],
  readout: (get) => `Attack ${ms(get, 'attack').toFixed(1)} ms  Release ${ms(get, 'release').toFixed(1)} ms`,
};

export const FZPCM_WAVE_CURVE: CurveDescriptor = {
  label: 'Wave',
  height: 96,
  xDomain: [0, 1],
  yDomain: [-1.1, 1.1],
  series: (get) => [{ points: fzWave(Math.round(get('wave'))) }],
  readout: (get) => (Math.round(get('wave')) === 0 ? 'Loaded sample: a sine until another is loaded' : 'One cycle'),
};

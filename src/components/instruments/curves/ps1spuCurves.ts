/**
 * ps1spuCurves.ts - what the PlayStation SPU controls do, as curves.
 * Time tables: wasm/chip-players/mame-wasm/ps1spu/upstream/spu_tables.cpp (generate_*_rate_table), the time in ms for
 * the whole range 0 to 1. MAME runs every segment as a straight line; "Exponential" picks another time table.
 * Waves: harmonic() of wasm/chip-players/mame-wasm/ps1spu/PS1SPUSynth.cpp.
 */
import type { CurveDescriptor } from '@/types/synthPanel';

type Get = (key: string) => number;
type Points = Array<[number, number]>;

/** Linear attack and sustain (linear_rate, 108 rates) */
const LINEAR_MS = [
  0.05, 0.06, 0.07, 0.09, 0.1, 0.12, 0.15, 0.18, 0.21, 0.24, 0.29, 0.36, 0.41, 0.48, 0.58, 0.73, 0.83, 0.97, 1.2,
  1.5, 1.7, 1.9, 2.3, 2.9, 3.3, 3.9, 4.6, 5.8, 6.6, 7.7, 9.3, 12, 13, 15, 19, 23, 27, 31, 37, 46, 53, 62, 74, 93,
  110, 120, 150, 190, 210, 250, 300, 370, 420, 500, 590, 740, 850, 990, 1200, 1500, 1700, 2000, 2400, 3000, 3400,
  4000, 4800, 5900, 6800, 7900, 9500, 12000, 14000, 16000, 19000, 24000, 27000, 32000, 38000, 48000, 54000, 63000,
  76000, 95000, 109000, 127000, 152000, 190000, 218000, 254000, 304000, 380000, 436000, 508000, 608000, 760000,
  872000, 1.016e+06, 1.216e+06, 1.52e+06, 1.744e+06, 2.032e+06, 2.432e+06, 3.04e+06, 3.488e+06, 4.064e+06,
  4.864e+06, 6.08e+06,
];
/** Exponential attack and rising sustain (pos_exp_rate, 100 rates) */
const EXPONENTIAL_UP_MS = [
  0.09, 0.11, 0.13, 0.16, 0.18, 0.21, 0.25, 0.32, 0.36, 0.42, 0.51, 0.64, 0.73, 0.85, 1, 1.3, 1.5, 1.7, 2, 2.5, 2.9,
  3.4, 4.1, 5.1, 5.8, 6.8, 8.1, 10, 12, 14, 16, 20, 23, 27, 33, 41, 46, 54, 65, 81, 93, 110, 130, 160, 190, 220,
  260, 330, 370, 430, 520, 650, 740, 870, 1000, 1300, 1500, 1700, 2100, 2600, 3000, 3500, 4200, 5200, 5900, 6900,
  8300, 10000, 12000, 14000, 17000, 21000, 24000, 28000, 33000, 42000, 48000, 55000, 67000, 83000, 95000, 111000,
  133000, 166000, 190000, 222000, 266000, 333000, 380000, 444000, 532000, 666000, 760000, 888000, 1.064e+06,
  1.332e+06, 1.52e+06, 1.776e+06, 2.128e+06, 2.664e+06,
];
/** Exponential falling sustain (neg_exp_rate, 108 rates) */
const EXPONENTIAL_DOWN_MS = [
  0.07, 0.09, 0.11, 0.14, 0.18, 0.21, 0.25, 0.31, 0.39, 0.45, 0.53, 0.64, 0.81, 0.93, 1.1, 1.3, 1.6, 1.9, 2.2, 2.6,
  3.3, 3.8, 4.4, 5.3, 6.7, 7.6, 8.9, 11, 13, 15, 18, 21, 27, 31, 36, 43, 53, 61, 71, 86, 110, 120, 140, 170, 210,
  240, 290, 340, 430, 490, 570, 680, 860, 980, 1100, 1400, 1700, 2000, 2300, 2700, 3400, 3900, 4600, 5500, 6800,
  7800, 9100, 11000, 14000, 16000, 18000, 22000, 27000, 31000, 36000, 44000, 55000, 63000, 73000, 88000, 109000,
  125000, 146000, 175000, 219000, 250000, 292000, 350000, 438000, 500000, 584000, 700000, 876000, 1e+06, 1.168e+06,
  1.4e+06, 1.752e+06, 2e+06, 2.336e+06, 2.8e+06, 3.504e+06, 4e+06, 4.672e+06, 5.6e+06, 7.008e+06, 8e+06, 9.344e+06,
  1.12e+07,
];
/** Decay (decay_rate, 16 rates) */
const DECAY_MS = [
  0.07, 0.18, 0.39, 0.81, 1.6, 3.3, 6.7, 13, 27, 53, 110, 210, 430, 860, 1700, 3400,
];
/** Linear release (linear_release_rate, 27 rates) */
const LINEAR_RELEASE_MS = [
  0.04, 0.09, 0.18, 0.36, 0.73, 1.5, 2.9, 5.8, 12, 23, 46, 93, 190, 370, 1740, 1500, 3000, 5900, 12000, 24000,
  48000, 95000, 190000, 380000, 760000, 1.52e+06, 3.04e+06,
];
/** Exponential release (exp_release_rate, 27 rates) */
const EXPONENTIAL_RELEASE_MS = [
  0.07, 0.18, 0.39, 0.81, 1.6, 3.3, 6.7, 13, 27, 53, 110, 210, 430, 860, 1700, 3400, 6800, 14000, 27000, 55000,
  109000, 219000, 438000, 876000, 1.752e+06, 3.504e+06, 7.008e+06,
];

export interface SpuEnvelope {
  attack: number;
  decay: number;
  /** ms from the sustain level to the end of the sustain slope; Infinity = the level holds */
  sustain: number;
  release: number;
  sustainLevel: number;
}

/** Segment lengths in ms, as update_envelope() in spu.cpp counts them. */
export function spuEnvelope(get: Get): SpuEnvelope {
  const exponentialAttack = get('attackMode') >= 0.5;
  const attackTable = exponentialAttack ? EXPONENTIAL_UP_MS : LINEAR_MS;
  const attack = attackTable[Math.min(attackTable.length - 1, Math.round(get('attackRate')))];
  const sustainLevel = (Math.round(get('sustainLevel')) + 1) / 16;
  const falls = get('sustainDirection') >= 0.5;
  const sustainTable = get('sustainMode') >= 0.5 ? (falls ? EXPONENTIAL_DOWN_MS : EXPONENTIAL_UP_MS) : LINEAR_MS;
  // A rate past the table is an endless hold
  const fullSustain = sustainTable[Math.round(get('sustainRate'))] ?? Infinity;
  const releaseTable = get('releaseMode') >= 0.5 ? EXPONENTIAL_RELEASE_MS : LINEAR_RELEASE_MS;
  return {
    attack,
    decay: DECAY_MS[Math.round(get('decayRate'))] * (1 - sustainLevel),
    sustain: fullSustain * (falls ? sustainLevel : 1 - sustainLevel),
    release: releaseTable[Math.round(get('releaseRate'))],
    sustainLevel,
  };
}

/** A key held until a third of the plot is sustain, then released. */
export function spuEnvelopePoints(get: Get): Points {
  const e = spuEnvelope(get);
  const held = Math.max(50, (e.attack + e.decay + e.release) / 2);
  const end = get('sustainDirection') >= 0.5 ? 0 : 1;
  const part = Math.min(1, held / e.sustain);
  const level = e.sustainLevel + (end - e.sustainLevel) * part;
  const down = e.attack + e.decay;
  const points: Points = [[0, 0], [e.attack, 1], [down, e.sustainLevel]];
  if (part === 1) points.push([down + e.sustain, end]);
  points.push([down + held, level], [down + held + e.release * level, 0]);
  return points;
}

const time = (ms: number): string => (ms === Infinity ? 'holds' : ms >= 1000 ? `${(ms / 1000).toFixed(1)} s` : `${ms.toPrecision(2)} ms`);

export const PS1SPU_ENVELOPE_CURVE: CurveDescriptor = {
  label: 'Envelope',
  height: 96,
  xDomain: (get) => { const p = spuEnvelopePoints(get); return [0, p[p.length - 1][0]]; },
  yDomain: [0, 1.05],
  xUnit: 'ms',
  series: (get) => [{ points: spuEnvelopePoints(get), fill: true }],
  readout: (get) => {
    const e = spuEnvelope(get);
    return `Attack ${time(e.attack)}  Decay ${time(e.decay)}  Sustain ${time(e.sustain)}  Release ${time(e.release * e.sustainLevel)}`;
  },
};

const PERIOD = 224;
const bell = (hz: number, centre: number, width: number, gain: number): number => gain * Math.exp(-(((hz - centre) / width) ** 2));

function harmonic(wave: number, h: number): number {
  const odd = h % 2 === 1;
  const hz = (h * 44100) / PERIOD;
  switch (wave) {
    case 0: return h === 1 ? 1 : 0;
    case 1: return odd ? (((h - 1) / 2) % 2 ? -1 : 1) / (h * h) : 0;
    case 3: return odd ? 1 / h : 0;
    case 4: return Math.sin((2 * Math.PI * h) / 16) / h;
    case 5: return h <= 4 ? 1 / h : h === 6 || h === 8 ? 0.15 : 0;
    case 6: return 0.08 / h + bell(hz, 730, 130, 1) + bell(hz, 1090, 150, 0.5) + bell(hz, 2440, 220, 0.25);
    default: return 1 / h; // Sawtooth, and each of the three players of Ensemble
  }
}

/** One cycle of a stored wave, peak 1. */
export function spuWave(wave: number): Points {
  const y = new Array<number>(PERIOD + 1).fill(0);
  for (let h = 1; h < PERIOD / 2; h++) {
    const a = harmonic(wave, h);
    if (a) for (let i = 0; i <= PERIOD; i++) y[i] += a * Math.sin((2 * Math.PI * h * i) / PERIOD);
  }
  const peak = Math.max(...y.map(Math.abs));
  return y.map((v, i) => [i / PERIOD, v / peak]);
}

/** 10 ms of the noise generator: generate_noise() steps a shift register at a rate set by the noise clock. */
export function spuNoise(clock: number): Points {
  const step = (Math.floor(65536 / (64 - clock)) * 3) >> 1;
  const points: Points = [];
  let seed = 12345;
  let phase = 0;
  for (let i = 0; i < 441; i++) {
    points.push([i / 441, (((seed << 1) << 16) >> 16) / 32768]);
    phase += step;
    if (phase > 0xffff) {
      phase -= 0xffff;
      seed = (seed >> 1) | ((((seed ^ (seed >> 1)) & 1) ^ 1) << 14);
    }
  }
  return points;
}

const isNoise = (get: Get): boolean => get('noise') >= 0.5;

export const PS1SPU_WAVE_CURVE: CurveDescriptor = {
  label: 'Wave',
  height: 96,
  xDomain: [0, 1],
  yDomain: [-1.1, 1.1],
  series: (get) => {
    if (isNoise(get)) return [{ points: spuNoise(get('noiseClock')) }];
    const lines = [{ points: spuWave(get('wave')) }];
    if (get('pitchModulation') < 0.5) return lines;
    // The second line is the voice that moves the pitch, at its own speed and at the height of its depth
    const depth = (get('modulatorLevel') + 1) / 16;
    const speed = 2 ** (get('modulatorPitch') / 12);
    const wave = spuWave(get('modulatorWave'));
    return [...lines, { points: wave.map(([x], i) => [x, wave[Math.round(i * speed) % PERIOD][1] * depth] as [number, number]), color: 'var(--color-text-muted)' }];
  },
  readout: (get) => (isNoise(get) ? 'Noise, 10 ms' : get('pitchModulation') >= 0.5 ? 'One cycle, and the modulator' : 'One cycle'),
};

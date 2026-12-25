/**
 * rolandGpCurveModels.ts - what the Roland GP controls do, as curves.
 * Laws: calc_tv() and the voice filter of wasm/chip-players/mame-wasm/rolandgp/upstream/pcm.cpp, and speed_byte(),
 * cutoff() and write_chorus() of RolandGPSynth.cpp. One chip frame is 1/32000 s.
 */
import type { CurveDescriptor } from '@/types/synthPanel';

type Get = (key: string) => number;
type Points = Array<[number, number]>;
const RATE = 32000;

/** Seconds a straight segment takes over the whole range (0 to 255). */
export function gpFullTime(speed: number): number {
  const row = speed >> 4, low = speed & 15;
  return 522240 / (row ? (16 + low) * 2 ** (row - 1) : low) / RATE;
}
/** Time constant of a curved segment: the chip has powers of two only, the nearest to a quarter of the straight time. */
export const gpTimeConstant = (speed: number): number => 2 ** Math.max(0, Math.min(17, Math.round(Math.log2((gpFullTime(speed) * RATE) / 4)))) / RATE;

interface Segment { from: number; to: number; speed: number; curved: boolean }
const segmentTime = ({ from, to, speed, curved }: Segment): number =>
  from === to ? 0 : curved ? gpTimeConstant(speed) * Math.log(Math.max(1, Math.abs(to - from) * 255)) : Math.abs(to - from) * gpFullTime(speed);
const segmentLevel = (s: Segment, t: number): number =>
  t >= segmentTime(s) ? s.to : s.curved ? s.to + (s.from - s.to) * Math.exp(-t / gpTimeConstant(s.speed)) : s.from + Math.sign(s.to - s.from) * (t / gpFullTime(s.speed));

const reads = (get: Get, from: number, to: number, name: string): Segment =>
  ({ from, to, speed: get(`${name}Speed`), curved: get(`${name}Curve`) >= 0.5 });

/** A key held for a while after its decay, then released: the first volume envelope and the second one. */
export function gpEnvelope(get: Get): { first: Points; second: Points; release: number } {
  const sustain = get('sustainLevel') / 255;
  const parts = [reads(get, 0, 1, 'attack'), reads(get, 1, sustain, 'decay'), reads(get, sustain, 0, 'release')];
  const [attack, decay, fall] = parts.map(segmentTime);
  const hold = Math.max(0.05, (attack + decay + fall) / 3);
  const release = attack + decay + hold;
  const first: Points = [];
  const add = (start: number, part: Segment, length: number) => {
    for (let i = 0; i <= 32; i++) first.push([start + (length * i) / 32, segmentLevel(part, (length * i) / 32)]);
  };
  add(0, parts[0], attack);
  add(attack, parts[1], decay);
  add(release, parts[2], fall);
  const level2 = reads(get, 0, get('level2') / 255, 'level2');
  const end = release + fall;
  return { first, second: Array.from({ length: 97 }, (_, i) => [(end * i) / 96, segmentLevel(level2, (end * i) / 96)]), release };
}

const damping = (get: Get): number => (127 - get('resonance')) / 64;
/** Cutoff register / 128, held where the filter of the chip is stable. */
export function gpCutoff(get: Get, key: 'cutoff' | 'cutoffStart'): number {
  const q = damping(get);
  return Math.min(get(key), Math.floor(128 * (Math.sqrt(q * q + 3.6) - q))) / 128;
}
const cutoffHz = (k: number): number => (k * RATE) / (2 * Math.PI);

/** Response of the two-integrator filter: low = k * k * z^-1 / D, high = (1 - z^-1)^2 / D. */
export function gpFilterDb(hz: number, k: number, q: number, highPass: boolean): number {
  const w = (2 * Math.PI * hz) / RATE;
  const b = 2 - k * k - k * q, c = 1 - k * q;
  const re = 1 - b * Math.cos(w) + c * Math.cos(2 * w), im = b * Math.sin(w) - c * Math.sin(2 * w);
  const top = highPass ? 2 - 2 * Math.cos(w) : k * k;
  return 20 * Math.log10(Math.max(1e-6, top / Math.max(1e-6, Math.hypot(re, im))));
}
const response = (get: Get, key: 'cutoff' | 'cutoffStart'): Points => {
  const k = gpCutoff(get, key);
  return Array.from({ length: 121 }, (_, i) => {
    const hz = 20 * 800 ** (i / 120);
    return [hz, Math.max(-60, Math.min(36, gpFilterDb(hz, k, damping(get), get('filterMode') >= 0.5)))];
  });
};
const cutoffSweep = (get: Get): Segment => reads(get, gpCutoff(get, 'cutoffStart'), gpCutoff(get, 'cutoff'), 'cutoff');
const sweepSpan = (get: Get): number => Math.max(0.05, segmentTime(cutoffSweep(get)) * 1.2);

/** Delay of the two chorus taps in ms over one second: one goes up while the other goes down. */
const chorusTap = (get: Get, turned: boolean): Points => Array.from({ length: 401 }, (_, i) => {
  const cycle = ((i / 400) * get('chorusRate')) % 1;
  const up = cycle < 0.5 ? cycle * 2 : 2 - cycle * 2;
  return [i / 400, ((get('chorusDelay') + get('chorusDepth') * (turned ? 1 - up : up)) * 1000) / RATE];
});

const time = (s: number): string => (s >= 1 ? `${s.toFixed(1)} s` : `${(s * 1000).toPrecision(2)} ms`);
const MUTED = 'var(--color-text-muted)';

export const ROLAND_GP_CURVES: readonly CurveDescriptor[] = [
  {
    label: 'Volume Envelopes', height: 96, xUnit: 's',
    xDomain: (get) => { const { first } = gpEnvelope(get); return [0, first[first.length - 1][0]]; },
    yDomain: [0, 1.05],
    series: (get) => { const e = gpEnvelope(get); return [{ points: e.first, fill: true }, { points: e.second, color: MUTED }]; },
    readout: (get) => `Attack ${time(gpFullTime(get('attackSpeed')))}  Decay ${time(gpFullTime(get('decaySpeed')))}  Release ${time(gpFullTime(get('releaseSpeed')))} for the full range`,
  },
  {
    label: 'Filter', height: 96, xUnit: 'Hz', xScale: 'log',
    xDomain: [20, 16000], yDomain: [-60, 36],
    series: (get) => [{ points: response(get, 'cutoff') }, { points: response(get, 'cutoffStart'), color: MUTED }],
    readout: (get) => `${get('filterMode') >= 0.5 ? 'High pass' : 'Low pass'} ${Math.round(cutoffHz(gpCutoff(get, 'cutoff')))} Hz`,
  },
  {
    label: 'Cutoff Sweep', height: 96, xUnit: 's',
    xDomain: (get) => [0, sweepSpan(get)], yDomain: [0, cutoffHz(2)],
    series: (get) => { const s = cutoffSweep(get), span = sweepSpan(get); return [{ points: Array.from({ length: 97 }, (_, i) => [(span * i) / 96, cutoffHz(segmentLevel(s, (span * i) / 96))]) }]; },
    readout: (get) => `${Math.round(cutoffHz(gpCutoff(get, 'cutoffStart')))} Hz to ${Math.round(cutoffHz(gpCutoff(get, 'cutoff')))} Hz in ${time(segmentTime(cutoffSweep(get)))}`,
  },
  {
    label: 'Chorus Delay', height: 96, xUnit: 's',
    xDomain: [0, 1], yDomain: [0, 50],
    series: (get) => [{ points: chorusTap(get, false) }, { points: chorusTap(get, true), color: MUTED }],
    readout: (get) => `${get('chorusRate').toFixed(2)} Hz`,
  },
];

/**
 * Owner 2026-12-21: "drive does nothing", "key trk seem to do nothing i think you need to test all wobble knobs",
 * "when i click the mode switches it gets very weak". Every control is rendered through real Tone and must change the
 * sound twice: in a synth created with the value, and in a held note when the value is edited.
 *
 * WOBBLE_TABLE=<file> writes the measured table (see thoughts/shared/research/wobble-bass-controls-2026-12-21.md).
 */
import { appendFileSync } from 'node:fs';
import { describe, it, expect, beforeAll } from 'vitest';
import { installRealWebAudio } from '@/test/audio/realWebAudio';
import { fft } from '@/components/instruments/curves/spectrumMath';
import type { WobbleBassConfig } from '@/types/instrument';
import type { SynthPreset } from '@/constants/synthPresets/types';

let Tone: typeof import('tone');
let factory: typeof import('@/engine/factories/CommunitySynthFactory');
let DEFAULTS: WobbleBassConfig;
let PRESETS: SynthPreset[];
let FACTORY_PRESETS: Array<{ name: string; config: unknown }>;

beforeAll(async () => {
  installRealWebAudio();
  Tone = await import('tone');
  factory = await import('@/engine/factories/CommunitySynthFactory');
  DEFAULTS = (await import('@/types/instrument/defaults')).DEFAULT_WOBBLE_BASS;
  PRESETS = (await import('@/constants/synthPresets/wobbleBass')).WOBBLE_BASS_PRESETS;
  FACTORY_PRESETS = (await import('@/constants/factoryPresets/bass')).BASS_PRESETS
    .flatMap((p) => (p.synthType === 'WobbleBass' ? [{ name: p.name ?? '', config: p.wobbleBass }] : []));
  expect(FACTORY_PRESETS).toHaveLength(3);
}, 300000);

interface Wobble {
  connect: (d: unknown) => void;
  triggerAttack: (n: string, t: number, v: number) => void;
  triggerRelease: (n: string, t: number) => void;
  applyConfig: (c: WobbleBassConfig) => void;
}

type Edit = readonly [path: string, value: unknown];
const patch = (base: WobbleBassConfig, edits: readonly Edit[]): WobbleBassConfig => {
  const out = structuredClone(base) as unknown as Record<string, unknown>;
  for (const [path, value] of edits) {
    const keys = path.split('.');
    const last = keys.pop()!;
    keys.reduce((o, k) => o[k] as Record<string, unknown>, out)[last] = value;
  }
  return out as unknown as WobbleBassConfig;
};

const EDIT_AT = 0.6;
/** held: one note, edited while it sounds. next: a second note after the edit (envelope times belong to a note). */
type Gesture = 'held' | 'next';

async function render(start: WobbleBassConfig, edit: WobbleBassConfig | null, gesture: Gesture, note = 'A2', seconds = 1.9) {
  const buf = await Tone.Offline((ctx) => {
    // Tone.Offline makes its context current only for this callback; in the app the synth's context always is.
    const at = (time: number, act: () => void) => ctx.setTimeout(() => {
      const outer = Tone.getContext();
      Tone.setContext(ctx);
      act();
      Tone.setContext(outer);
    }, time);
    const wb = factory.createWobbleBass({ id: 1, synthType: 'WobbleBass', wobbleBass: start } as never) as unknown as Wobble;
    wb.connect(Tone.getDestination());
    wb.triggerAttack(note, 0.05, 1);
    if (edit) at(EDIT_AT, () => wb.applyConfig(edit));
    if (gesture === 'next') {
      at(0.29, () => wb.triggerRelease(note, 0.3));
      at(0.89, () => wb.triggerAttack(note, 0.9, 1));
      at(1.39, () => wb.triggerRelease(note, 1.4));
    }
  }, seconds, 2);
  return { left: buf.getChannelData(0), right: buf.getChannelData(1), rate: buf.sampleRate };
}
type Audio = Awaited<ReturnType<typeof render>>;

const FRAME = 4096;
const BANDS = 28; // third octaves from 30 Hz
const FLOOR = -75;

/** Third octave levels in dB of mid and side, frame by frame, from `from` seconds. */
function features({ left, right, rate }: Audio, from: number): number[] {
  const out: number[] = [];
  for (let at = Math.floor(from * rate); at + FRAME <= left.length; at += FRAME / 2) {
    for (const sign of [1, -1]) {
      const re = new Float64Array(FRAME), im = new Float64Array(FRAME);
      for (let i = 0; i < FRAME; i++) {
        re[i] = (left[at + i] + sign * right[at + i]) * 0.5 * (0.5 - 0.5 * Math.cos((2 * Math.PI * i) / FRAME));
      }
      fft(re, im);
      const energy = new Float64Array(BANDS);
      for (let k = 1; k < FRAME / 2; k++) {
        const band = Math.floor(3 * Math.log2((k * rate) / FRAME / 30));
        if (band >= 0 && band < BANDS) energy[band] += (re[k] ** 2 + im[k] ** 2) * (16 / FRAME ** 2);
      }
      energy.forEach((e) => out.push(Math.max(FLOOR, 10 * Math.log10(e + 1e-12))));
    }
  }
  return out;
}

/** Mean dB difference of two sounds over the bands where either one is audible. */
function distance(a: number[], b: number[]): number {
  let sum = 0, n = 0;
  a.forEach((x, i) => { if (x > FLOOR || b[i] > FLOOR) { sum += Math.abs(x - b[i]); n++; } });
  return n ? sum / n : 0;
}

/** One spectrum for the whole sound: where the LFO and the beating of two oscillators stand depends on when they started. */
function average(f: number[]): number[] {
  const width = BANDS * 2;
  return Array.from({ length: width }, (_, band) => {
    const energies = f.filter((_level, i) => i % width === band).map((level) => 10 ** (level / 10));
    return 10 * Math.log10(energies.reduce((sum, e) => sum + e, 0) / energies.length);
  });
}

/** Loudness in dB, K-weighted as in BS.1770 (approximated: 38 Hz high pass, +4 dB shelf above 1.7 kHz). */
function loudness({ left, right, rate }: Audio, from = 0.9): number {
  let sum = 0, frames = 0;
  for (let at = Math.floor(from * rate); at + FRAME <= left.length; at += FRAME / 2) {
    // Two real channels in one complex FFT: |Z(k)|^2 + |Z(-k)|^2 is twice the energy of both.
    const re = new Float64Array(FRAME), im = new Float64Array(FRAME);
    for (let i = 0; i < FRAME; i++) {
      const w = 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / FRAME);
      re[i] = left[at + i] * w; im[i] = right[at + i] * w;
    }
    fft(re, im);
    for (let k = 1; k < FRAME; k++) {
      const hz = (Math.min(k, FRAME - k) * rate) / FRAME;
      const highPass = (hz * hz / (hz * hz + 38 * 38)) ** 2;
      const shelf = 1 + 1.51 * (hz * hz) / (hz * hz + 1700 * 1700);
      sum += (re[k] ** 2 + im[k] ** 2) * highPass * shelf;
    }
    frames++;
  }
  return 10 * Math.log10(sum / frames / FRAME ** 2 / 0.375 + 1e-12);
}

const report = (line: string) => { if (process.env.WOBBLE_TABLE) appendFileSync(process.env.WOBBLE_TABLE, line + '\n'); };

interface Row { name: string; low: readonly Edit[]; high: readonly Edit[]; base?: readonly Edit[]; gesture?: Gesture; note?: string }
const knob = (path: string, low: unknown, high: unknown, base: readonly Edit[] = [], more: Partial<Row> = {}): Row =>
  ({ name: `${path} ${String(low)} to ${String(high)}`, low: [[path, low]], high: [[path, high]], base, ...more });

const FM_ON: Edit[] = [['fm.enabled', true], ['fm.amount', 50]];
const FORMANT_ON: Edit[] = [['formant.enabled', true]];
/** FM alone over the sub: beside two full saws its sidebands are masked. */
const FM_FRONT: Edit[] = [['fm.enabled', true], ['fm.amount', 50], ['osc1.level', 20], ['osc2.level', 20], ['filter.cutoff', 3000]];
const OPEN: Edit[] = [['filter.cutoff', 3000]];
/** One steady tone: the pitch LFO reaches a semitone, less than the third octaves measured here, and unison blurs it. */
const ONE_SINE: Edit[] = [
  ['filter.cutoff', 3000], ['wobbleLFO.amount', 0], ['unison.voices', 1],
  ['osc1.type', 'sine'], ['osc2.level', 0], ['sub.enabled', false],
];
const NO_LFO: Edit[] = [['wobbleLFO.enabled', false]];
const NEXT = { gesture: 'next' as const };

const ROWS: Row[] = [
  knob('osc1.type', 'sawtooth', 'square', OPEN),
  knob('osc1.type', 'sawtooth', 'sine', OPEN),
  knob('osc1.octave', -1, 1),
  knob('osc1.detune', 0, 100),
  knob('osc1.level', 0, 100, [['osc2.level', 30], ['sub.enabled', false]]),
  knob('osc2.type', 'sawtooth', 'triangle', OPEN),
  knob('osc2.octave', -1, 1),
  knob('osc2.detune', 0, 100),
  knob('osc2.level', 0, 100, [['osc1.level', 30], ['sub.enabled', false]]),
  knob('sub.enabled', false, true),
  knob('sub.enabled', true, false),
  knob('sub.octave', -2, -1),
  knob('sub.level', 0, 100),
  knob('fm.enabled', false, true, [['fm.amount', 50]]),
  knob('fm.enabled', true, false, [['fm.amount', 50]]),
  knob('fm.amount', 0, 100, FM_FRONT),
  knob('fm.ratio', 1, 5, [...FM_ON, ...OPEN]),
  knob('fm.envelope', 0, 100, [...FM_ON, ...OPEN], NEXT),
  knob('unison.voices', 1, 2),
  knob('unison.voices', 1, 8),
  knob('unison.voices', 8, 16),
  knob('unison.voices', 16, 1),
  knob('unison.detune', 0, 100),
  knob('unison.stereoSpread', 0, 100),
  knob('filter.type', 'lowpass', 'bandpass'),
  knob('filter.type', 'lowpass', 'highpass'),
  knob('filter.type', 'lowpass', 'notch'),
  knob('filter.cutoff', 100, 1000),
  knob('filter.cutoff', 1000, 8000),
  knob('filter.resonance', 0, 100),
  knob('filter.rolloff', -12, -24),
  knob('filter.rolloff', -24, -48),
  knob('filter.drive', 0, 100),
  knob('filter.keyTracking', 0, 100, [], { note: 'A3' }),
  knob('filterEnvelope.amount', 0, 100),
  knob('filterEnvelope.amount', 0, -100),
  knob('filterEnvelope.attack', 0, 1000, [['filterEnvelope.amount', 100]], NEXT),
  knob('filterEnvelope.decay', 20, 2000, [['filterEnvelope.amount', 100]], NEXT),
  knob('filterEnvelope.sustain', 0, 100, [['filterEnvelope.amount', 100]], NEXT),
  knob('filterEnvelope.release', 10, 2000, [['filterEnvelope.amount', 100], ['filterEnvelope.sustain', 100], ['envelope.release', 2000]], NEXT),
  knob('wobbleLFO.enabled', false, true),
  knob('wobbleLFO.enabled', true, false),
  knob('wobbleLFO.sync', '1/2', '1/8'),
  knob('wobbleLFO.rate', 1, 10, [['wobbleLFO.sync', 'free']]),
  knob('wobbleLFO.shape', 'sine', 'saw'),
  knob('wobbleLFO.shape', 'sine', 'triangle'),
  knob('wobbleLFO.shape', 'sine', 'square'),
  knob('wobbleLFO.shape', 'square', 'sample_hold', [['wobbleLFO.sync', '1/8']]),
  knob('wobbleLFO.amount', 0, 100),
  knob('wobbleLFO.pitchAmount', 0, 100, ONE_SINE),
  knob('wobbleLFO.fmAmount', 0, 100, FM_FRONT),
  knob('wobbleLFO.phase', 0, 180),
  knob('wobbleLFO.retrigger', false, true, [['wobbleLFO.sync', 'free'], ['wobbleLFO.rate', 1.3]], NEXT),
  knob('envelope.attack', 0, 1000, [], NEXT),
  knob('envelope.decay', 20, 2000, [['envelope.sustain', 20]], NEXT),
  knob('envelope.sustain', 10, 100, [], NEXT),
  knob('envelope.release', 10, 2000, [], NEXT),
  knob('distortion.enabled', false, true),
  knob('distortion.enabled', true, false),
  knob('distortion.type', 'soft', 'hard'),
  knob('distortion.type', 'soft', 'fuzz'),
  knob('distortion.type', 'soft', 'bitcrush'),
  knob('distortion.drive', 0, 100),
  knob('distortion.drive', 0, 100, [['distortion.type', 'hard']]),
  knob('distortion.drive', 0, 100, [['distortion.type', 'fuzz']]),
  knob('distortion.drive', 0, 100, [['distortion.type', 'bitcrush']]),
  knob('distortion.tone', 0, 100, OPEN),
  knob('formant.enabled', false, true),
  knob('formant.enabled', true, false),
  knob('formant.vowel', 'A', 'I', FORMANT_ON),
  knob('formant.vowel', 'O', 'E', FORMANT_ON),
  knob('formant.morph', 0, 100, FORMANT_ON),
  knob('formant.lfoAmount', 0, 100, [...FORMANT_ON, ...NO_LFO, ['wobbleLFO.enabled', true]]),
];

describe('every Wobble Bass control is heard', () => {
  it.each(ROWS)('$name ($gesture)', async ({ name, low, high, base = [], gesture = 'held', note }) => {
    const start = patch(DEFAULTS, base);
    const from = 0.9;
    const a = await render(patch(start, low), null, gesture, note);
    const b = await render(patch(start, high), null, gesture, note);
    const live = await render(patch(start, low), patch(start, high), gesture, note);
    const [fa, fb, fl] = [a, b, live].map((x) => features(x, from));
    const created = distance(fa, fb), edited = distance(fa, fl), apart = distance(average(fb), average(fl));
    report(`| ${name} | ${[created, edited, apart, loudness(a), loudness(b), loudness(live)].map((x) => x.toFixed(1)).join(' | ')} |`);
    expect(created, 'created with the value').toBeGreaterThan(1);
    expect(edited, 'edited live').toBeGreaterThan(1);
    expect(apart, 'the live edit lands on the created sound').toBeLessThan(Math.max(2, created * 0.5));
  }, 60000);
});

describe('levels', () => {
  const level = async (start: WobbleBassConfig, edit: WobbleBassConfig | null = null, gesture: Gesture = 'held') => {
    const x = await render(start, edit, gesture);
    return { audio: x, loud: loudness(x), peak: 20 * Math.log10(x.left.reduce((top, v) => Math.max(top, Math.abs(v)), 0)) };
  };

  it('cutoff opens the sound step by step, also above 1 kHz', async () => {
    const quietest: number[] = [], sounds: number[][] = [];
    for (const cutoff of [20, 50, 100, 200, 400, 800, 1000, 2000, 4000, 8000, 20000]) {
      const x = await render(patch(DEFAULTS, [['filter.cutoff', cutoff]]), null, 'held');
      const f = features(x, 0.9);
      // Level above 1.2 kHz, frame by frame: the LFO moves it.
      const tops: number[] = [];
      for (let i = 0; i < f.length; i += BANDS * 2) {
        tops.push(10 * Math.log10(f.slice(i + 16, i + BANDS).reduce((s, v) => s + 10 ** (v / 10), 0)));
      }
      report(`| cutoff ${cutoff} | loudness ${loudness(x).toFixed(1)} | above 1.2 kHz min ${Math.min(...tops).toFixed(1)} max ${Math.max(...tops).toFixed(1)} |`);
      quietest.push(Math.min(...tops));
      sounds.push(f);
      if (cutoff === 20) expect(Math.max(...tops), 'the lowest cutoff stays dark').toBeLessThan(-55);
    }
    expect(quietest[7] - quietest[6], '1 to 2 kHz').toBeGreaterThan(5);
    expect(distance(sounds[6], sounds[7]), '1 to 2 kHz').toBeGreaterThan(1);
    expect(distance(sounds[7], sounds[8]), '2 to 4 kHz').toBeGreaterThan(1);
    expect(distance(sounds[8], sounds[9]), '4 to 8 kHz').toBeGreaterThan(1);
  }, 60000);

  it('a switch keeps the level', async () => {
    const start = (await level(DEFAULTS)).loud;
    const switches: Edit[][] = [
      ...['bandpass', 'highpass', 'notch'].map((v): Edit[] => [['filter.type', v]]),
      ...['hard', 'fuzz', 'bitcrush'].flatMap((v) => [10, 40, 100].map((d): Edit[] => [['distortion.type', v], ['distortion.drive', d]])),
      [['distortion.enabled', false]], [['formant.enabled', true]], [['sub.enabled', false]],
      [['fm.enabled', true]], [['wobbleLFO.enabled', false]], [['unison.voices', 1]], [['unison.voices', 16]],
    ];
    const off: string[] = [];
    for (const edits of switches) {
      const { loud } = await level(DEFAULTS, patch(DEFAULTS, edits));
      report(`| switch ${edits.map((e) => e.join(' ')).join(', ')} | ${(loud - start).toFixed(1)} |`);
      if (Math.abs(loud - start) > 6) off.push(`${edits.join(' ')} ${(loud - start).toFixed(1)}`);
    }
    expect(off).toEqual([]);
  }, 60000);

  it('a preset sounds like no other and is as loud as the default patch, on a held note, the next note and in a new synth', async () => {
    const start = (await level(DEFAULTS)).loud;
    const startNext = (await level(DEFAULTS, DEFAULTS, 'next')).loud;
    report(`| default | ${start.toFixed(1)} | next note ${startNext.toFixed(1)} |`);
    const off: string[] = [];
    const sounds: Array<{ name: string; sound: number[] }> = [];
    for (const p of [...PRESETS, ...FACTORY_PRESETS]) {
      const wb = p.config as unknown as WobbleBassConfig;
      const created = await level(wb);
      const sound = features(created.audio, 0.05);
      for (const other of sounds) {
        const apart = distance(sound, other.sound);
        if (apart < 6) report(`| ${p.name} and ${other.name} | ${apart.toFixed(1)} apart |`);
        if (apart < 3) off.push(`${p.name} sounds like ${other.name}: ${apart.toFixed(1)}`);
      }
      sounds.push({ name: p.name, sound });
      const live = await level(DEFAULTS, wb);
      const next = await level(DEFAULTS, wb, 'next');
      const fresh = await level(wb, wb, 'next');
      const row = `| ${p.name} [${wb.mode}] | created ${created.loud.toFixed(1)} | live ${live.loud.toFixed(1)} | next note ${next.loud.toFixed(1)} | next note, new synth ${fresh.loud.toFixed(1)} | peak ${created.peak.toFixed(1)} |`;
      report(row);
      if (Math.abs(created.loud - start) > 4 || Math.abs(live.loud - created.loud) > 3 || Math.abs(next.loud - fresh.loud) > 3
        || Math.abs(next.loud - startNext) > 5 || created.peak > 0) off.push(row);
    }
    expect(off).toEqual([]);
  }, 300000);
});

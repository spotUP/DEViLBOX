/**
 * Offline measurement of the modular presets: loudness, peak, pitch, and the effect of every cable and module
 * (a render without it, compared with the full render). Not part of the test suite: it renders over a thousand
 * patches. Nothing is played.
 *
 *   MODULAR_RESULTS=<file.json> nice -n 19 npx vitest run --config tools/modular-presets/vitest.config.ts
 *   MODULAR_ONLY=kick,snare   only these presets
 *
 * The result file keeps finished presets: a preset is measured again only after its patch changed.
 */
import { createHash } from 'node:crypto';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { beforeAll, expect, it, vi } from 'vitest';
import { MODULAR_PRESET_LIST, type ModularPreset } from '@/constants/modularPresets';
import { useTransportStore } from '@/stores/useTransportStore';
import { audioLoadsSettled, installRealWebAudio, realDelay, resolveWorkletsFromPublic } from '@/test/audio/realWebAudio';
import type { ModularPatchConfig } from '@/types/modular';
import { noteToMidi, setDevilboxAudioContext } from '@/utils/audio-context';

const RATE = 48000;
const TICK = 0.025;
const RESULTS = process.env.MODULAR_RESULTS ?? '';
const ONLY = process.env.MODULAR_ONLY?.split(',');

/** Low notes for the low sounds, seconds held, seconds after the release. */
const PLAY: Record<string, [string[], number, number]> = {
  Bass: [['C2'], 1, 0.5], Acid: [['C2'], 1, 0.5], Drones: [['C2'], 6, 2], Pads: [['C4', 'E4', 'G4', 'B4'], 3, 1.5],
  Drums: [['C4'], 0.5, 0.5], 'Arpeggios and Sequences': [['C4', 'E4', 'G4'], 3, 1], 'Dub and Effects': [['C4'], 3, 1],
};
const playOf = (p: ModularPreset): [string[], number, number] =>
  p.key === 'berlinSequence' ? [['C3', 'E3', 'G3'], 3, 1] : PLAY[p.category] ?? [['C4', 'E4', 'G4', 'B4'], 1.5, 1];
const HZ: Record<string, number> = { C2: 65.406, C3: 130.813, C4: 261.626 };

type Stereo = [Float32Array, Float32Array];

async function render(config: ModularPatchConfig, notes: string[], held: number, tail: number): Promise<Stereo> {
  let seed = 1; // the same noise in every render
  Math.random = () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  const seconds = held + tail;
  const ctx = new OfflineAudioContext(2, RATE * seconds, RATE);
  setDevilboxAudioContext(ctx as unknown as AudioContext);
  const { ModularSynth } = await import('@/engine/modular/ModularSynth');
  const synth = new ModularSynth(config);
  synth.output.connect(ctx.destination);
  await audioLoadsSettled(50);
  const press = () => notes.forEach((n) => synth.triggerAttack(noteToMidi(n), ctx.currentTime));
  const release = () => notes.forEach((n) => synth.triggerRelease(noteToMidi(n), ctx.currentTime));
  const clocked = config.modules.some((m) => m.descriptorId === 'Arpeggiator');
  if (clocked) vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval', 'performance'] });
  // A free-running LFO and a key press at 0 start together: a sync cable only shows with a later key.
  const synced = config.connections.some((c) => c.target.portId === 'sync');
  if (synced) void ctx.suspend(0.15).then(() => { press(); return ctx.resume(); });
  else press();
  if (clocked) {
    for (let tick = 1; tick * TICK < seconds; tick++) {
      void ctx.suspend(tick * TICK).then(async () => {
        await realDelay(1);
        vi.advanceTimersByTime(TICK * 1000);
        if (tick === Math.round(held / TICK)) release();
        return ctx.resume();
      });
    }
  } else void ctx.suspend(held).then(() => { release(); return ctx.resume(); });
  await realDelay(5);
  const buffer = await ctx.startRendering();
  vi.useRealTimers();
  synth.dispose();
  return [buffer.getChannelData(0), buffer.getChannelData(1)];
}

const peak = (s: Stereo) => Math.max(...s.map((c) => c.reduce((m, v) => Math.max(m, Math.abs(v)), 0)));

/** ITU-R BS.1770 weighting at 48 kHz. */
function weighted(x: Float32Array): Float64Array {
  const y = Float64Array.from(x);
  for (const [b0, b1, b2, a1, a2] of [
    [1.53512485958697, -2.69169618940638, 1.19839281085285, -1.69065929318241, 0.73248077421585],
    [1, -2, 1, -1.99004745483398, 0.99007225036621],
  ]) {
    let [x1, x2, y1, y2] = [0, 0, 0, 0];
    for (let i = 0; i < y.length; i++) {
      const v = b0 * y[i] + b1 * x1 + b2 * x2 - a1 * y1 - a2 * y2;
      [x2, x1, y2, y1] = [x1, y[i], y1, v];
      y[i] = v;
    }
  }
  return y;
}

/** The loudest 400 ms, in LUFS, and where it starts. */
function loudest(s: Stereo): { lufs: number; at: number } {
  const channels = s.map(weighted);
  let [best, at] = [0, 0];
  for (let start = 0; start + 0.4 * RATE <= s[0].length; start += 0.05 * RATE) {
    let sum = 0;
    for (const c of channels) for (let i = start; i < start + 0.4 * RATE; i++) sum += c[i] * c[i];
    if (sum > best) [best, at] = [sum, start / RATE];
  }
  return { lufs: -0.691 + 10 * Math.log10(best / (0.4 * RATE) + 1e-12), at };
}

/** Cents between the played note (or an octave of it) and the strongest period close to it, with its correlation. */
function pitch(s: Stereo, hz: number, at: number): { cents: number; octave: number; match: number } {
  const x = s[0].map((v, i) => v + s[1][i]);
  const [from, size] = [Math.round(at * RATE), Math.round(0.15 * RATE)];
  const correlation = (lag: number) => {
    let [ab, aa, bb] = [0, 0, 0];
    const whole = Math.floor(lag);
    for (let i = from; i < from + size; i++) {
      const b = x[i + whole] + (lag - whole) * (x[i + whole + 1] - x[i + whole]);
      ab += x[i] * b; aa += x[i] * x[i]; bb += b * b;
    }
    return ab / Math.sqrt(aa * bb + 1e-20);
  };
  let best = { cents: 0, octave: 0, match: -1 };
  for (const octave of [2, 1, 0, -1, -2]) {
    for (let cents = -120; cents <= 120; cents += 2) {
      const match = correlation(RATE / (hz * 2 ** (octave + cents / 1200)));
      if (match > best.match + 0.02 || (match > best.match && octave === best.octave)) best = { cents, octave, match };
    }
  }
  return best;
}

const BANDS = [60, 120, 250, 500, 1000, 2000, 4000, 8000, 14000];
/** Band levels in dB for each 50 ms. */
function bands(s: Stereo): number[][] {
  return s.flatMap((c) => BANDS.map((hz) => {
    const w = (2 * Math.PI * hz) / RATE;
    const alpha = Math.sin(w) / (2 * 1.4);
    let [x1, x2, y1, y2] = [0, 0, 0, 0];
    const frames: number[] = [];
    let sum = 0;
    for (let i = 0; i < c.length; i++) {
      const y = (alpha * (c[i] - x2) + 2 * Math.cos(w) * y1 - (1 - alpha) * y2) / (1 + alpha);
      [x2, x1, y2, y1] = [x1, c[i], y1, y];
      sum += y * y;
      if ((i + 1) % (0.05 * RATE) === 0) { frames.push(10 * Math.log10(sum / (0.05 * RATE) + 1e-12)); sum = 0; }
    }
    return frames;
  }));
}

/**
 * How far two renders are apart: waveform difference (1 = as large as the sound) over the whole note (`wave`) and in
 * the 50 ms where it is largest (`part`: a pick or a hammer is short), and band levels (95th percentile, dB).
 */
interface Difference { wave: number; part: number; db: number }
function difference(a: Stereo, b: Stereo): Difference {
  let [diff, total] = [0, 0];
  const size = 0.05 * RATE;
  const parts = Array.from({ length: Math.ceil(a[0].length / size) }, () => [0, 0]);
  a.forEach((c, ch) => c.forEach((v, i) => {
    const d = (v - b[ch][i]) ** 2;
    const part = parts[Math.floor(i / size)];
    diff += d; total += v * v; part[0] += d; part[1] += v * v;
  }));
  const loud = Math.max(...parts.map((p) => p[1])) / 300;
  const part = Math.sqrt(Math.max(...parts.map(([d, t]) => (Math.max(t, d) > loud ? d / Math.max(t, loud) : 0))));
  const [ba, bb] = [bands(a), bands(b)];
  const floor = Math.max(...ba.flat()) - 40;
  const deltas = ba.flatMap((frames, k) => frames.map((v, t) => [v, bb[k][t]] as const))
    .filter(([x, y]) => Math.max(x, y) > floor)
    .map(([x, y]) => Math.abs(Math.max(x, floor) - Math.max(y, floor))).sort((x, y) => x - y);
  return { wave: Math.sqrt(diff / total), part, db: deltas[Math.floor(deltas.length * 0.95)] ?? 0 };
}

const without = (p: ModularPatchConfig, drop: (c: ModularPatchConfig['connections'][number]) => boolean): ModularPatchConfig =>
  ({ ...p, connections: p.connections.filter((c) => !drop(c)) });

type Row = Record<string, unknown> & { hash: string };
const rows: Record<string, Row> = existsSync(RESULTS) ? JSON.parse(readFileSync(RESULTS, 'utf8')) as Record<string, Row> : {};

beforeAll(() => {
  installRealWebAudio();
  resolveWorkletsFromPublic();
  useTransportStore.setState({ bpm: 120 });
});

for (const p of MODULAR_PRESET_LIST) {
  const [notes, held, tail] = playOf(p);
  const hash = createHash('sha1').update(JSON.stringify([p.patch, notes, held, tail])).digest('hex');
  it.skipIf((ONLY && !ONLY.includes(p.key)) || rows[p.key]?.hash === hash)(p.key, async () => {
    const one = notes.slice(0, 1);
    const full = await render(p.patch, one, held, tail);
    const again = await render(p.patch, one, held, tail);
    const { lufs, at } = loudest(full);
    const chordal = notes.length > 1;
    const chord = chordal ? await render(p.patch, notes, held, tail) : full;
    const cables: Record<string, Difference> = {};
    for (const c of p.patch.connections) {
      cables[c.id] = difference(full, await render(without(p.patch, (o) => o === c), one, held, tail));
    }
    const modules: typeof cables = {};
    for (const m of p.patch.modules) {
      const own = p.patch.connections.filter((c) => (m.descriptorId === 'Output' ? c.target : c.source).moduleId === m.id);
      modules[m.id] = own.length === 1 ? cables[own[0].id]
        : own.length ? difference(full, await render(without(p.patch, (c) => own.includes(c)), one, held, tail)) : { wave: 0, part: 0, db: 0 };
    }
    rows[p.key] = {
      hash, category: p.category, lufs, loudAt: at, peak: peak(full), chordPeak: peak(chord), chordLufs: loudest(chord).lufs,
      // A moving filter shifts the phase, so the steadiest moment counts.
      pitch: [0.08, 0.3, 0.5, 0.7].map((t) => pitch(full, HZ[one[0]], Math.min(at + t, held + tail - 0.3)))
        .reduce((a, b) => (b.match > a.match ? b : a)), repeat: difference(full, again).wave,
      tailDb: 20 * Math.log10(peak(full.map((c) => c.subarray(-0.1 * RATE)) as Stereo) / peak(full) + 1e-9), cables, modules,
    };
    if (RESULTS) writeFileSync(RESULTS, JSON.stringify(rows, null, 1));
    expect(lufs).toBeGreaterThan(-60);
  }, 600000);
}

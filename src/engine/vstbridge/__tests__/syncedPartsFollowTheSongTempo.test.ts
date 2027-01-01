// @vitest-environment node
/**
 * Tempo-synced parts of Helm, OB-Xf, Surge and Odin2 run on the tempo of the song (owner, 1 January 2027). Before,
 * Helm ran on the tempo stored in its patch, OB-Xf on a fixed 120, Surge on the tempo its patch was saved with and
 * Odin2 on the tempo stored in its patch. The bridge now sends every engine the song's tempo ('setBPM', see
 * VSTBridgeSynth and songClock.followSongTempo).
 *
 * Each shipped engine is rendered at two tempos, with a part that is synced to the tempo and heard in the level:
 * the rhythm of that part, measured in the rendered sound, is slower in the inverse ratio of the tempos. The tempo is sent
 * before the patch and its stored values, as the bridge does, and the second one while the note is held.
 * ENGINE_BUILD_ROOT points the test at another copy of public/ (the proof on the builds before).
 */
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import JSZip from 'jszip';
import { describe, expect, it } from 'vitest';
import { HELM_PARAM_ID } from '@lib/helmPresetLoader';
import { OBXF_PARAM_ID } from '../obxfParams';

interface Synth {
  initialize(sampleRate: number): void;
  noteOn(note: number, velocity: number): void;
  setParameter(id: number, value: number): void;
  getParameterCount(): number;
  getParameterName(id: number): string;
  handleCommand(type: string, data: Uint8Array): boolean;
  process(l: number, r: number, frames: number): void;
}
interface Engine { synth: Synth; level(seconds: number): number[] }

const ROOT = process.env.ENGINE_BUILD_ROOT ?? resolve(__dirname, '../../../../public');
const RATE = 48000;
const FRAMES = 128;

async function engine(dir: string, file: string, factory: string, cls: string): Promise<Engine> {
  const root = resolve(ROOT, dir);
  let memory: WebAssembly.Memory | null = null;
  const orig = WebAssembly.instantiate;
  WebAssembly.instantiate = (async (...args: unknown[]) => {
    const result = await (orig as (...a: unknown[]) => Promise<unknown>).apply(WebAssembly, args);
    const instance = (result as { instance?: WebAssembly.Instance }).instance ?? (result as WebAssembly.Instance);
    for (const v of Object.values(instance.exports)) if (v instanceof WebAssembly.Memory) memory = v;
    return result;
  }) as typeof WebAssembly.instantiate;
  let mod: Record<string, unknown> & { _malloc(n: number): number };
  try {
    const imported = await import(/* @vite-ignore */ pathToFileURL(resolve(root, `${file}.js`)).href);
    mod = await (imported.default ?? imported[factory])({ wasmBinary: readFileSync(resolve(root, `${file}.wasm`)) });
  } finally {
    WebAssembly.instantiate = orig;
  }
  const synth = new (mod[cls] as new () => Synth)();
  synth.initialize(RATE);
  const l = mod._malloc(FRAMES * 4), r = mod._malloc(FRAMES * 4);
  /** The level of each block of 128 frames. */
  const level = (seconds: number) => Array.from({ length: Math.round(seconds * RATE / FRAMES) }, () => {
    synth.process(l, r, FRAMES);
    const out = new Float32Array(memory!.buffer, l, FRAMES);
    let sum = 0;
    for (let i = 0; i < FRAMES; i++) sum += out[i] * out[i];
    return Math.sqrt(sum / FRAMES);
  });
  return { synth, level };
}

const tempo = (synth: Synth, bpm: number) => synth.handleCommand('setBPM', new Uint8Array(new Float32Array([bpm]).buffer));

/** The level without the wave of the note: a block of 128 frames holds a third of one, the mean over 9 blocks (24 ms) none. */
const smoothed = (levels: number[]) => levels.slice(8).map((_, i) => levels.slice(i, i + 9).reduce((a, b) => a + b, 0) / 9);

/** How alike the level is to itself `lag` blocks later, for every lag up to `seconds`: 1 at lag 0. */
function likeness(levels: number[], seconds: number): number[] {
  const smooth = smoothed(levels);
  const mean = smooth.reduce((a, b) => a + b, 0) / smooth.length;
  const x = smooth.map((v) => v - mean);
  const at = (lag: number) => {
    let sum = 0;
    for (let i = 0; i + lag < x.length; i++) sum += x[i] * x[i + lag];
    return sum / (x.length - lag);
  };
  const whole = at(0);
  return Array.from({ length: Math.round(seconds * RATE / FRAMES) }, (_, lag) => at(lag) / whole);
}

/**
 * How many times slower `slow` runs than `fast`: the stretch of time at which the rhythm of `slow` lies on that of
 * `fast`. It compares how each level repeats, so where in its round a part stands does not matter, nor which of
 * the rounds inside a sequence is the strongest.
 */
function timesSlower(fast: number[], slow: number[]): number {
  const SECONDS = 1.5, MOST = 2.5;
  const f = likeness(fast, SECONDS), s = likeness(slow, SECONDS * MOST + 0.1);
  expect(Math.min(...f), 'the level does not swell and fall').toBeLessThan(0.5);
  let best = 0, bestMatch = -Infinity;
  for (let stretch = 0.5; stretch <= MOST; stretch += 0.005) {
    let match = 0;
    for (let lag = 0; lag < f.length; lag++) {
      const at = lag * stretch, i = Math.floor(at);
      match -= (f[lag] - (s[i] + (s[i + 1] - s[i]) * (at - i))) ** 2;
    }
    if (match > bestMatch) { bestMatch = match; best = stretch; }
  }
  return best;
}

/** Seconds from one swell of the level to the next: the shortest lag, between `from` and `to` seconds, at which the level repeats at least half as well as at its best. */
function period(levels: number[], from: number, to: number): number {
  const block = FRAMES / RATE;
  const like = likeness(levels, to + 2 * block);
  const first = Math.round(from / block);
  const best = Math.max(...like.slice(first, -1));
  const found = like.findIndex((v, i) => i >= first && i < like.length - 1 && v >= best * 0.5 && v >= like[i - 1] && v >= like[i + 1]);
  // Between the blocks: the top of the parabola through the best lag and its neighbours
  const a = like[found - 1], b = like[found], c = like[found + 1];
  return (found + (a - c) / (2 * (a - 2 * b + c))) * block;
}

interface Case {
  name: string;
  load: () => Promise<Engine>;
  /** The patch with its synced part switched on; it comes after the first tempo, as in the bridge. */
  patch: (synth: Synth) => void | Promise<void>;
  /** Seconds one round of the synced part takes at 120 beats a minute. */
  at120: number;
}

const byName = (synth: Synth) => {
  const ids = new Map(Array.from({ length: synth.getParameterCount() }, (_, id) => [synth.getParameterName(id), id]));
  return (name: string, value: number) => {
    if (!ids.has(name)) throw new Error(`no parameter ${name}`);
    synth.setParameter(ids.get(name)!, value);
  };
};

const CASES: Case[] = [
  {
    // The arpeggiator on eighth notes (arp_tempo 8: two steps a beat), half of each step sounding
    name: 'Helm',
    load: () => engine('helm', 'Helm', 'createHelmModule', 'HelmSynth'),
    patch: (synth) => {
      const set = (name: string, value: number) => synth.setParameter(HELM_PARAM_ID[name], value);
      set('beats_per_minute', 2); // the tempo stored in every patch: 120, in beats a second
      set('arp_on', 1); set('arp_sync', 1); set('arp_tempo', 8); set('arp_gate', 0.3);
      set('amp_attack', 0); set('amp_decay', 0.2); set('amp_sustain', 0); set('amp_release', 0.05);
    },
    at120: 0.25,
  },
  {
    // LFO 1, synced, on the volume
    name: 'OB-Xf',
    load: () => engine('obxf', 'OBXf', 'createOBXfModule', 'OBXfSynth'),
    patch: (synth) => {
      const set = (name: string, value: number) => synth.setParameter(OBXF_PARAM_ID[name], value);
      set('LFO1TempoSync', 1); set('LFO1Rate', 0.5); set('LFO1Wave1', 1); set('LFO1ModAmount2', 1); set('LFO1ToVolume', 1);
      set('AmpEnvSustain', 1);
    },
    at120: 0.5,
  },
  {
    // A factory patch whose step sequencer is synced to the tempo
    name: 'Surge',
    load: () => engine('surge', 'Surge', 'createSurgeModule', 'SurgeSynth'),
    patch: async (synth) => {
      const zip = await JSZip.loadAsync(readFileSync(resolve(__dirname, '../../../../public/surge/patches/Sequences.zip')));
      const name = process.env.SURGE_PATCH ?? 'Bit Seq';
      const file = Object.values(zip.files).find((entry) => entry.name.endsWith(`/${name}.fxp`));
      expect(synth.handleCommand('loadPatch', await file!.async('uint8array'))).toBe(true);
    },
    at120: 0,
  },
  {
    // The arpeggiator
    name: 'Odin2',
    load: () => engine('odin2', 'Odin2', 'createOdin2Module', 'Odin2Synth'),
    patch: (synth) => { byName(synth)('arp_on', 1); },
    at120: 0,
  },
];

describe('the tempo-synced parts of a bridge synth follow the tempo of the song', () => {
  it.each(CASES)('$name', async ({ load, patch, at120 }) => {
    const render = async (first: number, then?: number) => {
      const { synth, level } = await load();
      tempo(synth, first);
      await patch(synth);
      synth.noteOn(48, 100);
      level(0.5);
      if (then) { tempo(synth, then); level(0.5); }
      return level(8);
    };
    const slow = await render(90), fast = await render(150), changed = await render(90, 150);
    const shown = { 'slower at 90 than at 150': timesSlower(fast, slow), 'slower after a change from 90 to 150': timesSlower(fast, changed) };
    if (process.env.SHOW_PERIODS) console.log(shown, at120 ? period(slow, 0.1, 2.5) : '');
    expect(shown['slower at 90 than at 150']).toBeCloseTo(150 / 90, 1);
    expect(shown['slower after a change from 90 to 150'], 'the tempo changed while the note is held').toBeCloseTo(1, 1);
    if (at120) expect(period(slow, 0.1, 2.5), 'seconds a round at 90 beats a minute').toBeCloseTo(at120 * 120 / 90, 2);
  }, 120000);
});

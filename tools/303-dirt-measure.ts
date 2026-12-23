/**
 * Measures the dirt of the six dirty 303 drum profiles (tools/303-drum-characters.ts) offline, no sound made.
 * Usage: npx tsx --tsconfig <tsconfig> tools/303-dirt-measure.ts <characters module> <out.json> [song name part | -] [earlier out.json]
 * The tsconfig is tsconfig.app.json plus a path `tone` -> node_modules/tone/build/esm/index.js (tsx otherwise loads Tone's UMD build, which has no named exports).
 * With an earlier result, each lane trim and the bus fader are first set so that lane and kit RMS equal that result's, and printed as `trim` and `busTrim`.
 * The characters module is this tree's tools/303-drum-characters.ts or a saved copy of another version of it.
 *
 * Method: real TR-909 / TR-808 voices, each lane's peak set to the level DRUM_INPUT aims at (kick, snare -12 dBFS; hats,
 * percussion -18), through the real registry effects. The reference is the same path without its shapers (Distortion,
 * Chebyshev, TapeSaturation, BitCrusher, TapeDegradation). Dirt is what a smooth filter of the reference, fitted per
 * frame and frequency, does not explain: added harmonics and noise against the linear part, in dB (see `dirt`). A low-level render is no reference: Tone.Distortion's curve
 * is zero under 0.001 and so not linear there.
 * shortcut: a fixed 2-bar pattern, not the songs' beats, mono, lane level as linear drumLevels / 100, send after the
 * lane level; Tone.BitCrusher (a worklet, does not load in Node) is computed from its own formula. Upgrade when song
 * levels in the app must be exact.
 */
import { readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { renderChain, SR, type Fx } from '../src/test/audio/masterChainRig';

type Lane = 'kick' | 'snare' | 'hats' | 'perc';
type Kit = 'TR909' | 'TR808';
const LANES: Lane[] = ['kick', 'snare', 'hats', 'perc'];
const SONGS: { name: string; character: string; kit: Kit; kits: Partial<Record<Lane, Kit>>; bpm: number; levels: number[] }[] = [
  { name: 'Twin Solder', character: 'rawChicago808', kit: 'TR909', kits: { kick: 'TR808' }, bpm: 134, levels: [100, 80, 60, 60] },
  { name: 'Acid Traxx', character: 'chicago909Acid', kit: 'TR808', kits: { kick: 'TR909', snare: 'TR909' }, bpm: 120, levels: [100, 80, 60, 60] },
  { name: 'Slag Hammer', character: 'dirtyWarehouse', kit: 'TR909', kits: {}, bpm: 146, levels: [100, 85, 50, 65] },
  { name: 'Kiln Fever', character: 'hardAcidTechno', kit: 'TR909', kits: {}, bpm: 142, levels: [100, 80, 55, 55] },
  { name: 'Tidal Lathe', character: 'lofiHouse', kit: 'TR909', kits: {}, bpm: 130, levels: [100, 70, 55, 60] },
  { name: 'Mercury Stairs', character: 'raw909Jam', kit: 'TR909', kits: {}, bpm: 138, levels: [100, 80, 55, 55] },
];
const DIRTS = [0.2, 0.6, 1];

const db = (x: number): number => Math.round(200 * Math.log10(x + 1e-12)) / 10;
const rms = (x: Float32Array): number => Math.sqrt(x.reduce((s, v) => s + v * v, 0) / x.length);
const peak = (x: Float32Array): number => x.reduce((p, v) => Math.max(p, Math.abs(v)), 0);
const scaled = (x: Float32Array, g: number): Float32Array => x.map((v) => v * g);
const sum = (xs: Float32Array[]): Float32Array => xs[0].map((_, i) => xs.reduce((s, x) => s + x[i], 0));

/** One lane of one drum machine, two bars, peak at `target` dBFS. */
export async function stem(kit: Kit, lane: Lane, bpm: number, target: number): Promise<Float32Array> {
  const step = 60 / bpm / 4, n = Math.round(32 * step * SR);
  const ctx = new OfflineAudioContext(1, n, SR);
  let synth: { trigger: (type: never, time: number) => void };
  if (kit === 'TR909') {
    const { TR909Synth } = await import('../src/engine/tr909/TR909Synth');
    const s = new TR909Synth(ctx as never, ctx.destination as never);
    await s.ensureLoaded();
    synth = s as never;
  } else {
    const { IO808Synth } = await import('../src/engine/io808/IO808Synth');
    synth = new IO808Synth(ctx as never, ctx.destination as never) as never;
  }
  for (let row = 0; row < 32; row++) {
    const hit = lane === 'kick' ? row % 4 === 0 && 'kick' : lane === 'snare' ? row % 8 === 4 && 'snare'
      : lane === 'hats' ? row % 2 === 0 && (row % 8 === 6 ? 'openHat' : 'closedHat') : (row % 8 === 3 || row % 8 === 6) && 'rimshot';
    if (hit) synth.trigger(hit as never, 0.01 + row * step);
  }
  const out = (await ctx.startRendering()).getChannelData(0).slice();
  if (peak(out) < 1e-4) throw new Error(`${kit} ${lane} rendered silence`);
  return scaled(out, 10 ** (target / 20) / peak(out));
}

/** A chain on a mono signal; `linear` leaves the bit crushers out. Tone.BitCrusher's own formula stands in for its worklet. */
export async function through(chain: Fx[], x: Float32Array, linear: boolean): Promise<Float32Array> {
  let part: Fx[] = [];
  const flush = async (): Promise<void> => { if (part.length) { x = (await renderChain(part, x))[0]; part = []; } };
  for (const fx of chain) {
    if (fx.type !== 'BitCrusher') { part.push(fx); continue; }
    await flush();
    if (linear) continue;
    const q = 0.5 ** (Number(fx.parameters.bits) - 1), wet = fx.wet / 100;
    x = x.map((v) => (1 - wet) * v + wet * q * Math.floor(v / q + 0.5));
  }
  await flush();
  return x;
}

/** A lane's chain after its input level step, which `stem` already holds; a module from before 2026-12-23 has no channelChain (the chain sat on the instrument). */
const laneChain = (M: { drumChain: (...a: unknown[]) => Fx[]; channelChain?: (...a: unknown[]) => Fx[] }, ...a: unknown[]): Fx[] => (M.channelChain ? M.channelChain(...a).slice(1) : M.drumChain(...a));

const SHAPERS = ['Distortion', 'Chebyshev', 'TapeSaturation', 'BitCrusher', 'TapeDegradation'];
/** `x` through the chain without its shapers, moved to where it fits `y` best (an oversampled shaper is late by some samples). */
async function linear(chain: Fx[], x: Float32Array, y: Float32Array): Promise<Float32Array> {
  const ref = await through(chain.filter((fx) => !SHAPERS.includes(fx.type)), x, true);
  let best = 0, bestLag = 0;
  for (let lag = 0; lag <= 128; lag++) {
    let v = 0;
    for (let n = lag; n < y.length; n += 3) v += y[n] * ref[n - lag];
    if (Math.abs(v) > best) { best = Math.abs(v); bestLag = lag; }
  }
  return ref.map((_, n) => ref[n - bestLag] ?? 0);
}

/** In-place radix-2 FFT. */
function fft(re: Float64Array, im: Float64Array): void {
  const n = re.length;
  for (let i = 1, j = 0; i < n; i++) {
    let bit = n >> 1;
    for (; j & bit; bit >>= 1) j ^= bit;
    j ^= bit;
    if (i < j) { [re[i], re[j]] = [re[j], re[i]]; [im[i], im[j]] = [im[j], im[i]]; }
  }
  for (let len = 2; len <= n; len <<= 1) {
    const ang = -2 * Math.PI / len;
    for (let i = 0; i < n; i += len) {
      for (let k = 0; k < len / 2; k++) {
        const c = Math.cos(ang * k), s = Math.sin(ang * k), a = i + k, b = a + len / 2;
        const xr = re[b] * c - im[b] * s, xi = re[b] * s + im[b] * c;
        re[b] = re[a] - xr; im[b] = im[a] - xi; re[a] += xr; im[a] += xi;
      }
    }
  }
}

/**
 * Part of `y` that no smooth filter of the one or two `refs` explains, against the part one does, in dB. Per 170 ms
 * frame and per bin the filter is fitted over 9 neighbouring bins (53 Hz): level, compression, tone and the comb of a
 * dry/wet mix around a late shaper are fitted away; harmonics and noise, which the reference does not have there, stay.
 */
function dirt(y: Float32Array, refs: Float32Array[]): { dirt: number; dirtHigh: number } {
  const N = 8192, W = 4, win = Float64Array.from({ length: N }, (_, n) => 0.5 - 0.5 * Math.cos(2 * Math.PI * n / N));
  const spectrum = (x: Float32Array, at: number): [Float64Array, Float64Array] => {
    const re = Float64Array.from({ length: N }, (_, n) => (x[at + n] ?? 0) * win[n]), im = new Float64Array(N);
    fft(re, im);
    return [re, im];
  };
  let fit = 0, rest = 0, high = 0;
  for (let at = 0; at < y.length; at += N / 2) {
    const [yr, yi] = spectrum(y, at), X = refs.map((r) => spectrum(r, at));
    const [ar, ai] = X[0], [br, bi] = X[1] ?? [new Float64Array(N), new Float64Array(N)];
    for (let k = W; k < N / 2 - W; k++) {
      let a11 = 1e-24, a22 = 1e-24, a12r = 0, a12i = 0, b1r = 0, b1i = 0, b2r = 0, b2i = 0;
      for (let j = k - W; j <= k + W; j++) {
        a11 += ar[j] * ar[j] + ai[j] * ai[j]; a22 += br[j] * br[j] + bi[j] * bi[j];
        a12r += ar[j] * br[j] + ai[j] * bi[j]; a12i += ar[j] * bi[j] - ai[j] * br[j];
        b1r += ar[j] * yr[j] + ai[j] * yi[j]; b1i += ar[j] * yi[j] - ai[j] * yr[j];
        b2r += br[j] * yr[j] + bi[j] * yi[j]; b2i += br[j] * yi[j] - bi[j] * yr[j];
      }
      a11 *= 1 + 1e-6; a22 *= 1 + 1e-6;
      const det = a11 * a22 - (a12r * a12r + a12i * a12i);
      const h1r = (b1r * a22 - (a12r * b2r - a12i * b2i)) / det, h1i = (b1i * a22 - (a12r * b2i + a12i * b2r)) / det;
      const h2r = (a11 * b2r - (a12r * b1r + a12i * b1i)) / det, h2i = (a11 * b2i - (a12r * b1i - a12i * b1r)) / det;
      const er = h1r * ar[k] - h1i * ai[k] + h2r * br[k] - h2i * bi[k], ei = h1r * ai[k] + h1i * ar[k] + h2r * bi[k] + h2i * br[k];
      const e = (yr[k] - er) ** 2 + (yi[k] - ei) ** 2;
      fit += er * er + ei * ei; rest += e;
      if (k * SR / N >= 300) high += e;
    }
  }
  // dirtHigh: only what is added above 300 Hz, against the whole linear part. A kick's low harmonics do not count there, and a mid cut after the shapers does.
  return { dirt: db(Math.sqrt(rest / (fit + 1e-30))), dirtHigh: db(Math.sqrt(high / (fit + 1e-30))) };
}

async function main(): Promise<void> {
  const [modulePath, outPath, only, matchPath] = process.argv.slice(2);
  const match = matchPath ? JSON.parse(readFileSync(matchPath, 'utf8')) : undefined;
  if (!modulePath || !outPath) throw new Error('usage: 303-dirt-measure.ts <characters module> <out.json> [song name part]');
  const M = await import(path.resolve(modulePath));
  await renderChain(null, new Float32Array(SR / 10)); // installs Web Audio
  const result: Record<string, unknown> = {};
  for (const song of SONGS.filter((s) => !only || only === '-' || s.name.toLowerCase().includes(only.toLowerCase()))) {
    const laneOut: Float32Array[] = [], laneLin: Float32Array[] = [];
    const lanes: Record<string, unknown> = {};
    let dryKit: Float32Array | undefined;
    for (const [n, lane] of LANES.entries()) {
      const kit = song.kits[lane] ?? song.kit;
      const dry = await stem(kit, lane, song.bpm, n < 2 ? -12 : -18);
      let trim = M.laneTrim(song.character, lane, kit, song.kit) as number;
      const was = trim;
      let chain = laneChain(M, song.character, lane, song.bpm, kit, trim);
      let out = await through(chain, dry, false);
      // The trim is an EQ3, no plain gain: step until the lane's RMS is the earlier one's.
      for (let n = 0; match && n < 6 && Math.abs(match[song.name].lanes[lane].rms - db(rms(out))) > 0.15; n++) {
        trim = Math.round(10 * (trim + 0.6 * (match[song.name].lanes[lane].rms - db(rms(out))))) / 10;
        chain = laneChain(M, song.character, lane, song.bpm, kit, trim);
        out = await through(chain, dry, false);
      }
      const lin = await linear(chain, dry, out);
      const level = song.levels[n] / 100;
      laneOut.push(scaled(out, level)); laneLin.push(scaled(lin, level));
      dryKit = dryKit ? sum([dryKit, scaled(dry, level)]) : scaled(dry, level);
      lanes[lane] = { trim, trimMoved: Math.round(10 * (trim - was)) / 10, ...dirt(out, [lin]), rms: db(rms(out)), peak: db(peak(out)), crest: Math.round(10 * (db(peak(out)) - db(rms(out)))) / 10, dryCrest: Math.round(10 * (db(peak(dry)) - db(rms(dry)))) / 10 };
    }
    let fader = M.busFader ? M.busFader(song.character) : 1;
    let busTrim = Math.round(200 * Math.log10(fader)) / 10;
    const bus = M.busChain(song.character, 'bus', song.bpm) as Fx[], par = M.busChain(song.character, 'parallel', song.bpm) as Fx[];
    const sends = M.DRUM_CHARACTERS[song.character].parallel.send as Record<Lane, number>;
    let group = scaled(await through(bus, sum(laneOut), false), fader);
    if (match) {
      const full = scaled(await through(par, sum(laneOut.map((x, n) => scaled(x, sends[LANES[n]]))), false), fader);
      busTrim = Math.round(10 * (busTrim + match[song.name].kit['1'].rms - db(rms(sum([group, full]))))) / 10;
      group = scaled(group, 10 ** (busTrim / 20) / fader); fader = 10 ** (busTrim / 20);
    }
    const groupLin = await linear(bus, sum(laneLin), group);
    const kit: Record<string, unknown> = {};
    let parLin: Float32Array | undefined;
    for (const d of DIRTS) {
      const ret = scaled(await through(par, sum(laneOut.map((x, n) => scaled(x, sends[LANES[n]] * d))), false), fader);
      parLin = await linear(par, sum(laneLin.map((x, n) => scaled(x, sends[LANES[n]]))), ret);
      const all = sum([group, ret]);
      kit[d] = { ...dirt(all, [groupLin, parLin]), rms: db(rms(all)), peak: db(peak(all)), crest: Math.round(10 * (db(peak(all)) - db(rms(all)))) / 10, returnVsGroup: Math.round(10 * (db(rms(ret)) - db(rms(group)))) / 10 };
    }
    result[song.name] = { character: song.character, busTrim, dryKitCrest: Math.round(10 * (db(peak(dryKit!)) - db(rms(dryKit!)))) / 10, groupDirt: dirt(group, [groupLin]).dirt, lanes, kit };
    console.log(song.name, JSON.stringify(result[song.name]));
  }
  writeFileSync(outPath, JSON.stringify(result, null, 1));
  process.exit(0);
}
// Also imported for `stem` and `through` (tools/303-lane-measure.ts): the report runs only as the entry.
if (process.argv[1]?.endsWith('303-dirt-measure.ts')) void main();

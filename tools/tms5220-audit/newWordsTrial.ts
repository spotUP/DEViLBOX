/**
 * newWordsTrial.ts — can a clear voice (Kokoro-82M), analysed into chip frames, give
 * Speak & Spell words as clear as the ROM's own?
 *
 *   nice -n 19 npx tsx tools/tms5220-audit/newWordsTrial.ts --list            ROM word names
 *   nice -n 19 npx tsx tools/tms5220-audit/newWordsTrial.ts <outDir> [json]   the trial
 *
 * Steps: fit the encoder settings on ROM words played through the chip (FIT_WORDS), check
 * them on other ROM words (frames back out of frames), then encode 20 Kokoro words, build
 * the same words the way the synth does today, and write WAVs of all of it.
 * No sound is played. Kokoro model files: tools/.cache/kokoro (see render-tour-narration.ts).
 */
import { readFileSync, writeFileSync, mkdirSync, existsSync } from 'fs';
import { join, dirname } from 'path';
import { fileURLToPath } from 'url';
import { parseVSMDirectory, type VSMWord } from '../../src/engine/speech/VSMROMParser';
import { parseEspeakIPA } from '../../src/engine/speech/EspeakNG';
import { preprocessText } from '../../src/engine/speech/Reciter';
import { samToTMS5220, type TMS5220Frame } from '../../src/engine/speech/tms5220PhonemeMap';
import { buildCompletePhonemeLibrary, buildFramesFromROMLibrary, lpcToTMS5220Frames } from '../../src/engine/speech/ROMPhonemeExtractor';
import { dtwFrameDistance, resolveRepeatFrames } from '../../src/engine/speech/ROMWordAligner';
import { buildRomWordIndex, lookupRomWord } from '../../src/engine/speech/romWordLookup';
import { applyPitchContour, WORD_DECLINATION, VOICE_BASELINE_PITCH } from '../../src/engine/speech/sentenceProsody';
import { packFrameBuffer } from '../../src/engine/speech/tms5220FrameBuffer';
import { renderFrameBuffer, writeWav } from './renderWord';
import {
  CHIP_RATE, analyse, energyValue, excitationRms, loadChipTables, predictor, quantise, reflection, resample, romBytes, trimFrames,
  type EncoderSettings, type RawFrame,
} from './lpcEncoder';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '../..');
export const KOKORO_VOICE = 'am_michael'; // a male voice: the chip's pitch table stops at 195 Hz
export const KOKORO_RATE = 24000;

/** ROM words the settings are fitted on, and other ROM words they are checked on. */
export const FIT_WORDS = ['COLOR', 'VIEW', 'WARM', 'LEARN', 'IMPROVE', 'ALMOST', 'MOVIE', 'YOURSELF', 'GASOLINE', 'EVERYONE'];
const CHECK_WORDS = ['ISLE', 'ECHO', 'LOSE', 'WORD', 'EARTH', 'SWAP', 'GUESS', 'OVEN', 'HONOR', 'CHILD',
  'BLOOD', 'ONION', 'DANGER', 'ERROR', 'UNION', 'HEROES', 'MEASURE', 'WELCOME', 'MOTHER', 'QUESTION'];
/** The trial: ten words the ROM has, ten it does not (MACHINE was asked for as a new word, but the ROM has it). */
export const TRIAL_ROM = ['MACHINE', 'WORLD', 'ANGEL', 'ANSWER', 'OCEAN', 'EARLY', 'TOMORROW', 'ANYTHING', 'COURAGE', 'SERIOUS'];
export const TRIAL_NEW = ['SAD', 'HEART', 'SOUL', 'DREAM', 'ALONE', 'REMEMBER', 'HUMAN', 'METAL', 'LOVE', 'ROBOT'];

export const tables = loadChipTables();
export const mean = (v: number[]) => v.reduce((s, x) => s + x, 0) / Math.max(1, v.length);
export const median = (v: number[]) => v.length ? [...v].sort((a, b) => a - b)[Math.floor(v.length / 2)] : NaN;

export async function chip(frames: TMS5220Frame[], sampleRate = 44100): Promise<{ samples: Float32Array; sampleRate: number }> {
  const packed = packFrameBuffer(frames);
  return renderFrameBuffer(packed, (packed.numFrames * 25 + 150) / 1000, sampleRate);
}
/** The chip's own 8 kHz samples: what the frame checks read, so no rate conversion stands between. */
export const chip8k = async (frames: TMS5220Frame[]) => (await chip(frames, CHIP_RATE)).samples;
const romFrames = (w: VSMWord) => lpcToTMS5220Frames(resolveRepeatFrames(w.frames), true);

/**
 * The chip glides from one frame to the next and only sits on a frame's values for its last
 * eighth, so a word at normal speed can not give its frames back exactly. Held words repeat
 * every frame HOLD times; the last repeat is the settled one.
 */
export const HOLD = 3;
/**
 * Measured with --probe: a voiced frame at energy 14 leaves the chip clipped (flat tops at 0.85 of
 * full scale, 0.93 correlation with a plain lattice run on the same values). Clipped sound can not
 * give its coefficients back, so the fit and the "quiet" check figures use frames up to this energy.
 */
export const QUIET_ENERGY = 11;
export const held = (frames: TMS5220Frame[]) => frames.flatMap(f => Array.from({ length: HOLD }, () => f));
export const settled = <T>(frames: T[], hold: number) => frames.filter((_, i) => i % hold === hold - 1);

/** Mean K index error, each K as a share of its range: ten K of voiced frames, four of unvoiced ones. */
export function kError(rom: TMS5220Frame[], rawAll: RawFrame[], hold = 1, maxEnergy = 15): number {
  const raw = settled(rawAll, hold);
  let sum = 0, n = 0;
  for (let i = 0; i < rom.length && i < raw.length; i++) {
    if (rom[i].energy === 0 || rom[i].energy > maxEnergy) continue;
    const k = rom[i].unvoiced ? raw[i].unvoiced.k : raw[i].voiced.k;
    for (let j = 0; j < (rom[i].unvoiced ? 4 : 10); j++) {
      const table = tables.k[j];
      let bi = 0;
      for (let q = 0; q < table.length; q++) if (Math.abs(table[q] - k[j] * 512) < Math.abs(table[bi] - k[j] * 512)) bi = q;
      sum += Math.abs(bi - rom[i].k[j]) / (table.length - 1);
      n++;
    }
  }
  return sum / Math.max(1, n);
}

export type Pair = { rom: TMS5220Frame[]; audio: Float32Array; heldAudio: Float32Array };
/**
 * Fit what the voiced analysis removes, the window and the level constants on held words;
 * then the window position on the same words at normal speed.
 */
export function fit(pairs: Pair[]): { heldSettings: EncoderSettings; settings: EncoderSettings; table: string[] } {
  let best: EncoderSettings | null = null, bestErr = Infinity;
  const table: string[] = [];
  const shapes = [0, 0.5, 0.9, 0.9373].map(preEmphasis => ({ preEmphasis, chirpOrder: 0 }))
    .concat([8, 16, 32].map(chirpOrder => ({ preEmphasis: 0, chirpOrder })));
  for (const shape of shapes) {
    for (const windowLen of [200, 300]) {
      let rowBest = Infinity, rowOff = 0;
      for (let centerOffset = 0; centerOffset <= 400; centerOffset += 25) {
        const s: EncoderSettings = { ...shape, windowLen, centerOffset, voicedThreshold: 0.5, gainVoiced: 1, gainUnvoiced: 1 };
        const err = mean(pairs.map(p => kError(p.rom, analyse(p.heldAudio, s, tables, false), HOLD, QUIET_ENERGY)));
        if (err < rowBest) { rowBest = err; rowOff = centerOffset; }
        if (err < bestErr) { bestErr = err; best = s; }
      }
      table.push(`${shape.chirpOrder ? `inverse pulse, order ${shape.chirpOrder}` : `pre-emphasis ${shape.preEmphasis}`}, window ${windowLen}: K error ${(rowBest * 100).toFixed(1)}% of range at offset ${rowOff} (held frames up to energy ${QUIET_ENERGY})`);
    }
  }
  const gv: number[] = [], gu: number[] = [];
  for (const p of pairs) {
    const raw = settled(analyse(p.heldAudio, best!, tables, false), HOLD);
    for (let i = 0; i < p.rom.length && i < raw.length; i++) {
      const f = p.rom[i];
      const residual = f.unvoiced ? raw[i].unvoiced.residual : raw[i].voiced.residual;
      if (f.energy === 0 || f.energy > QUIET_ENERGY || residual <= 0) continue;
      (f.unvoiced ? gu : gv).push(tables.energy[f.energy] * excitationRms(tables, f.unvoiced ? 0 : f.pitch) / residual);
    }
  }
  const heldSettings = { ...best!, gainVoiced: median(gv), gainUnvoiced: median(gu) };
  let off = 0, offErr = Infinity;
  for (let centerOffset = 0; centerOffset <= 700; centerOffset += 25) {
    const err = mean(pairs.map(p => kError(p.rom, analyse(p.audio, { ...heldSettings, centerOffset }, tables, false), 1, QUIET_ENERGY)));
    if (err < offErr) { offErr = err; off = centerOffset; }
  }
  table.push(`normal speed: K error ${(offErr * 100).toFixed(1)}% of range at offset ${off}`);
  return { heldSettings, settings: { ...heldSettings, centerOffset: off }, table };
}

interface Agreement { frames: number; voicing: number; pitch: number; pitchExact: number; energy: number; k: number[]; kExact: number; kNear: number; quietFrames: number; quietExact: number; quietNear: number; dtw: number }
function agreement(rom: TMS5220Frame[], enc: TMS5220Frame[]): Agreement {
  let n = 0, v = 0;
  const dp: number[] = [], de: number[] = [], exact: number[] = [], near: number[] = [], qExact: number[] = [], qNear: number[] = [];
  let quiet = 0;
  const dk: number[][] = Array.from({ length: 10 }, () => []);
  for (let i = 0; i < rom.length && i < enc.length; i++) {
    const a = rom[i], b = enc[i];
    if (a.energy === 0) continue;
    n++;
    if (a.unvoiced === b.unvoiced && b.energy > 0) v++;
    de.push(Math.abs(a.energy - b.energy));
    if (!a.unvoiced && !b.unvoiced) {
      dp.push(Math.abs(a.pitch - b.pitch));
      for (let j = 0; j < 10; j++) { const d = Math.abs(a.k[j] - b.k[j]); dk[j].push(d); exact.push(d === 0 ? 1 : 0); near.push(d <= 1 ? 1 : 0); if (a.energy <= QUIET_ENERGY) { qExact.push(d === 0 ? 1 : 0); qNear.push(d <= 1 ? 1 : 0); } }
      if (a.energy <= QUIET_ENERGY) quiet++;
    }
  }
  return { frames: n, voicing: v / Math.max(1, n), pitch: mean(dp), pitchExact: mean(dp.map(d => d === 0 ? 1 : 0)), energy: mean(de), k: dk.map(mean), kExact: mean(exact), kNear: mean(near), quietFrames: quiet, quietExact: mean(qExact), quietNear: mean(qNear), dtw: dtwFrameDistance(rom, enc.slice(0, rom.length)) };
}

/** Mean-removed cepstra of the sounding 10 ms frames of a signal at 8 kHz. */
export function cepstra(x: Float32Array): number[][] {
  const len = 240, hop = 80, order = 12;
  const rows: Array<{ c: number[]; e: number }> = [];
  for (let start = 0; start + len <= x.length; start += hop) {
    const w = new Float64Array(len);
    let e = 0;
    for (let i = 0; i < len; i++) {
      const s = x[start + i] - 0.95 * (start + i > 0 ? x[start + i - 1] : 0);
      w[i] = s * (0.54 - 0.46 * Math.cos(2 * Math.PI * i / (len - 1)));
      e += x[start + i] * x[start + i];
    }
    // Reflection coefficients to predictor to cepstrum.
    const a = predictor(reflection(w, order).k);
    const c: number[] = [];
    for (let m = 1; m <= order; m++) { let s = -a[m]; for (let q = 1; q < m; q++) s -= (q / m) * c[q - 1] * a[m - q]; c.push(s); }
    rows.push({ c, e });
  }
  const floor = Math.max(...rows.map(r => r.e)) * 0.0025; // 26 dB under the loudest frame
  const kept = rows.filter(r => r.e > floor).map(r => r.c);
  const avg = Array.from({ length: order }, (_, j) => mean(kept.map(c => c[j])));
  return kept.map(c => c.map((v, j) => v - avg[j]));
}
/** Cepstral distance in dB between two signals, time-warped. */
export function cepstralDistance(a: Float32Array, b: Float32Array): number {
  const A = cepstra(a), B = cepstra(b);
  if (!A.length || !B.length) return NaN;
  let prev = new Array<number>(B.length + 1).fill(Infinity);
  prev[0] = 0;
  for (let i = 1; i <= A.length; i++) {
    const cur = new Array<number>(B.length + 1).fill(Infinity);
    for (let j = 1; j <= B.length; j++) {
      let d = 0; for (let q = 0; q < A[0].length; q++) d += (A[i - 1][q] - B[j - 1][q]) ** 2;
      cur[j] = Math.sqrt(2 * d) * (10 / Math.LN10) + Math.min(prev[j], cur[j - 1], prev[j - 1]);
    }
    prev = cur;
  }
  return prev[B.length] / (A.length + B.length) * 2;
}

/**
 * The encoder against a plain lattice filter with held coefficients (no chip, no interpolation):
 * which part of the frame error is the analysis itself, and which the chip's pulse.
 */
function selfTest(romWords: VSMWord[]): void {
  const sets = romWords.filter(w => FIT_WORDS.includes(w.name)).flatMap(w => romFrames(w)).filter(f => f.energy > 0 && !f.unvoiced);
  const period = 80;
  const sources: Record<string, (n: number) => number> = {
    'flat noise': () => Math.random() * 2 - 1,
    'single pulse each period': n => (n % period === 0 ? 1 : 0),
    'chip pulse each period': n => tables.chirp[n % period] ?? 0,
  };
  for (const [name, source] of Object.entries(sources)) {
    for (const shape of [{ preEmphasis: 0, chirpOrder: 0 }, { preEmphasis: 0.9, chirpOrder: 0 }, { preEmphasis: 0, chirpOrder: 16 }]) {
      const s: EncoderSettings = { ...shape, windowLen: 300, centerOffset: 600, voicedThreshold: 0.5, gainVoiced: 1, gainUnvoiced: 1 };
      const errs = sets.map((f) => {
        const k = f.k.map((q, j) => tables.k[j][q] / 512);
        const x = new Float64Array(11), y = new Float32Array(1200);
        for (let n = 0; n < y.length; n++) {
          let u = source(n);
          for (let i = 9; i >= 0; i--) { u -= k[i] * x[i]; x[i + 1] = x[i] + k[i] * u; }
          x[0] = u; y[n] = u;
        }
        return kError([f], [analyse(y, s, tables, false)[0]]);
      });
      console.log(`SELFTEST ${name}, ${shape.chirpOrder ? 'inverse pulse 16' : `pre-emphasis ${shape.preEmphasis}`}: K error ${(mean(errs) * 100).toFixed(1)}% of range over ${errs.length} frames`);
    }
  }
}

export async function espeakTokens(): Promise<(word: string) => ReturnType<typeof parseEspeakIPA>> {
  // eSpeak from node_modules, as textPathAudit.ts loads it.
  const { default: EspeakModule } = await import(join(ROOT, 'node_modules/@echogarden/espeak-ng-emscripten/espeak-ng.js'));
  const mod = await EspeakModule();
  const worker = new mod.eSpeakNGWorker();
  worker.set_voice('en-us');
  return (word) => {
    const result = worker.convert_to_phonemes(preprocessText(word), true) as { ptr: number } | number;
    const ptr = typeof result === 'object' ? result.ptr : result;
    const heap = mod.HEAPU8 as Uint8Array;
    let end = ptr;
    while (heap[end] !== 0) end++;
    const log = console.log, warn = console.warn;
    console.log = () => {}; console.warn = () => {};
    try { return parseEspeakIPA(new TextDecoder().decode(heap.slice(ptr, end))); } finally { console.log = log; console.warn = warn; }
  };
}

async function main(): Promise<void> {
  const romWords = parseVSMDirectory(new Uint8Array(Buffer.concat([
    readFileSync(join(ROOT, 'public/roms/snspell/tmc0351n2l.vsm')), readFileSync(join(ROOT, 'public/roms/snspell/tmc0352n2l.vsm')),
  ])));
  const [outDir, jsonPath] = process.argv.slice(2);
  if (!outDir || outDir === '--list') { console.log(romWords.map(w => `${w.name}:${w.frames.length}`).join(' ')); return; }
  const index = buildRomWordIndex(romWords);
  if (outDir === '--selftest') { selfTest(romWords); return; }
  const rom = (name: string): VSMWord => {
    const i = lookupRomWord(index, name);
    if (i < 0) throw new Error(`${name} is not a ROM word`);
    return romWords[i];
  };
  if (outDir === '--probe') {
    // One voiced ROM frame held for 8 frames: the chip's samples beside a plain lattice with the same values.
    for (const energy of [14, 11, 8]) {
    const f = { ...romFrames(rom('WORLD')).filter(x => x.energy > 0 && !x.unvoiced)[8], energy };
    const y = await chip8k(Array.from({ length: 8 }, () => f));
    const period = tables.pitch[f.pitch];
    const k = f.k.map((q, j) => tables.k[j][q] / 512);
    const x = new Float64Array(11), sim = new Float32Array(y.length);
    for (let n = 0; n < sim.length; n++) {
      let u = (tables.chirp[n % period] ?? 0) * tables.energy[f.energy];
      for (let i = 9; i >= 0; i--) { u -= k[i] * x[i]; x[i + 1] = x[i] + k[i] * u; }
      x[0] = u; sim[n] = u;
    }
    const seg = (a: Float32Array, at: number) => Array.from(a.slice(at, at + period));
    let bestC = 0, bestLag = 0;
    const ref = seg(sim, 1000);
    for (let lag = 0; lag < period; lag++) {
      const s2 = seg(y, 1000 + lag);
      let xy = 0, xx = 0, yy = 0;
      for (let i = 0; i < period; i++) { xy += ref[i] * s2[i]; xx += ref[i] * ref[i]; yy += s2[i] * s2[i]; }
      const c = xy / Math.sqrt(xx * yy);
      if (Math.abs(c) > Math.abs(bestC)) { bestC = c; bestLag = lag; }
    }
    console.log('frame', JSON.stringify(f), 'period', period);
    console.log('one period, chip against plain lattice: correlation', bestC.toFixed(4), 'at lag', bestLag, 'chip peak', Math.max(...seg(y, 1000).map(Math.abs)).toFixed(4));
    console.log('chip   ', seg(y, 1000 + bestLag).slice(0, 24).map(v => (v * 1000).toFixed(0)).join(' '));
    console.log('lattice', ref.slice(0, 24).map(v => (v / Math.max(...ref.map(Math.abs)) * Math.max(...seg(y, 1000).map(Math.abs)) * 1000).toFixed(0)).join(' '));
    // Level of the chip over the plain lattice at each harmonic of one period: a slope here is a filter after the lattice.
    const harmonic = (v: number[], h: number): number => { let re = 0, im = 0; v.forEach((q, i) => { re += q * Math.cos(2 * Math.PI * h * i / period); im += q * Math.sin(2 * Math.PI * h * i / period); }); return Math.hypot(re, im); };
    const chipPeriod = seg(y, 1000 + bestLag);
    console.log('chip over lattice in dB, per harmonic (' + (8000 / period).toFixed(0) + ' Hz apart):', Array.from({ length: Math.floor(period / 2) - 1 }, (_, h) => (20 * Math.log10(harmonic(chipPeriod, h + 1) / harmonic(ref, h + 1) * 32768)).toFixed(0)).join(' '));
    for (const shape of [{ preEmphasis: 0, chirpOrder: 16 }]) {
      const s: EncoderSettings = { ...shape, windowLen: 300, centerOffset: 1000, voicedThreshold: 0.5, gainVoiced: 1, gainUnvoiced: 1 };
      for (const [name, sig] of [['chip', y], ['lattice', sim]] as const) {
        const r = analyse(sig, s, tables, false)[0].voiced.k.map((v, j) => { const t = tables.k[j]; let b = 0; t.forEach((q, i) => { if (Math.abs(q - v * 512) < Math.abs(t[b] - v * 512)) b = i; }); return b; });
        console.log(`${name} chirpOrder ${shape.chirpOrder}: K ${r.join(' ')}   (ROM ${f.k.join(' ')})`);
      }
    }
    }
    return;
  }
  const out: Record<string, unknown> = {};
  const to8k = (r: { samples: Float32Array; sampleRate: number }) => resample(r.samples, r.sampleRate, CHIP_RATE);

  // 1. Fit on ROM words through the chip.
  const pairs = [];
  for (const name of FIT_WORDS) { const f = romFrames(rom(name)); pairs.push({ rom: f, audio: await chip8k(f), heldAudio: await chip8k(held(f)) }); }
  const { heldSettings, settings, table } = fit(pairs);
  console.log(table.join('\n'));
  console.log('SETTINGS', JSON.stringify(settings));
  out.settings = settings; out.heldSettings = heldSettings; out.fitTable = table;

  // 2. Check on other ROM words: frames, and the sound of the re-encoded word.
  const checks: Agreement[] = [], heldChecks: Agreement[] = [], loop: number[] = [], romPeak: number[] = [], romPitch: number[] = [];
  for (const name of CHECK_WORDS) {
    const f = romFrames(rom(name));
    const audio = await chip8k(f);
    const enc = quantise(analyse(audio, settings, tables), settings, tables);
    const a = agreement(f, enc);
    checks.push(a);
    const h = agreement(f, settled(quantise(analyse(await chip8k(held(f)), heldSettings, tables), heldSettings, tables), HOLD));
    heldChecks.push(h);
    console.log(`HELD  ${name.padEnd(10)} frames ${h.frames} voicing ${(h.voicing * 100).toFixed(0)}% pitch exact ${(h.pitchExact * 100).toFixed(0)}% energy ${h.energy.toFixed(2)} K exact ${(h.kExact * 100).toFixed(0)}% within one step ${(h.kNear * 100).toFixed(0)}%`);
    loop.push(cepstralDistance(audio, await chip8k(enc.slice(0, f.length))));
    romPeak.push(Math.max(...f.map(x => tables.energy[x.energy])));
    romPitch.push(...f.filter(x => x.energy > 0 && !x.unvoiced).map(x => x.pitch));
    console.log(`CHECK ${name.padEnd(10)} frames ${a.frames} voicing ${(a.voicing * 100).toFixed(0)}% pitch ${a.pitch.toFixed(2)} energy ${a.energy.toFixed(2)} pitch exact ${(a.pitchExact * 100).toFixed(0)}% K exact ${(a.kExact * 100).toFixed(0)}% within one step ${(a.kNear * 100).toFixed(0)}% dtw ${a.dtw.toFixed(3)} sound ${loop.at(-1)!.toFixed(2)} dB`);
  }
  const means = (list: Agreement[]) => ({
    words: list.length, frames: list.reduce((n, x) => n + x.frames, 0),
    voicing: mean(list.map(x => x.voicing)), pitchExact: mean(list.map(x => x.pitchExact)), pitchIndexError: mean(list.map(x => x.pitch)),
    energyIndexError: mean(list.map(x => x.energy)), kIndexError: Array.from({ length: 10 }, (_, j) => +mean(list.map(x => x.k[j])).toFixed(2)),
    kExact: mean(list.map(x => x.kExact)), kWithinOne: mean(list.map(x => x.kNear)),
    quietVoicedFrames: list.reduce((n, x) => n + x.quietFrames, 0),
    quietKExact: mean(list.filter(x => x.quietFrames).map(x => x.quietExact)), quietKWithinOne: mean(list.filter(x => x.quietFrames).map(x => x.quietNear)), dtw: mean(list.map(x => x.dtw)),
  });
  const check = { held: means(heldChecks), normalSpeed: means(checks), soundDb: mean(loop) };
  console.log('CHECK MEAN', JSON.stringify(check, (_k, v) => typeof v === 'number' ? +v.toFixed(3) : v));
  out.check = check;
  const peakEnergy = median(romPeak);

  // 3. Trial words.
  const { env } = await import('@huggingface/transformers');
  env.localModelPath = join(ROOT, 'tools/.cache/kokoro');
  env.allowRemoteModels = false;
  const { KokoroTTS } = await import('kokoro-js');
  const tts = await KokoroTTS.from_pretrained('onnx-community/Kokoro-82M-v1.0-ONNX', { dtype: 'fp32', device: 'cpu' });
  const tokensOf = await espeakTokens();
  const { library } = buildCompletePhonemeLibrary(romWords);
  const speech: EncoderSettings = { ...settings, voicedThreshold: 0.5 };
  const dirs = ['1 ROM word', '2 built today', '3 new from clear voice', '4 the clear voice itself'].map(d => join(outDir, d));
  for (const d of dirs) mkdirSync(d, { recursive: true });
  const save = (dir: string, name: string, r: { samples: Float32Array; sampleRate: number }) => {
    const p = join(dir, `${name}.wav`);
    if (existsSync(p)) throw new Error(`refusing to overwrite ${p}`);
    writeWav(p, r.samples, r.sampleRate);
  };
  const rows: Array<Record<string, unknown>> = [];
  // The structure measures of lane CLEAR (textPathAudit --score), here on the trial words.
  const groups: Record<string, TMS5220Frame[][]> = { rom: [], built: [], fresh: [] };
  const structure = (words: TMS5220Frame[][]) => {
    let runs = 0, noise = 0, sounding = 0, moves = 0, movement = 0, jumps = 0;
    for (const w of words) {
      const f = w.filter(x => x.energy > 0);
      f.forEach((x, i) => {
        sounding++;
        if (x.unvoiced) { noise++; if (i === 0 || !f[i - 1].unvoiced) runs++; }
        else if (i > 0 && !f[i - 1].unvoiced) { const d = Math.abs(x.k[0] - f[i - 1].k[0]) + Math.abs(x.k[1] - f[i - 1].k[1]); moves++; movement += d; if (d >= 8) jumps++; }
      });
    }
    return { words: words.length, noiseRunsPerWord: runs / words.length, noiseShare: noise / sounding, k1k2MovePerVoicedFrame: movement / moves, jumpsOf8: jumps / moves };
  };
  for (const word of [...TRIAL_ROM, ...TRIAL_NEW]) {
    const inRom = TRIAL_ROM.includes(word);
    const lower = word.toLowerCase();
    const voice = await tts.generate(lower, { voice: KOKORO_VOICE, speed: 1 });
    if (voice.sampling_rate !== KOKORO_RATE) throw new Error(`unexpected sample rate ${voice.sampling_rate}`);
    const source = { samples: voice.audio as Float32Array, sampleRate: KOKORO_RATE };
    const ref = resample(source.samples, KOKORO_RATE, CHIP_RATE);
    const raw = analyse(ref, speech, tables);
    const level = peakEnergy / Math.max(...raw.map(f => energyValue(f, speech, tables)));
    const fresh = trimFrames(quantise(raw, speech, tables, level));
    const built = applyPitchContour(buildFramesFromROMLibrary(tokensOf(word), library, samToTMS5220),
      { baseOffset: 0, declination: WORD_DECLINATION, finalAdjust: 0, baseline: VOICE_BASELINE_PITCH });
    const freshAudio = await chip(fresh), builtAudio = await chip(built);
    save(dirs[1], lower, builtAudio); save(dirs[2], lower, freshAudio); save(dirs[3], lower, source);
    const voiced = fresh.filter(f => f.energy > 0 && !f.unvoiced);
    const row: Record<string, unknown> = {
      word, inRom, frames: (groups.built.push(built), groups.fresh.push(fresh), fresh.length), bytes: romBytes(fresh), builtFrames: built.length,
      pitchMedian: median(voiced.map(f => f.pitch)), aboveTable: raw.filter(f => f.periodicity >= 0.5 && f.lag < tables.pitch[1]).length,
      newToVoice: cepstralDistance(to8k(freshAudio), ref), builtToVoice: cepstralDistance(to8k(builtAudio), ref),
    };
    if (inRom) {
      const f = romFrames(rom(word));
      groups.rom.push(f);
      const romAudio = await chip(f);
      save(dirs[0], lower, romAudio);
      const r8 = to8k(romAudio);
      Object.assign(row, { romFrames: f.length, romBytes: romBytes(f), romToVoice: cepstralDistance(r8, ref),
        newToRom: cepstralDistance(to8k(freshAudio), r8), builtToRom: cepstralDistance(to8k(builtAudio), r8) });
    }
    rows.push(row);
    console.log('WORD', JSON.stringify(row, (_k, v) => typeof v === 'number' ? +v.toFixed(2) : v));
  }
  const col = (key: string, only?: boolean) => mean(rows.filter(r => typeof r[key] === 'number' && (only === undefined || r.inRom === only)).map(r => r[key] as number));
  const summary = {
    voice: KOKORO_VOICE, romPitchMedian: median(romPitch), newPitchMedian: median(rows.map(r => r.pitchMedian as number)),
    bytesPerWord: col('bytes'), framesPerWord: col('frames'),
    toVoice: { rom: col('romToVoice'), builtRomWords: col('builtToVoice', true), newRomWords: col('newToVoice', true), builtOther: col('builtToVoice', false), newOther: col('newToVoice', false) },
    toRom: { built: col('builtToRom'), new: col('newToRom') },
  };
  out.structure = { rom: structure(groups.rom), built: structure(groups.built), fresh: structure(groups.fresh) };
  console.log('STRUCTURE', JSON.stringify(out.structure, (_k, v) => typeof v === 'number' ? +v.toFixed(3) : v));
  console.log('SUMMARY', JSON.stringify(summary, (_k, v) => typeof v === 'number' ? +v.toFixed(2) : v));
  out.rows = rows; out.summary = summary;
  if (jsonPath) writeFileSync(jsonPath, JSON.stringify(out, null, 1));
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) main().catch(e => { console.error(e); process.exit(1); });

/**
 * newWordsTrial2.ts — second trial of new Speak & Spell words: the same 20 words as
 * newWordsTrial.ts, from the same clear voice, but with pitch and mouth shape held the way
 * the chip's own words hold them (lpcSteady.ts), and a level the chip does not clip.
 *
 *   nice -n 19 npx tsx tools/tms5220-audit/newWordsTrial2.ts <outDir> [json]
 *   ... --dump WORD      print the frames of one word, first and second trial side by side
 *   ... --measure        the numbers only, no files
 *
 * Writes, per word, the chip's sound of: built today, first trial, second trial; and the
 * listening files (one per version, one combined, a word list with times).
 * No sound is played. Kokoro model files: tools/.cache/kokoro (see render-tour-narration.ts).
 *
 * Reference words. The Speak & Spell word ROMs are not in the repository. When they are on
 * disk, the encoder settings are fitted on them and they are measured, as in the first trial.
 * When they are not, both use the TI recordings that are in the repository
 * (src/generated/tms5220Recordings.ts), and "built today" uses the bundled phoneme library
 * (src/generated/tms5220Phonemes.ts), which is what the app uses with no ROM loaded.
 */
import { readFileSync, writeFileSync, mkdirSync, existsSync } from 'fs';
import { join, dirname } from 'path';
import { fileURLToPath } from 'url';
import { parseVSMDirectory } from '../../src/engine/speech/VSMROMParser';
import { samToTMS5220, type TMS5220Frame } from '../../src/engine/speech/tms5220PhonemeMap';
import { buildCompletePhonemeLibrary, buildFramesFromROMLibrary, lpcToTMS5220Frames } from '../../src/engine/speech/ROMPhonemeExtractor';
import { resolveRepeatFrames } from '../../src/engine/speech/ROMWordAligner';
import { buildRomWordIndex, lookupRomWord } from '../../src/engine/speech/romWordLookup';
import { applyPitchContour, WORD_DECLINATION, VOICE_BASELINE_PITCH } from '../../src/engine/speech/sentenceProsody';
import { IMPORTED_RECORDINGS } from '../../src/generated/tms5220Recordings';
import { AUTHENTIC_PHONEMES } from '../../src/generated/tms5220Phonemes';
import { vsmRomPresent, writeWav } from './renderWord';
import { CHIP_RATE, FRAME_SAMPLES, analyse, energyValue, quantise, resample, romBytes, trimFrames, type EncoderSettings, type RawFrame } from './lpcEncoder';
import { STEADY, limitToCeiling, steadyFrames, type SteadySettings } from './lpcSteady';
import {
  FIT_WORDS, KOKORO_RATE, KOKORO_VOICE, TRIAL_NEW, TRIAL_ROM, cepstralDistance, chip, chip8k, espeakTokens, fit, held, mean, median, tables, type Pair,
} from './newWordsTrial';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '../..');
const WORDS = [...TRIAL_ROM, ...TRIAL_NEW];
const OUT_RATE = 44100;

/** Frames with the ROM's repeat marks (k: []) filled in from the frame before. */
function filled(frames: TMS5220Frame[]): TMS5220Frame[] {
  let last: number[] = [];
  return frames.map((f) => { if (f.k.length) last = f.k; return { ...f, k: last }; });
}

/**
 * The chip's output stage cuts the filter's sound off at 12 bits (clip_analog in the chip
 * source). The ceiling in the bundle's output is read from a frame made to hit it: loud,
 * low pitch, strongly resonant. A sample at the ceiling has been cut.
 */
let ceiling: { top: number; bottom: number } | null = null;
async function clipCeiling(): Promise<{ top: number; bottom: number }> {
  if (ceiling) return ceiling;
  const hot: TMS5220Frame = { k: [2, 30, 8, 8, 8, 8, 8, 4, 4, 4], energy: 14, pitch: 20, unvoiced: false, durationMs: 25 };
  const y = await chip8k(Array.from({ length: 8 }, () => hot));
  let top = 0, bottom = 0;
  for (const v of y) { top = Math.max(top, v); bottom = Math.min(bottom, v); }
  const at = (c: number) => y.reduce((n, v) => n + (Math.abs(v - c) < 1e-6 ? 1 : 0), 0);
  if (at(top) < 20 || at(bottom) < 20) throw new Error(`the probe frame did not reach the chip's ceiling (${at(top)} and ${at(bottom)} samples at ${top} and ${bottom})`);
  return (ceiling = { top, bottom });
}
async function clippedSamples(frames: TMS5220Frame[]): Promise<{ clipped: number; sounding: number; peak: number; cutFrames: number[] }> {
  const { top, bottom } = await clipCeiling();
  const y = await chip8k(frames);
  let clipped = 0, sounding = 0, peak = 0;
  const cutFrames: number[] = [];
  y.forEach((v, i) => {
    if (Math.abs(v) > 1e-4) sounding++;
    if (v >= top - 1e-6 || v <= bottom + 1e-6) { clipped++; cutFrames.push(Math.floor(i / FRAME_SAMPLES)); }
    peak = Math.max(peak, Math.abs(v));
  });
  return { clipped, sounding, peak, cutFrames };
}

/** The first trial's numbers (noise runs, K1+K2 movement), and the pitch, shape and energy steps of the row's later note. */
function measures(words: TMS5220Frame[][]) {
  let runs = 0, noise = 0, sounding = 0, moves = 0, movement = 0, jumps = 0, same = 0;
  let pitchSteps = 0, pitchHeld = 0, turns = 0, eSteps = 0, eMove = 0, eJumps = 0;
  const holds: number[] = [];
  for (const w of words) {
    const f = w.filter(x => x.energy > 0);
    let direction = 0;
    f.forEach((x, i) => {
      sounding++;
      if (i > 0) { const d = Math.abs(x.energy - f[i - 1].energy); eSteps++; eMove += d; if (d >= 3) eJumps++; }
      if (x.unvoiced) { noise++; if (i === 0 || !f[i - 1].unvoiced) runs++; direction = 0; return; }
      if (i === 0 || f[i - 1].unvoiced) { direction = 0; holds.push(1); return; }
      const p = f[i - 1];
      const d = Math.abs(x.k[0] - p.k[0]) + Math.abs(x.k[1] - p.k[1]);
      moves++; movement += d; if (d >= 8) jumps++;
      if (x.k.every((v, j) => v === p.k[j])) { same++; holds[holds.length - 1]++; } else holds.push(1);
      const dp = x.pitch - p.pitch;
      pitchSteps += Math.abs(dp);
      if (dp === 0) pitchHeld++;
      else { if (direction !== 0 && Math.sign(dp) !== direction) turns++; direction = Math.sign(dp); }
    });
  }
  return {
    words: words.length, framesPerWord: sounding / words.length,
    noiseRunsPerWord: runs / words.length, noiseShare: noise / sounding,
    k1k2MovePerVoicedFrame: movement / moves, jumpsOf8: jumps / moves, sameShape: same / moves,
    shapeHeldFrames: mean(holds), longestHold: Math.max(...holds),
    pitchStep: pitchSteps / moves, pitchHeld: pitchHeld / moves, pitchTurnsPerWord: turns / words.length,
    energyStep: eMove / eSteps, energyJumpsOf3: eJumps / eSteps,
  };
}

/** Sounding level of a clip: root mean square of the 20 ms blocks within 30 dB of its loudest block. */
function soundingRms(x: Float32Array, rate: number): number {
  const n = Math.round(rate * 0.02);
  const blocks: number[] = [];
  for (let i = 0; i + n <= x.length; i += n) { let s = 0; for (let j = 0; j < n; j++) s += x[i + j] * x[i + j]; blocks.push(s / n); }
  const top = Math.max(...blocks, 1e-12);
  const kept = blocks.filter(b => b > top * 0.001);
  return Math.sqrt(mean(kept));
}
/** A clip without the silence around it (10 ms of it kept at each end). */
function trimmed(x: Float32Array, rate: number): Float32Array {
  let a = 0, b = x.length;
  while (a < b && Math.abs(x[a]) < 1e-4) a++;
  while (b > a && Math.abs(x[b - 1]) < 1e-4) b--;
  const pad = Math.round(rate * 0.01);
  return x.slice(Math.max(0, a - pad), Math.min(x.length, b + pad));
}

async function main(): Promise<void> {
  const args = process.argv.slice(2);
  const dumpAt = args.indexOf('--dump');
  const dump = dumpAt >= 0 ? args.splice(dumpAt, 2)[1].toUpperCase() : null;
  const [outDir, jsonPath] = args;
  if (!outDir && !dump) { console.log('usage: newWordsTrial2.ts <outDir> [json] | --dump WORD'); return; }
  const out: Record<string, unknown> = {};

  // Reference words: the ROM when it is on disk, else the TI recordings in the repository.
  const romOnDisk = vsmRomPresent();
  let reference: Array<{ name: string; frames: TMS5220Frame[] }>;
  let fitWords: TMS5220Frame[][];
  let library: Map<string, TMS5220Frame[]>;
  let trialRom: Map<string, TMS5220Frame[]> = new Map();
  if (romOnDisk) {
    const romWords = parseVSMDirectory(new Uint8Array(Buffer.concat(['tmc0351n2l.vsm', 'tmc0352n2l.vsm'].map(f => readFileSync(join(ROOT, 'public/roms/snspell', f))))));
    const index = buildRomWordIndex(romWords);
    const rom = (name: string) => { const i = lookupRomWord(index, name); if (i < 0) throw new Error(`${name} is not a ROM word`); return lpcToTMS5220Frames(resolveRepeatFrames(romWords[i].frames), true); };
    reference = TRIAL_ROM.map(name => ({ name, frames: rom(name) }));
    trialRom = new Map(reference.map(r => [r.name, r.frames]));
    fitWords = FIT_WORDS.map(rom);
    library = buildCompletePhonemeLibrary(romWords).library;
  } else {
    reference = IMPORTED_RECORDINGS.map(r => ({ name: r.word, frames: filled(r.frames) }));
    fitWords = reference.map(r => r.frames);
    library = new Map(Object.entries(AUTHENTIC_PHONEMES));
  }
  out.reference = romOnDisk ? 'Speak & Spell ROM words on disk' : `TI recordings in the repository (${reference.map(r => r.name).join(', ')}); the ROM is not on disk`;
  console.log('REFERENCE', out.reference);

  // 1. Encoder settings, fitted as in the first trial: reference words through the chip and back.
  // SPEAK_TRIAL_CACHE=<dir> keeps the fitted settings and the clear voice's samples between runs (both are the slow part).
  const cache = process.env.SPEAK_TRIAL_CACHE;
  if (cache) mkdirSync(cache, { recursive: true });
  const fitFile = cache && join(cache, `fit-${romOnDisk ? 'rom' : 'recordings'}.json`);
  let fitted: { settings: EncoderSettings; table: string[] };
  if (fitFile && existsSync(fitFile)) fitted = JSON.parse(readFileSync(fitFile, 'utf8'));
  else {
    const pairs: Pair[] = [];
    for (const f of fitWords) pairs.push({ rom: f, audio: await chip8k(f), heldAudio: await chip8k(held(f)) });
    fitted = fit(pairs);
    if (fitFile) writeFileSync(fitFile, JSON.stringify({ settings: fitted.settings, table: fitted.table }));
  }
  const { settings, table } = fitted;
  console.log(table.at(-1));
  console.log('SETTINGS', JSON.stringify(settings));
  // SPEAK_TRIAL_STEADY='{"shapeCost":8}' tries other constants for all words at once (a scan, not a per-word setting).
  const steady: SteadySettings = { ...STEADY, ...JSON.parse(process.env.SPEAK_TRIAL_STEADY ?? '{}') };
  out.settings = settings; out.fitTable = table; out.steady = steady;
  const peakEnergy = median(reference.map(r => Math.max(...r.frames.map(x => tables.energy[x.energy]))));

  // 2. The clear voice.
  let tts: { generate(text: string, o: { voice: string; speed: number }): Promise<{ audio: Float32Array; sampling_rate: number }> } | null = null;
  const clearVoice = async (word: string): Promise<Float32Array> => {
    const file = cache && join(cache, `${KOKORO_VOICE}-${word.toLowerCase()}-8k.f32`);
    if (file && existsSync(file)) { const b = readFileSync(file); return new Float32Array(b.buffer, b.byteOffset, b.length / 4).slice(); }
    if (!tts) {
      const { env } = await import('@huggingface/transformers');
      env.localModelPath = join(ROOT, 'tools/.cache/kokoro');
      env.allowRemoteModels = false;
      const { KokoroTTS } = await import('kokoro-js');
      tts = await KokoroTTS.from_pretrained('onnx-community/Kokoro-82M-v1.0-ONNX', { dtype: 'fp32', device: 'cpu' }) as unknown as NonNullable<typeof tts>;
    }
    const voice = await tts.generate(word.toLowerCase(), { voice: KOKORO_VOICE, speed: 1 });
    if (voice.sampling_rate !== KOKORO_RATE) throw new Error(`unexpected sample rate ${voice.sampling_rate}`);
    const ref = resample(voice.audio, KOKORO_RATE, CHIP_RATE);
    if (file) writeFileSync(file, Buffer.from(ref.buffer, ref.byteOffset, ref.byteLength));
    return ref;
  };
  const tokensOf = await espeakTokens();
  const speech: EncoderSettings = { ...settings, voicedThreshold: 0.5 };

  const groups: Record<string, TMS5220Frame[][]> = { built: [], first: [], second: [] };
  const audio: Record<string, Array<{ samples: Float32Array; sampleRate: number }>> = { built: [], first: [], second: [] };
  const clip: Record<string, { clipped: number; sounding: number; words: number }> = {};
  const count = async (key: string, frames: TMS5220Frame[]) => {
    const c = await clippedSamples(frames);
    const t = (clip[key] ??= { clipped: 0, sounding: 0, words: 0 });
    t.clipped += c.clipped; t.sounding += c.sounding; if (c.clipped) t.words++;
    return c;
  };
  const rows: Array<Record<string, unknown>> = [];
  for (const word of WORDS) {
    if (dump && word !== dump) continue;
    const ref = await clearVoice(word);
    const raw = analyse(ref, speech, tables);
    const level = peakEnergy / Math.max(...raw.map(f => energyValue(f, speech, tables)));
    const first = trimFrames(quantise(raw, speech, tables, level));
    // Second trial: the same analysis, held steady, then the frames the chip cuts turned down.
    const { frames: second, stepsDown } = await limitToCeiling(steadyFrames(raw, speech, tables, level, steady), async f => (await clippedSamples(f)).cutFrames);
    const built = applyPitchContour(buildFramesFromROMLibrary(tokensOf(word), library, samToTMS5220),
      { baseOffset: 0, declination: WORD_DECLINATION, finalAdjust: 0, baseline: VOICE_BASELINE_PITCH });
    if (dump) { printFrames(raw, first, second, speech); continue; }
    const sets = { built, first, second } as const;
    const row: Record<string, unknown> = { word, inRom: TRIAL_ROM.includes(word), energyStepsDown: stepsDown };
    row.secondTrialFrames = second.map(f => [f.energy, f.pitch, ...(f.energy ? f.k.slice(0, f.unvoiced ? 4 : 10) : [])].join(' '));
    for (const [key, frames] of Object.entries(sets)) {
      groups[key].push(frames);
      const a = await chip(frames, OUT_RATE);
      audio[key].push(a);
      const c = await count(key, frames);
      row[`${key}Frames`] = frames.length; row[`${key}Bytes`] = romBytes(frames); row[`${key}Clipped`] = c.clipped;
      row[`${key}ToVoice`] = cepstralDistance(resample(a.samples, a.sampleRate, CHIP_RATE), ref);
      const romWord = trialRom.get(word);
      if (romWord) row[`${key}ToRom`] = cepstralDistance(resample(a.samples, a.sampleRate, CHIP_RATE), await chip8k(romWord));
    }
    const line = (f: TMS5220Frame[]) => f.map(x => x.energy === 0 ? '.' : x.unvoiced ? 'n' : 'V').join('');
    console.log(`VOICING ${word.padEnd(9)} first ${line(first)}\n${' '.repeat(17)} second ${line(second)}`);
    rows.push(row);
    console.log('WORD', JSON.stringify({ ...row, secondTrialFrames: undefined }, (_k, v) => typeof v === 'number' ? +v.toFixed(2) : v));
  }
  if (dump) return;
  for (const r of reference) await count('reference', r.frames);

  const col = (key: string) => mean(rows.filter(r => typeof r[key] === 'number').map(r => r[key] as number));
  const result = {
    measures: { reference: measures(reference.map(r => r.frames)), built: measures(groups.built), first: measures(groups.first), second: measures(groups.second) },
    clipping: Object.fromEntries(Object.entries(clip).map(([k, v]) => [k, { wordsWithCutSamples: v.words, cutSamplesShare: v.clipped / v.sounding }])),
    toVoiceDb: { built: col('builtToVoice'), first: col('firstToVoice'), second: col('secondToVoice') },
    toRomDb: romOnDisk ? { built: col('builtToRom'), first: col('firstToRom'), second: col('secondToRom') } : 'not measured: the ROM is not on disk',
    bytesPerWord: { built: col('builtBytes'), first: col('firstBytes'), second: col('secondBytes') },
  };
  console.log('RESULT', JSON.stringify(result, (_k, v) => typeof v === 'number' ? +v.toFixed(3) : v, 1));
  out.result = result; out.rows = rows;

  if (outDir === '--measure') return;
  // 3. Listening files: every clip at the same sounding level, the loudest peak of all of them at PEAK.
  mkdirSync(outDir, { recursive: true });
  const clips: Record<string, Float32Array[]> = {};
  let worst = 0;
  const TARGET = 1;
  for (const [key, list] of Object.entries(audio)) {
    clips[key] = list.map((a) => {
      const x = trimmed(a.samples, a.sampleRate);
      const g = TARGET / soundingRms(x, a.sampleRate);
      const y = x.map(v => v * g);
      for (const v of y) worst = Math.max(worst, Math.abs(v));
      return y;
    });
  }
  const PEAK = 0.8; // -1.9 dB: room for what a phone's player adds when it decodes a compressed copy
  const scale = PEAK / worst;
  const gap = (sec: number) => new Float32Array(Math.round(OUT_RATE * sec));
  const join2 = (parts: Float32Array[]) => { const o = new Float32Array(parts.reduce((n, p) => n + p.length, 0)); let at = 0; for (const p of parts) { o.set(p, at); at += p.length; } return o; };
  const stamp = (samples: number) => { const s = samples / OUT_RATE; return `${Math.floor(s / 60)}:${(s % 60).toFixed(1).padStart(4, '0')}`; };
  const names = { built: '1-built-today', first: '2-first-trial', second: '3-second-trial' } as const;
  const list: string[] = [];
  const save = (name: string, samples: Float32Array) => {
    const p = join(outDir, name);
    if (existsSync(p)) throw new Error(`refusing to overwrite ${p}`);
    writeWav(p, samples, OUT_RATE);
  };
  for (const [key, name] of Object.entries(names)) {
    const parts: Float32Array[] = [gap(0.5)];
    let at = parts[0].length;
    list.push(`${name}.wav`);
    clips[key].forEach((c, i) => { list.push(`  ${stamp(at)}  ${WORDS[i].toLowerCase()}`); const g = gap(0.7); parts.push(c.map(v => v * scale), g); at += c.length + g.length; });
    list.push('');
    save(`${name}.wav`, join2(parts));
  }
  const parts: Float32Array[] = [gap(0.5)];
  let at = parts[0].length;
  list.push('0-all-three-per-word.wav   each word: built today, first trial, second trial');
  WORDS.forEach((w, i) => {
    const times: string[] = [];
    (['built', 'first', 'second'] as const).forEach((key, j) => {
      const c = clips[key][i].map(v => v * scale), g = gap(j === 2 ? 1.4 : 0.45);
      times.push(stamp(at)); parts.push(c, g); at += c.length + g.length;
    });
    list.push(`  ${w.toLowerCase().padEnd(9)} built ${times[0]}   first ${times[1]}   second ${times[2]}`);
  });
  save('0-all-three-per-word.wav', join2(parts));
  writeFileSync(join(outDir, 'word-list.txt'), list.join('\n') + '\n');
  out.listening = { soundingLevel: TARGET * scale, peak: PEAK };
  if (jsonPath) writeFileSync(jsonPath, JSON.stringify(out, null, 1));
}

function printFrames(raw: RawFrame[], first: TMS5220Frame[], second: TMS5220Frame[], s: EncoderSettings): void {
  const show = (f: TMS5220Frame | undefined) => f ? `${f.energy === 0 ? 'silent ' : f.unvoiced ? 'noise  ' : 'voiced '} e${String(f.energy).padStart(2)} p${String(f.pitch).padStart(2)} k ${f.k.slice(0, f.unvoiced ? 4 : 10).map(v => String(v).padStart(2)).join(' ')}` : '';
  console.log('raw frames (all):');
  raw.forEach((f, i) => console.log(String(i).padStart(3), `periodicity ${f.periodicity.toFixed(2)} lag ${String(f.lag).padStart(3)} level ${energyValue(f, s, tables).toFixed(3)} k1 ${f.unvoiced.k[0].toFixed(2)} k2 ${f.unvoiced.k[1].toFixed(2)}`));
  console.log('first trial | second trial (both trimmed):');
  for (let i = 0; i < Math.max(first.length, second.length); i++) console.log(String(i).padStart(3), show(first[i]).padEnd(52), '|', show(second[i]));
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) main().catch(e => { console.error(e); process.exit(1); });

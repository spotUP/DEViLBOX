/**
 * textPathAudit.ts — follow typed text to chip frames the way the Speak & Spell
 * synth does (TMS5220Synth.speakTextHybrid), and score the result.
 *
 * Per word it prints the path taken (imported recording / ROM word / synthesis),
 * the eSpeak IPA, the phoneme tokens, which tokens came from mined runs and
 * which from the static table, and the frame line. With --score it also rebuilds
 * every ROM vocabulary word from text with that word held out of the mining set
 * and measures the distance to the real recording (same oracle as
 * holdoutReconstruction.ts, but through the app's own G2P: eSpeak, not SAM).
 *
 * Usage:
 *   npx tsx tools/tms5220-audit/textPathAudit.ts                 fixed word + sentence set
 *   npx tsx tools/tms5220-audit/textPathAudit.ts "I AM A ROBOT"  one text
 *   npx tsx tools/tms5220-audit/textPathAudit.ts --score         held-out score, eSpeak and SAM
 *   npx tsx tools/tms5220-audit/textPathAudit.ts --g2p           symbols the IPA mapping loses, over a dictionary sample
 *   npx tsx tools/tms5220-audit/textPathAudit.ts --wav <dir> <tag> [text...]   render the 8 sentences, or the given texts
 */
import { readFileSync, mkdirSync, existsSync } from 'fs';
import { join, dirname } from 'path';
import { fileURLToPath } from 'url';
import { parseVSMDirectory, type VSMWord } from '../../src/engine/speech/VSMROMParser';
import { textToPhonemes, parsePhonemeString, splitSpeechSegments, isQuestion, preprocessText, type PhonemeToken } from '../../src/engine/speech/Reciter';
import { parseEspeakIPA } from '../../src/engine/speech/EspeakNG';
import { samToTMS5220, type TMS5220Frame } from '../../src/engine/speech/tms5220PhonemeMap';
import { buildCompletePhonemeLibrary, buildFramesFromROMLibrary, lpcToTMS5220Frames, MIN_MINED_RUN_FRAMES } from '../../src/engine/speech/ROMPhonemeExtractor';
import { dtwFrameDistance, resolveRepeatFrames, trimSilence, getPhonemeClass } from '../../src/engine/speech/ROMWordAligner';
import { buildRomWordIndex, lookupRomWord } from '../../src/engine/speech/romWordLookup';
import { buildWordPitchOffsets, offsetFramesPitch, applyPitchContour, WORD_DECLINATION, VOICE_BASELINE_PITCH } from '../../src/engine/speech/sentenceProsody';
import { packFrameBuffer } from '../../src/engine/speech/tms5220FrameBuffer';
import { IMPORTED_RECORDINGS } from '../../src/generated/tms5220Recordings';
import { renderFrameBuffer, writeWav } from './renderWord';

const HERE = dirname(fileURLToPath(import.meta.url));
const ROOT = join(HERE, '../..');
const ROMS = join(ROOT, 'public/roms/snspell');

export const AUDIT_WORDS = [
  'STOP', 'SPEAK', 'STREET', 'CATS', 'HAND', 'ROBOT', 'HEART', 'SOUL', 'MACHINE', 'DREAM',
  'FEEL', 'NOTHING', 'VOICE', 'JUDGE', 'CHURCH', 'SHIP', 'THINK', 'THIS', 'MEASURE', 'ZERO',
  'YELLOW', 'WATER', 'PLAY', 'BIG', 'DOG', 'GOOD', 'KING', 'PAPER', 'TIME', 'BOY',
  'HOUSE', 'COLD', 'LOVE', 'FIVE', 'SEVENTEEN', 'FORTY', 'MOTHER', 'ALONE', 'ELECTRIC', 'HUMAN',
  'COMPUTER', 'SPELL', '42', '1984',
];
export const AUDIT_SENTENCES = [
  'I am a robot.',
  'I have no heart.',
  'Do you have a soul?',
  'I can not feel anything.',
  'The quick brown fox jumps over the lazy dog.',
  'She sells sea shells.',
  'Please spell the word.',
  'We are alone in the dark, 1984.',
];

function loadWords(): VSMWord[] {
  return parseVSMDirectory(new Uint8Array(Buffer.concat([
    readFileSync(join(ROMS, 'tmc0351n2l.vsm')),
    readFileSync(join(ROMS, 'tmc0352n2l.vsm')),
  ])));
}

// eSpeak from node_modules, as espeakBundle.test.ts loads it.
let espeak: { worker: { set_voice(v: string): void; convert_to_phonemes(t: string, ipa: boolean): unknown }; heap: () => Uint8Array } | null = null;
async function initEspeak(): Promise<void> {
  const modPath = join(ROOT, 'node_modules/@echogarden/espeak-ng-emscripten/espeak-ng.js');
  const { default: EspeakModule } = await import(modPath);
  const mod = await EspeakModule();
  const worker = new mod.eSpeakNGWorker();
  worker.set_voice('en-us');
  espeak = { worker, heap: () => mod.HEAPU8 as Uint8Array };
}
function espeakIPA(text: string): string {
  const result = espeak!.worker.convert_to_phonemes(text, true) as { ptr: number } | number;
  const ptr = typeof result === 'object' ? result.ptr : result;
  const heap = espeak!.heap();
  let end = ptr;
  while (end < heap.length && heap[end] !== 0) end++;
  return new TextDecoder().decode(heap.slice(ptr, end));
}

/** The app's default word converter (Reciter.defaultWordConverter), eSpeak arm. */
function espeakTokens(word: string): { ipa: string; tokens: PhonemeToken[]; dropped: string[] } {
  const ipa = espeakIPA(preprocessText(word));
  const dropped: string[] = [];
  const warn = console.warn;
  const log = console.log;
  console.warn = (m: unknown) => { dropped.push(String(m).replace(/^.*symbol "(.*)".*$/, '$1')); };
  console.log = () => {};
  const tokens = parseEspeakIPA(ipa);
  console.warn = warn;
  console.log = log;
  return { ipa, tokens, dropped };
}
function samTokens(word: string): PhonemeToken[] {
  const p = textToPhonemes(word);
  return p ? parsePhonemeString(p) : [];
}

function frameLine(frames: TMS5220Frame[]): string {
  // one char pair per 25 ms: energy hex + v(oiced)/u(nvoiced)/_ (silence)
  return frames.map(f => f.energy <= 0 ? '__' : f.energy.toString(16) + (f.unvoiced || f.pitch === 0 ? 'u' : 'v')).join(' ');
}

interface WordResult { word: string; path: string; frames: TMS5220Frame[]; gapMs: number }

function buildWord(
  word: string, pitchOffset: number,
  romIndex: Map<string, number>, romWords: VSMWord[], library: Map<string, TMS5220Frame[]>, verbose: boolean,
): WordResult | null {
  const recording = IMPORTED_RECORDINGS.find(r => r.word === word.trim().toUpperCase());
  if (recording) {
    if (verbose) console.log(`  ${word}: imported recording, ${recording.frames.length} frames`);
    return { word, path: 'recording', frames: offsetFramesPitch(recording.frames, pitchOffset), gapMs: 120 };
  }
  const romIdx = lookupRomWord(romIndex, word);
  if (romIdx >= 0) {
    const frames = lpcToTMS5220Frames(resolveRepeatFrames(romWords[romIdx].frames), true);
    if (verbose) console.log(`  ${word}: ROM word "${romWords[romIdx].name}", ${frames.length} frames`);
    return { word, path: 'rom', frames, gapMs: 120 };
  }
  const { ipa, tokens, dropped } = espeakTokens(word);
  if (tokens.length === 0) { if (verbose) console.log(`  ${word}: NO TOKENS (ipa "${ipa}")`); return null; }
  const frames = applyPitchContour(buildFramesFromROMLibrary(tokens, library, samToTMS5220), {
    baseOffset: pitchOffset, declination: WORD_DECLINATION, finalAdjust: 0, baseline: VOICE_BASELINE_PITCH,
  });
  if (verbose) {
    const src = tokens.map(t => {
      const run = library.get(t.code);
      const mined = run && run.length >= MIN_MINED_RUN_FRAMES;
      return `${t.code}${t.stress}${t.code === ' ' ? '' : mined ? `(m${run!.length})` : '(s)'}`;
    }).join(' ');
    const voiced = frames.filter(f => f.pitch > 0 && !f.unvoiced && f.energy > 0).map(f => f.pitch);
    console.log(`  ${word}: synth  ipa "${ipa}"${dropped.length ? `  DROPPED ${JSON.stringify(dropped)}` : ''}`);
    console.log(`    tokens ${src}`);
    console.log(`    sam    ${samTokens(word).map(t => t.code).join(' ')}`);
    console.log(`    ${frames.length} frames (${frames.length * 25} ms), pitch ${Math.min(...voiced)}..${Math.max(...voiced)}`);
    console.log(`    ${frameLine(frames)}`);
  }
  return { word, path: 'synth', frames, gapMs: 90 };
}

function buildUtterance(text: string, romIndex: Map<string, number>, romWords: VSMWord[], library: Map<string, TMS5220Frame[]>, verbose: boolean): WordResult[] {
  const words = splitSpeechSegments(text);
  const offsets = buildWordPitchOffsets(words.length, isQuestion(text));
  if (verbose) console.log(`"${text}"`);
  return words.map((w, i) => buildWord(w, offsets[i], romIndex, romWords, library, verbose)).filter((r): r is WordResult => r !== null);
}

/** Render the word chain as the synth plays it: one buffer per word, then the chain gap. */
async function renderUtterance(results: WordResult[], outPath: string): Promise<void> {
  const parts: Float32Array[] = [];
  let rate = 0;
  for (const r of results) {
    const packed = packFrameBuffer(r.frames);
    const seconds = (packed.numFrames * 25 + 50 + r.gapMs) / 1000;
    const { samples, sampleRate } = await renderFrameBuffer(packed, seconds);
    rate = sampleRate;
    parts.push(samples);
  }
  const out = new Float32Array(parts.reduce((s, p) => s + p.length, 0));
  let o = 0;
  for (const p of parts) { out.set(p, o); o += p.length; }
  writeWav(outPath, out, rate);
}

const voicedOf = (fr: TMS5220Frame[]) => fr.filter(f => f.energy > 0 && f.pitch > 0 && !f.unvoiced);
const med = (v: number[]) => v.length ? [...v].sort((a, b) => a - b)[Math.floor(v.length / 2)] : NaN;
const mean = (v: number[]) => v.reduce((s, x) => s + x, 0) / Math.max(1, v.length);
/** Energy of the last n frames, oldest first, padded with -1 at the front. */
const tail = (fr: TMS5220Frame[], n = 4) => Array.from({ length: n }, (_, i) => fr[fr.length - n + i]?.energy ?? -1);

/** Symbols parseEspeakIPA loses without a warning: the part after the first match. */
function g2pLosses(): void {
  const dict = readFileSync('/usr/share/dict/words', 'utf8').split('\n').filter(w => /^[a-z]{2,12}$/.test(w));
  const lost = new Map<string, string[]>();
  let n = 0;
  for (let i = 0; i < dict.length; i += 60) {
    const word = dict[i];
    n++;
    const { ipa, tokens, dropped } = espeakTokens(word);
    const units = ipa.split(/[ _]/).map(u => u.replace(/[ˈˌ]/g, '')).filter(u => u && u !== 'ː');
    // Every unit must yield at least one token; a unit of 2+ symbols that yields one token lost its tail.
    const sounding = tokens.filter(t => t.code !== ' ').length;
    for (const d of dropped) (lost.get(d) ?? lost.set(d, []).get(d)!).push(word);
    if (sounding < units.length) (lost.get('(count)') ?? lost.set('(count)', []).get('(count)')!).push(`${word}:${ipa}`);
  }
  console.log(`G2P ${n} dictionary words`);
  for (const [sym, words] of [...lost].sort((a, b) => b[1].length - a[1].length)) {
    console.log(`  lost ${JSON.stringify(sym)} in ${words.length}: ${words.slice(0, 6).join(', ')}`);
  }
}

/**
 * Frame structure of a word set, for the question "what makes a built word less clear
 * than a recorded one": share and level of noise frames, closures, how far the
 * spectrum (K1, K2 index) moves from frame to frame, and how often it does not move.
 */
interface Structure { frames: number; unvoiced: number; unvoicedEnergy: number; voiced: number; voicedEnergy: number; silent: number; pairs: number; move: number; jumps: number; held: number; noiseRuns: number; words: number }
const newStructure = (): Structure => ({ frames: 0, unvoiced: 0, unvoicedEnergy: 0, voiced: 0, voicedEnergy: 0, silent: 0, pairs: 0, move: 0, jumps: 0, held: 0, noiseRuns: 0, words: 0 });
function addStructure(s: Structure, fr: TMS5220Frame[]): void {
  s.words++;
  const noisy = (f?: TMS5220Frame) => !!f && f.energy > 0 && (f.unvoiced || f.pitch === 0);
  for (let i = 0; i < fr.length; i++) {
    const f = fr[i];
    s.frames++;
    if (noisy(f) && !noisy(fr[i - 1])) s.noiseRuns++;
    if (f.energy <= 0) { s.silent++; continue; }
    if (f.unvoiced || f.pitch === 0) { s.unvoiced++; s.unvoicedEnergy += f.energy; continue; }
    s.voiced++; s.voicedEnergy += f.energy;
    const p = fr[i - 1];
    if (!p || p.energy <= 0 || p.unvoiced || p.pitch === 0) continue;
    const d = Math.abs(f.k[0] - p.k[0]) + Math.abs(f.k[1] - p.k[1]);
    s.pairs++; s.move += d;
    if (d >= 8) s.jumps++;
    if (f.k.every((v, j) => v === p.k[j])) s.held++;
  }
}
const structureLine = (s: Structure): string =>
  `frames per word ${(s.frames / s.words).toFixed(1)} | noise runs per word ${(s.noiseRuns / s.words).toFixed(2)}, ${(s.unvoiced / Math.max(1, s.noiseRuns)).toFixed(2)} frames each | noise frames ${(100 * s.unvoiced / s.frames).toFixed(1)}% at energy ${(s.unvoicedEnergy / Math.max(1, s.unvoiced)).toFixed(1)} | voiced energy ${(s.voicedEnergy / Math.max(1, s.voiced)).toFixed(1)} | silent ${(100 * s.silent / s.frames).toFixed(1)}% | K1+K2 move per voiced frame ${(s.move / Math.max(1, s.pairs)).toFixed(2)}, jumps of 8+ ${(100 * s.jumps / Math.max(1, s.pairs)).toFixed(1)}%, spectrum held ${(100 * s.held / Math.max(1, s.pairs)).toFixed(1)}%`;

function score(romWords: VSMWord[]): void {
  const vocab = romWords.map((w, index) => ({ w, index }))
    .filter(({ w }) => /^[A-Z']{2,}$/.test(w.name) && w.frames.length >= 6);
  let eSum = 0, sSum = 0, n = 0, lenRatio = 0;
  const rows: Array<{ word: string; e: number; s: number; ratio: number; ipa: string; noise: string }> = [];
  const pitchReal: number[] = [], pitchSynth: number[] = [], enReal: number[] = [], enSynth: number[] = [];
  const tails: Record<string, { real: number[][]; synth: number[][] }> = {};
  const structReal = newStructure(), structSynth = newStructure();
  for (const { w, index } of vocab) {
    const target = lpcToTMS5220Frames(trimSilence(resolveRepeatFrames(w.frames)), true);
    if (target.length < 4) continue;
    const { library } = buildCompletePhonemeLibrary(romWords.filter((_, i) => i !== index));
    const { ipa, tokens } = espeakTokens(w.name.toLowerCase());
    const sam = samTokens(w.name);
    if (tokens.length === 0 || sam.length === 0) continue;
    // As the app speaks one word: build, then the word contour.
    const ef = applyPitchContour(buildFramesFromROMLibrary(tokens, library, samToTMS5220),
      { baseOffset: 0, declination: WORD_DECLINATION, finalAdjust: 0, baseline: VOICE_BASELINE_PITCH });
    const sf = buildFramesFromROMLibrary(sam, library, samToTMS5220);
    const e = dtwFrameDistance(ef, target), s = dtwFrameDistance(sf, target);
    if (!isFinite(e) || !isFinite(s)) continue;
    eSum += e; sSum += s; n++; lenRatio += ef.length / target.length;
    const runsOf = (fr: TMS5220Frame[]) => { const one = newStructure(); addStructure(one, fr); return one.noiseRuns; };
    rows.push({ word: w.name, e, s, ratio: ef.length / target.length, ipa, noise: `${runsOf(target)}/${runsOf(ef)}` });
    pitchReal.push(med(voicedOf(target).map(f => f.pitch))); pitchSynth.push(med(voicedOf(ef).map(f => f.pitch)));
    enReal.push(mean(voicedOf(target).map(f => f.energy))); enSynth.push(mean(voicedOf(ef).map(f => f.energy)));
    addStructure(structReal, target); addStructure(structSynth, ef);
    const cls = getPhonemeClass(tokens[tokens.length - 1].code);
    const t = (tails[cls] ??= { real: [], synth: [] });
    t.real.push(tail(target)); t.synth.push(tail(ef));
  }
  rows.sort((a, b) => b.e - a.e);
  for (const r of rows) console.log(`${r.word.padEnd(12)} espeak ${r.e.toFixed(4)}  sam ${r.s.toFixed(4)}  length x${r.ratio.toFixed(2)}  noise runs recording/built ${r.noise}  ${r.ipa}`);
  const spread = (v: number[]) => { const f = v.filter(x => !isNaN(x)).sort((a, b) => a - b); return `median ${f[f.length >> 1]} range ${f[Math.floor(f.length * 0.1)]}..${f[Math.floor(f.length * 0.9)]}`; };
  console.log(`\nSCORE ${n} held-out words: espeak mean ${(eSum / n).toFixed(4)}, sam mean ${(sSum / n).toFixed(4)}, synth/recording length ${(lenRatio / n).toFixed(2)}`);
  console.log(`PITCH word median index (10%..90% of words): recording ${spread(pitchReal)} | synth ${spread(pitchSynth)}`);
  console.log(`ENERGY mean voiced index: recording ${mean(enReal.filter(x => !isNaN(x))).toFixed(2)} | synth ${mean(enSynth.filter(x => !isNaN(x))).toFixed(2)}`);
  console.log(`STRUCTURE recording: ${structureLine(structReal)}`);
  console.log(`STRUCTURE synth:     ${structureLine(structSynth)}`);
  for (const [cls, t] of Object.entries(tails)) {
    const col = (rowsE: number[][]) => [0, 1, 2, 3].map(i => mean(rowsE.map(r => r[i])).toFixed(1)).join(' ');
    console.log(`TAIL last 4 frame energies, words ending in ${cls} (${t.real.length}): recording ${col(t.real)} | synth ${col(t.synth)}`);
  }
}

async function main(): Promise<void> {
  await initEspeak();
  const romWords = loadWords();
  const args = process.argv.slice(2);
  if (args[0] === '--score') { score(romWords); return; }
  if (args[0] === '--g2p') { g2pLosses(); return; }

  const romIndex = buildRomWordIndex(romWords);
  const { library } = buildCompletePhonemeLibrary(romWords);

  if (args[0] === '--wav') {
    const dir = args[1], tag = args[2] ?? 'render';
    mkdirSync(dir, { recursive: true });
    // Texts after the tag replace the 8 sentences (file name = the text).
    const own = args.slice(3);
    const list = own.length > 0 ? own : AUDIT_SENTENCES;
    for (let i = 0; i < list.length; i++) {
      const out = join(dir, `${own.length > 0 ? list[i] : String(i + 1).padStart(2, '0')} ${tag}.wav`);
      if (existsSync(out)) throw new Error(`refusing to overwrite ${out}`);
      const utterance = buildUtterance(list[i], romIndex, romWords, library, false);
      await renderUtterance(utterance, out);
      console.log('wrote', out, utterance.map(r => `${r.path}: ${frameLine(r.frames)}`).join(' | '));
    }
    return;
  }

  const texts = args.length > 0 ? [args.join(' ')] : [...AUDIT_WORDS, ...AUDIT_SENTENCES];
  const paths: Record<string, number> = {};
  const classMs: Record<string, number[]> = {};
  for (const text of texts) {
    for (const r of buildUtterance(text, romIndex, romWords, library, true)) paths[r.path] = (paths[r.path] ?? 0) + 1;
  }
  console.log('\nPATHS', JSON.stringify(paths));
  // Library table: what each code is, at synthesis tempo.
  for (const [code, run] of library) {
    const cls = getPhonemeClass(code);
    (classMs[cls] ??= []).push(run.length * 25);
    console.log(`LIB ${code.padEnd(3)} ${cls.padEnd(10)} ${String(run.length).padStart(2)}f  ${frameLine(run)}`);
  }
}

main().catch(e => { console.error(e); process.exit(1); });

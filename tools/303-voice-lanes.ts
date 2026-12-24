/**
 * Voice and scratch lanes of a 303 demo song: recordings of the pack
 * public/data/samples/packs/scratch-originals (or "<pack>/<file>"), trimmed and carried inside the
 * song as Sampler instruments, placed by hand in the spec ("voices").
 * A Sampler note of a song plays through the libopenmpt module
 * (OpenMPTEditBridge.writeSamplerSlot), so the cells use XM commands:
 * 9xx sample offset, ECx cut, E9x retrigger, 2xx slide down, the volume column as the crossfader.
 * A cell carries one command (the play-time module is an XM).
 * The sound is the instrument's effect chain; equal chains share one output in the song
 * (groupInstrumentEffects), and a song has 16 outputs, so the sounds are few and named.
 */
import { readFileSync } from 'node:fs';
import path from 'node:path';
import type { EffectConfig, InstrumentConfig } from '../src/types/instrument';
import type { TrackerCell } from '../src/types/tracker';
import { instrumentFxDefs, instrumentFxParamId } from '../src/engine/automation/InstrumentFxAutomationParams';
import { normalizeMasterFx } from '../src/engine/automation/MasterFxAutomationParams';

const PACKS = path.resolve(import.meta.dirname, '../public/data/samples/packs');
const PACK = path.join(PACKS, 'scratch-originals');
const ROWS = 64;
const NOTE_C4 = 49; // the sample at its own pitch (baseNote C4)
export const VOICE_RATE = 22050;
/** Peak every trimmed sample is written at, dBFS; the instrument volume sets the level from there. */
export const VOICE_PEAK_DB = -1;

/** One effect chain each: see CHAINS. */
export type Sound = 'room' | 'dub' | 'phone' | 'hall' | 'dark' | 'ring' | 'phaser' | 'wah' | 'low' | 'mid' | 'throw' | 'wash' | 'flange' | 'chop' | 'radio';
export interface VoiceSample {
  /** Instrument name: the pack file's own name. */
  name: string;
  /** File in the pack. */
  file: string;
  /** The word or pair of words this piece holds, for a recording with several words (planFaults): one instrument per piece. */
  word?: string;
  /** Part of the recording that is kept, in milliseconds. */
  from: number;
  to: number;
  /** The kept part is written backwards (the module writer does not read sample.reverse). */
  reverse?: boolean;
  sound: Sound;
  /** Instrument volume in dB. */
  volume: number;
  /**
   * Effect knobs that move through the song: "<effect type>.<knob>" ("Filter:2.frequency" = the second Filter of the chain),
   * each a list of [bar from 1, value in the knob's own unit]: straight lines between, held before the first and after the last.
   * A sample with lanes has an output of its own in the song (groupInstrumentEffects), so it counts as one more effect chain.
   */
  lanes?: Record<string, Array<[number, number]>>;
}
export interface VoiceHit {
  /** [bar from 1, step 0-15]. */
  at: [number, number];
  /** Sample name; none = a volume cell only (the crossfader). */
  play?: string;
  /** Volume column 0-64. */
  vol?: number;
  /** Semitones from the recording's own pitch. Scratch sounds only: a word of the vocal packs keeps its own pitch (planFaults). */
  pitch?: number;
  /** 9xx: start this many 256-sample blocks into the sample. */
  offset?: number;
  /** ECx: cut after this many ticks (a row is 6). */
  cut?: number;
  /** Any other XM command as [effect, parameter]: [0xE, 0x93] retriggers every 3 ticks, [2, 0x10] slides the pitch down. */
  fx?: [number, number];
}
export interface VoiceSpec {
  /** Guide section 11: which vocal personality the song has (documentation; the tests read it). */
  profile?: string;
  /** Pack file of the main hook: the one voice that returns at a fixed step and bar interval. */
  hook?: string;
  /** The 303 makes room: its volume knob is multiplied by this (0 to 1) while a whole hook plays. */
  room?: number;
  /** Call and answer: every plain start of `call` (pack file; its first piece) has `answer` (pack file) exactly `rows` rows later. The first pair's call is the hook. */
  answers?: Array<{ call: string; answer: string; rows: number }>;
  samples: VoiceSample[];
  lanes: Record<string, VoiceHit[]>;
}

/** Passed by the owner's ear on 2026-12-23, before the plan rules of 2026-12-24 (planFaults): built as they are, never held to them. */
export const PASSED_BEFORE_PLAN_RULES = ['Rob Threezy - Chicago On Acid (Voices)', 'Armando - Downfall (Voices)'];

/** The recording (a scratch-originals file, or "<pack>/<file>") as mono at half its rate (the pack is 44.1 kHz PCM, 16 or 24 bit). */
export function packSample(file: string): Float32Array {
  const b = readFileSync(file.includes('/') ? path.join(PACKS, file) : path.join(PACK, file));
  let at = 12, channels = 2, bytes = 3, rate = 44100;
  while (b.toString('latin1', at, at + 4) !== 'data') {
    if (b.toString('latin1', at, at + 4) === 'fmt ') { channels = b.readUInt16LE(at + 10); rate = b.readUInt32LE(at + 12); bytes = b.readUInt16LE(at + 22) / 8; }
    at += 8 + b.readUInt32LE(at + 4) + (b.readUInt32LE(at + 4) & 1);
  }
  if (rate !== VOICE_RATE * 2 || (bytes !== 2 && bytes !== 3)) throw new Error(`${file}: ${rate} Hz ${bytes * 8} bit is no pack format this reader knows`);
  const frames = Math.floor(Math.min(b.readUInt32LE(at + 4), b.length - at - 8) / (bytes * channels));
  const mono = new Float32Array(frames);
  for (let i = 0, p = at + 8; i < frames; i++) {
    let sum = 0;
    for (let c = 0; c < channels; c++, p += bytes) sum += bytes === 3 ? b.readIntLE(p, 3) / 8388608 : b.readInt16LE(p) / 32768;
    mono[i] = sum / channels;
  }
  // Two one-pole low-passes at 8 kHz, then every second sample. shortcut: weak anti-alias filter, a windowed sinc if the grit is too much.
  const k = 1 - Math.exp(-2 * Math.PI * 8000 / rate);
  let a = 0, c = 0;
  const half = new Float32Array(frames >> 1);
  for (let i = 0; i < frames; i++) { a += k * (mono[i] - a); c += k * (a - c); if (i & 1) half[i >> 1] = c; }
  return half;
}

/** The kept part of a recording: 3 ms in, 10 ms out, peak at VOICE_PEAK_DB. */
export function trimmedSample(sample: VoiceSample): Float32Array {
  const all = packSample(sample.file);
  const out = all.slice(Math.round(sample.from * VOICE_RATE / 1000), Math.round(sample.to * VOICE_RATE / 1000));
  const fadeIn = Math.round(0.003 * VOICE_RATE), fadeOut = Math.round(0.01 * VOICE_RATE);
  const peak = out.reduce((m, v) => Math.max(m, Math.abs(v)), 0) || 1;
  const gain = Math.pow(10, VOICE_PEAK_DB / 20) / peak;
  if (sample.reverse) out.reverse();
  return out.map((v, i) => v * gain * Math.min(1, i / fadeIn, (out.length - 1 - i) / fadeOut));
}

function wavDataUrl(data: Float32Array): string {
  const b = Buffer.alloc(44 + data.length * 2);
  b.write('RIFF', 0, 'latin1'); b.writeUInt32LE(36 + data.length * 2, 4); b.write('WAVEfmt ', 8, 'latin1');
  b.writeUInt32LE(16, 16); b.writeUInt16LE(1, 20); b.writeUInt16LE(1, 22); b.writeUInt32LE(VOICE_RATE, 24); b.writeUInt32LE(VOICE_RATE * 2, 28);
  b.writeUInt16LE(2, 32); b.writeUInt16LE(16, 34); b.write('data', 36, 'latin1'); b.writeUInt32LE(data.length * 2, 40);
  data.forEach((v, i) => b.writeInt16LE(Math.round(Math.max(-1, Math.min(1, v)) * 32767), 44 + i * 2));
  return `data:audio/wav;base64,${b.toString('base64')}`;
}

type Step = [type: string, wet: number, parameters: Record<string, number | string>];
const pass = (type: 'highpass' | 'lowpass' | 'bandpass', frequency: number, Q = 1): Step => ['Filter', 100, { type, frequency, rolloff: -12, Q, gain: 0 }];
const tape = (drive: number): Step => ['TapeSaturation', 100, { drive, tone: 9000 }];
const room = (decay: number, wet: number): Step => ['Reverb', wet, { decay, preDelay: 0.02 }];
/** Echo time in beats, written in seconds: a tempo-synced time only follows the song on a rebuild. */
const echo = (beats: number, feedback: number, wet: number) => (bpm: number): Step => ['FeedbackDelay', wet, { time: Math.round(beats * 60000 / bpm) / 1000, feedback }];
/** The sounds. None has lows under the 303; `phone` has no tail, so a cut after it is silence. */
const CHAINS: Record<Sound, Array<Step | ((bpm: number) => Step)>> = {
  // Close: a sixteenth slap and a small room.
  room: [pass('highpass', 300), tape(35), echo(0.25, 0.2, 18), room(1.4, 22)],
  // Dub echo, dotted eighth: the repeats fall between the kicks and darken into the gaps.
  dub: [pass('highpass', 350), tape(45), echo(0.75, 0.62, 55), pass('lowpass', 3500), room(2.5, 25)],
  // Telephone band, driven.
  phone: [pass('highpass', 600), ['Distortion', 100, { drive: 0.4, oversample: '2x' }], pass('bandpass', 1800, 1.2)],
  // Long dark reverb throw.
  hall: [pass('highpass', 400), tape(30), room(4, 50), pass('lowpass', 2800, 0.7)],
  // Dark: closed to 1.1 kHz, a dotted-eighth echo that sinks into a long room.
  dark: [pass('highpass', 200), pass('lowpass', 1100, 1.5), tape(40), echo(0.75, 0.5, 40), room(3, 35)],
  // Frequency shift (the nearest thing to ring modulation among the effects): inharmonic, robot.
  ring: [pass('highpass', 300), ['FrequencyShifter', 85, { frequency: 180 }], tape(50), echo(0.5, 0.3, 25)],
  // Scratches: a slow deep phaser.
  phaser: [pass('highpass', 220), tape(40), ['Phaser', 80, { frequency: 0.3, octaves: 4, baseFrequency: 400, Q: 8 }], room(1, 15)],
  // A low-pass that sweeps by itself once a bar, into an eighth echo.
  wah: [pass('highpass', 250), ['AutoFilter', 100, { frequency: 0.5, baseFrequency: 300, octaves: 4, filterType: 'lowpass' }], echo(0.5, 0.45, 35)],
  // Two closed steps of a filter opening; `room` is the open one.
  low: [pass('lowpass', 500, 3), tape(30), room(1.4, 22)],
  mid: [pass('lowpass', 1500, 3), tape(30), room(1.4, 22)],
  // Added 2026-12-23 (owner: "the samples needs much more effects ... most are dry"). New sounds only: a change to one above changes every song that uses it.
  // Echo throw: loud dotted-eighth repeats that outlast the word.
  throw: [pass('highpass', 300), tape(40), echo(0.75, 0.68, 70), room(2, 30)],
  // Reverb throw: the word disappears into a long bright room.
  wash: [pass('highpass', 350), tape(30), room(6, 80), pass('lowpass', 4500, 0.7)],
  // Flanger-like: a slow deep chorus with a short delay, into an eighth echo.
  flange: [pass('highpass', 250), tape(40), ['Chorus', 85, { frequency: 0.35, delayTime: 2.5, depth: 0.9 }], echo(0.5, 0.35, 30)],
  // Gate: a deep tremolo at the sixteenth, into a dotted-eighth echo.
  chop: [pass('highpass', 300), tape(40), (bpm) => ['Tremolo', 100, { frequency: Math.round(100 * bpm / 15) / 100, depth: 0.85 }], echo(0.75, 0.45, 35)],
  // `phone` with a tail: the telephone band into a dotted-eighth echo and a room.
  radio: [pass('highpass', 600), ['Distortion', 100, { drive: 0.4, oversample: '2x' }], pass('bandpass', 1800, 1.2), echo(0.75, 0.55, 45), room(1.5, 20)],
};
/** A sound the owner hears as raw: no echo or reverb at 25 % or more, or nothing with character (echo or reverb from 35 %, a modulation from 60 %). */
export function isDry(sound: Sound, bpm: number): boolean {
  const steps = CHAINS[sound].map((step) => (typeof step === 'function' ? step(bpm) : step));
  const space = (least: number) => steps.some(([type, wet]) => (type === 'FeedbackDelay' || type === 'Reverb') && wet >= least);
  return !space(25) || !(space(35) || steps.some(([type, wet]) => ['Chorus', 'Tremolo', 'FrequencyShifter', 'AutoFilter', 'Phaser'].includes(type) && wet >= 60));
}

/** The words of a pack recording by its catalogue phrase; one entry for a scratch, a single word or a file without a record. */
function phraseWords(file: string): string[] {
  // The vocal packs name a file by its words; "Vocal 01 (1.7 s)" and "Breath 1" have none.
  if (file.includes('/')) {
    const name = path.basename(file, '.wav').replace(/^Chop - /, '');
    return /^(Vocal|Breath) \d/.test(name) ? [file] : name.toLowerCase().replace(/,/g, '').split(' ');
  }
  const records = Object.values(JSON.parse(readFileSync(path.join(PACK, 'scratch_bank_metadata.json'), 'utf8'))) as Array<{ packFile: string; literal_phrase: string; category: string }>;
  const record = records.find((r) => r.packFile === file);
  if (!record || record.category === 'PRE_RENDERED_SCRATCH') return [file];
  const words = record.literal_phrase.toLowerCase().split(/[\s.]+/);
  const alt = words.findIndex((w) => /^alt\d*$/.test(w)); // "fresh alt 4" is a take number, not words
  return alt < 0 ? words : words.slice(0, alt);
}

/** The packs of sung and spoken words. Owner, 2026-12-24, on pitched "yeah" answers: "sound weird keep the original pitch". */
const VOCAL_PACKS = ['chicago-house-vocals-female/', 'chicago-house-vocals-male/'];
const rowOf = (hit: VoiceHit) => (hit.at[0] - 1) * 16 + hit.at[1];
/** The plain starts of a pack file: its first piece, at its own pitch, not cut and not started inside. */
function plainStarts(spec: VoiceSpec, file: string): Array<{ lane: string; hit: VoiceHit }> {
  const first = Math.min(...spec.samples.filter((s) => s.file === file).map((s) => s.from));
  const names = new Set(spec.samples.filter((s) => s.file === file && s.from === first).map((s) => s.name));
  return Object.entries(spec.lanes).flatMap(([lane, hits]) => hits.filter((h) => h.play !== undefined && names.has(h.play) && h.offset === undefined && h.cut === undefined && !h.pitch).map((hit) => ({ lane, hit })));
}

/**
 * What breaks the owner's rules of 2026-12-24 (empty for a song that follows them): no raw voice or scratch, a recording with
 * several words is chopped into pieces that start on the beat grid, every call has its answer at a fixed distance, and a word
 * of the vocal packs plays at its own pitch (the answer varies by sample, rhythm, cut and offset).
 * The builder refuses a song with faults; the test of the voices songs holds the same list.
 */
export function planFaults(spec: VoiceSpec, bpm: number): string[] {
  const faults: string[] = [];
  const byName = new Map(spec.samples.map((s) => [s.name, s]));
  for (const s of spec.samples) if (isDry(s.sound, bpm)) faults.push(`${s.name}: the sound "${s.sound}" is too dry (raw sample)`);

  // Chopped: a piece holds one word or two, never the whole phrase, and the pieces of a recording do not overlap.
  for (const file of new Set(spec.samples.map((s) => s.file))) {
    const words = phraseWords(file);
    const pieces = spec.samples.filter((s) => s.file === file);
    if (words.length < 2) continue;
    for (const s of pieces) {
      const mine = (s.word ?? '').toLowerCase().split(' ').filter(Boolean);
      const at = words.findIndex((_, i) => mine.length > 0 && mine.every((w, n) => words[i + n] === w));
      if (mine.length === 0) faults.push(`${s.name}: "${words.join(' ')}" has ${words.length} words and is not chopped (no "word")`);
      else if (at < 0 || mine.length > 2 || mine.length >= words.length) faults.push(`${s.name}: "${s.word}" is no piece of one or two words of "${words.join(' ')}"`);
      else {
        // The word's attack is on the row: it starts where the recording is quiet and is up within 60 ms.
        const all = packSample(file), from = Math.round(s.from * VOICE_RATE / 1000), to = Math.round(s.to * VOICE_RATE / 1000);
        const peak = (a: number, b: number) => all.slice(Math.max(0, a), b).reduce((m, v) => Math.max(m, Math.abs(v)), 0);
        if (!s.reverse && peak(from, Math.min(to, from + 0.06 * VOICE_RATE)) < 0.5 * peak(from, to)) faults.push(`${s.name}: "${s.word}" is not up within 60 ms of its start, so it would land late on the grid`);
        if (s.from > 0 && peak(from - 0.01 * VOICE_RATE, from) > 0.5 * peak(from, to)) faults.push(`${s.name}: "${s.word}" starts at ${s.from} ms inside a sound, not at a word start`);
      }
    }
    const windows = [...new Map(pieces.map((s) => [`${s.from}-${s.to}`, s])).values()].sort((a, b) => a.from - b.from);
    windows.forEach((s, i) => { if (i > 0 && s.from < windows[i - 1].to) faults.push(`${s.name}: overlaps the piece before it`); });
  }

  // On the grid: no late start (EDx), and a word that is not a cut stutter starts on an eighth.
  for (const [lane, hits] of Object.entries(spec.lanes)) for (const h of hits) {
    const where = `lane ${lane}, bar ${h.at[0]} step ${h.at[1]}`;
    if (!Number.isInteger(h.at[0]) || !Number.isInteger(h.at[1]) || h.at[1] < 0 || h.at[1] > 15) faults.push(`${where}: not a row of the grid`);
    if (h.fx && h.fx[0] === 0xE && h.fx[1] >> 4 === 0xD) faults.push(`${where}: a late start (EDx) is off the grid`);
    // Own pitch: no note away from C-4 and no slide (1xx, 2xx, 3xx) on a word of the vocal packs. The older songs use other packs.
    if (h.play && VOCAL_PACKS.some((pack) => byName.get(h.play!)?.file.startsWith(pack)) && (h.pitch !== undefined || (h.fx !== undefined && h.fx[0] >= 1 && h.fx[0] <= 3))) faults.push(`${where}: a word of a vocal pack is moved in pitch`);
    if (h.play && byName.get(h.play)?.word && h.cut === undefined && h.at[1] % 2 === 1) faults.push(`${where}: the word "${byName.get(h.play)!.word}" starts between the eighths`);
  }

  // Call and answer.
  if (!spec.answers?.length) faults.push('no call and answer ("answers")');
  else if (spec.answers[0].call !== spec.hook) faults.push('the first call is not the hook');
  for (const pair of spec.answers ?? []) {
    const calls = plainStarts(spec, pair.call);
    const replies = Object.entries(spec.lanes).flatMap(([lane, hits]) => hits.filter((h) => h.play && byName.get(h.play)?.file === pair.answer).map((hit) => ({ lane, hit })));
    if (pair.call === pair.answer) faults.push(`${pair.call} answers itself`);
    if (calls.length < 4) faults.push(`the call ${pair.call} comes ${calls.length} times (at least 4)`);
    // What an answer is made of: the reply and the hits of its file from a beat before it to two beats after, each as sample, pitch, cut and offset.
    const made = (h: VoiceHit) => `${h.play}/${h.pitch ?? 0}/${h.cut ?? ''}/${h.offset ?? ''}`;
    const shapes = new Set<string>();
    for (const call of calls) {
      const row = rowOf(call.hit) + pair.rows;
      const reply = replies.find((r) => rowOf(r.hit) === row);
      if (call.hit.at[1] + pair.rows >= 32 || pair.rows < 1) faults.push(`the answer to ${pair.call} is not in the same bar or the next`);
      if (!reply) faults.push(`the call ${pair.call} in bar ${call.hit.at[0]} has no answer ${pair.answer} ${pair.rows} rows later`);
      else shapes.add(`${made(reply.hit)}|${replies.filter((r) => rowOf(r.hit) !== row && rowOf(r.hit) >= row - 4 && rowOf(r.hit) <= row + 8).map((r) => `${rowOf(r.hit) - row}:${made(r.hit)}`).join(',')}`);
    }
    if (calls.length >= 4 && shapes.size < 2) faults.push(`the answer to ${pair.call} never changes`);
  }
  return faults;
}

/**
 * The effect lanes of the samples (VoiceSample.lanes) as the player reads them: a 0-1 value per song row.
 * Throws on a knob the player has no lane for (instrumentFxDefs, the list holdInstrumentFxLane reads): it would ignore the curve without a word.
 */
export function voiceFxLanes(spec: VoiceSpec, instruments: readonly InstrumentConfig[]) {
  return spec.samples.flatMap((s, n) => Object.entries(s.lanes ?? {}).map(([name, points]) => {
    const [, type, nth = '1', key] = /^(\w+?)(?::(\d))?\.(\w+)$/.exec(name) ?? [];
    const effect = (instruments[n].effects ?? []).filter((e) => e.type === type)[Number(nth) - 1];
    const def = effect && instrumentFxDefs(effect).find((d) => d.key === key);
    if (!effect || !def) throw new Error(`voices: ${s.name} has no effect knob "${name}" that a lane can move`);
    if (points.length === 0 || points.some(([bar, v], i) => v < def.min || v > def.max || (i > 0 && bar <= points[i - 1][0]))) throw new Error(`voices: ${s.name}, lane "${name}": bars must rise and values stay within ${def.min} to ${def.max}`);
    const at = points.map(([bar, v]) => [(bar - 1) * 16, normalizeMasterFx(def, v)] as const);
    return {
      parameter: instrumentFxParamId(effect.id, key),
      /** The lane channel that plays the sample. */
      lane: Math.max(0, Object.values(spec.lanes).findIndex((hits) => hits.some((h) => h.play === s.name))),
      turns: at.map(([row]) => row),
      value: (row: number): number => {
        const i = at.findIndex(([r]) => r > row);
        if (i === 0) return at[0][1];
        if (i < 0) return at[at.length - 1][1];
        return at[i - 1][1] + (at[i][1] - at[i - 1][1]) * (row - at[i - 1][0]) / (at[i][0] - at[i - 1][0]);
      },
    };
  }));
}

function chain(sound: Sound, id: number, bpm: number): EffectConfig[] {
  return CHAINS[sound].map((step, n) => {
    const [type, wet, parameters] = typeof step === 'function' ? step(bpm) : step;
    return { id: `v${id}-${n + 1}`, category: 'tonejs', type, enabled: true, wet, parameters } as EffectConfig;
  });
}

/**
 * The instruments (ids from firstId) and, per pattern, the lane rows.
 * Throws when a hit names no sample, two hits share a cell, or a sample of one
 * lane still sounds when another lane starts one (never two dry sounds at once; echo and reverb tails may overlap).
 */
export function voiceLanes(spec: VoiceSpec, firstId: number, bpm: number) {
  const data = spec.samples.map(trimmedSample);
  const index = new Map(spec.samples.map((s, n) => [s.name, n]));
  if (index.size !== spec.samples.length) throw new Error('voices: two samples share a name');
  const instruments: InstrumentConfig[] = spec.samples.map((s, n) => ({
    id: firstId + n, name: s.name, type: 'sample', synthType: 'Sampler', effects: chain(s.sound, firstId + n, bpm), volume: s.volume, pan: 0,
    sample: { url: wavDataUrl(data[n]), baseNote: 'C4', detune: 0, loop: false, loopStart: 0, loopEnd: 0, sampleRate: VOICE_RATE, reverse: false, playbackRate: 1 },
  } as InstrumentConfig));
  const rowSeconds = 2.5 * 6 / bpm;
  const starts: Array<{ lane: string; row: number; end: number; hook: boolean; piece: boolean }> = [];
  const hookFrom = Math.min(...spec.samples.filter((s) => s.file === spec.hook).map((s) => s.from));
  const lanes = Object.entries(spec.lanes).map(([name, hits]) => {
    const cells = new Map<number, TrackerCell>();
    for (const hit of hits) {
      const row = (hit.at[0] - 1) * 16 + hit.at[1];
      if (cells.has(row)) throw new Error(`voices: lane ${name} has two hits at bar ${hit.at[0]} step ${hit.at[1]}`);
      const n = hit.play === undefined ? -1 : index.get(hit.play) ?? -2;
      if (n === -2) throw new Error(`voices: lane ${name} plays "${hit.play}", which is no sample of the spec`);
      const commands = [hit.offset !== undefined && [9, hit.offset], hit.cut !== undefined && [0xE, 0xC0 + hit.cut], hit.fx].filter((c): c is [number, number] => !!c);
      if (commands.length > 1) throw new Error(`voices: lane ${name}, bar ${hit.at[0]} step ${hit.at[1]} has ${commands.length} commands; a cell of the play-time module holds one`);
      const [effTyp, eff] = commands[0] ?? [0, 0];
      cells.set(row, {
        note: n < 0 ? 0 : NOTE_C4 + (hit.pitch ?? 0), instrument: n < 0 ? 0 : firstId + n, volume: hit.vol === undefined ? 0 : 0x10 + hit.vol,
        effTyp, eff, effTyp2: 0, eff2: 0,
      });
      if (n >= 0) {
        const seconds = (data[n].length - (hit.offset ?? 0) * 256) / VOICE_RATE / Math.pow(2, (hit.pitch ?? 0) / 12);
        starts.push({
          lane: name, row, end: row + Math.min(seconds, hit.cut === undefined ? Infinity : hit.cut * rowSeconds / 6) / rowSeconds,
          hook: spec.samples[n].file === spec.hook && spec.samples[n].from === hookFrom && hit.offset === undefined && hit.cut === undefined && !hit.pitch,
          piece: spec.samples[n].file === spec.hook && spec.samples[n].word !== undefined,
        });
      }
    }
    return { name, cells };
  });
  starts.sort((a, b) => a.row - b.row);
  starts.forEach((s, i) => {
    const next = starts.slice(i + 1).find((o) => o.lane !== s.lane);
    if (next && next.row < s.end) throw new Error(`voices: lane ${s.lane} still sounds at row ${next.row} (bar ${Math.floor(next.row / 16) + 1}), where ${next.lane} starts`);
  });
  // Rows where the 303 steps back: from each whole hook's first row to its last.
  // A chopped hook: through its last piece, as long as the next piece starts within 2 rows of the end of the one before.
  const hookEnd = (s: (typeof starts)[number]) => starts.filter((o) => o.lane === s.lane && o.piece && o.row > s.row).reduce((end, o) => (s.piece && o.row <= end + 2 ? Math.max(end, o.end) : end), s.end);
  const spans = spec.room === undefined ? [] : starts.filter((s) => s.hook).map((s) => [s.row, Math.ceil(hookEnd(s))] as const);
  return {
    instruments,
    fxLanes: voiceFxLanes(spec, instruments),
    /** Factor on the 303's volume knob at a song row, and the rows where it turns (a one-row ramp in and out). */
    roomAt: (row: number) => (spans.some(([from, to]) => row >= from && row < to) ? spec.room! : 1),
    roomTurns: spans.flatMap(([from, to]) => [from - 1, from, to - 1, to]),
    /** One channel's rows per lane for the pattern that starts at this song row. */
    rows: (patternIndex: number) => lanes.map(({ name, cells }) => ({
      name,
      rows: Array.from({ length: ROWS }, (_, r): TrackerCell => cells.get(patternIndex * ROWS + r) ?? { note: 0, instrument: 0, volume: 0, effTyp: 0, eff: 0, effTyp2: 0, eff2: 0 }),
    })),
  };
}

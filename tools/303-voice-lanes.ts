/**
 * Voice and scratch lanes of a 303 demo song: recordings of the pack
 * public/data/samples/packs/scratch-originals, trimmed and carried inside the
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

const PACK = path.resolve(import.meta.dirname, '../public/data/samples/packs/scratch-originals');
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
  /** Part of the recording that is kept, in milliseconds. */
  from: number;
  to: number;
  /** The kept part is written backwards (the module writer does not read sample.reverse). */
  reverse?: boolean;
  sound: Sound;
  /** Instrument volume in dB. */
  volume: number;
}
export interface VoiceHit {
  /** [bar from 1, step 0-15]. */
  at: [number, number];
  /** Sample name; none = a volume cell only (the crossfader). */
  play?: string;
  /** Volume column 0-64. */
  vol?: number;
  /** Semitones from the recording's own pitch. */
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
  samples: VoiceSample[];
  lanes: Record<string, VoiceHit[]>;
}

/** The pack recording as mono at half its rate (the pack is 44.1 kHz PCM, 16 or 24 bit). */
export function packSample(file: string): Float32Array {
  const b = readFileSync(path.join(PACK, file));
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
  const starts: Array<{ lane: string; row: number; end: number; hook: boolean }> = [];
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
          hook: spec.samples[n].file === spec.hook && hit.offset === undefined && hit.cut === undefined && !hit.pitch,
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
  const spans = spec.room === undefined ? [] : starts.filter((s) => s.hook).map((s) => [s.row, Math.ceil(s.end)] as const);
  return {
    instruments,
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

/**
 * Dub deck sounds made by the loaded song's own sound chip.
 *
 * `ChipDubSynths` is what DubBus asks for (the C64 has SIDDubSynths, every other chip FurnaceDubSynths).
 * The rest of this file is the data and the pure command builder of FurnaceDubSynths: one entry per chip,
 * turned into Furnace dispatch commands. The chip itself is Furnace's own C++ emulation in WASM. The builder
 * has no audio dependency, so chipDubSynthsWasm.test.ts renders exactly the commands the deck sends.
 */
import { DivCmd } from '@/engine/furnace-dispatch/FurnaceDispatchEngine';
import { FurnaceDispatchPlatform as P } from '@/engine/furnace-dispatch/platforms';
import { encodeFurnaceInstrument } from '@lib/export/FurnaceInstrumentEncoder';
import type { FurnaceConfig, FurnaceOperatorConfig } from '@/types/instrument';
import type { SIDSirenPreset } from './SIDDubSynths';
import { generatedPeak } from './programmeReference';
import { SILENT_PROGRAMME_PEAK } from '@/lib/dub/programmeLevel';

/** The sounds the dub deck generates. Notes are bytes, 0x60 = C-2 on every chip. */
export interface ChipDubSynths {
  readonly isReady: boolean;
  readonly output: AudioNode | null;
  readonly sirenPresetId: string;
  setSirenPreset(id: string): void;
  startSiren(baseNote?: number, range?: number, rateHz?: number): () => void;
  startOscBass(note?: number): () => void;
  startCrushBass(note?: number): () => void;
  firePing(note?: number, durationMs?: number): void;
  fireSnare(durationMs?: number): void;
  fireSubSwell(note?: number, durationMs?: number): void;
  fireRadioRiser(durationMs?: number): void;
  fireSubBooster(note?: number, durationMs?: number): void;
  fireSlam(durationMs?: number): void;
  dispose(): void;
}

/** A chip dub synth class: the siren presets belong to the class. */
export interface ChipDubSynthsClass { sirenPresets: readonly SIDSirenPreset[] }

export type HeldSound = 'siren' | 'oscBass' | 'crushBass';
export type ShotSound = 'ping' | 'snare' | 'subSwell' | 'radioRiser' | 'subBooster' | 'slam';

/** One dispatch command, `at` seconds after the sound starts. */
export interface ChipCommand { at: number; cmd: number; chan: number; v1: number; v2: number }

/** The upload calls a chip setup makes: FurnaceDispatchEngine has them, and so does the offline test. */
export interface ChipUploads {
  setInstrumentFull(index: number, data: Uint8Array, platform?: number): void;
  setAmigaInstrument(index: number, data: Uint8Array, platform?: number): void;
  setGBInstrument(index: number, data: Uint8Array, platform?: number): void;
  setWavetable(index: number, data: Uint8Array, platform?: number): void;
  setSample(index: number, data: Uint8Array, platform?: number): void;
  renderSamples(platform?: number): void;
}

/**
 * `mode` is what STD_NOISE_MODE sets: the duty (NES, Game Boy), the tone/noise mixer (AY: 0 tone, 1 noise,
 * 2 both), the noise switch (PC Engine, SNES), the noise type (Sega PSG: 1 white) or POKEY's AUDCTL.
 */
interface Patch {
  chan: number;
  ins: number;
  mode?: number;
  wave?: number;
  /** Semitones that bring this channel to concert pitch: Furnace's note numbers sit an octave off on some channels. */
  transpose?: number;
  /** Lowest note (MIDI) of a channel that cannot reach the bass: lower notes are raised by whole octaves. */
  minNote?: number;
}

export interface ChipDubFamily {
  platform: number;
  /** Loudest channel volume, and dB per step on a logarithmic chip. */
  volMax: number;
  volDb?: number;
  /** Lowest note (MIDI) the siren and bass channels reach. */
  minNote: number;
  maxNote: number;
  siren: Patch;
  oscBass: Patch;
  crushBass: Patch;
  tone: Patch;
  noise: Patch;
  /** Noise pitch, dark to bright, and how this chip moves it while it sounds. */
  noisePitch: { move: 'legato' | 'noteOn' | 'ayRegister'; low: number; high: number; snare: number };
  /** Output peak of each sound at full volume, before the deck's level gain. Measured by chipDubSynthsWasm.test.ts. */
  peaks: Record<HeldSound | ShotSound, number>;
  upload(to: ChipUploads, platform: number): void;
}

/** The programme-level entry each sound is measured against. */
const MOVE_OF: Record<HeldSound | ShotSound, string> = {
  siren: 'siren', oscBass: 'oscBass', crushBass: 'crushBass', ping: 'sonarPing', snare: 'noiseBurst',
  subSwell: 'subSwell', radioRiser: 'radioRiser', subBooster: 'subHarmonic', slam: 'springSlam',
};

/** The peak a chip sound plays at against the music, as its WebAudio sound in DubBus does. */
export function chipSoundPeak(sound: HeldSound | ShotSound): number {
  const peak = generatedPeak(MOVE_OF[sound]);
  // slamSpring plays its presence over the silent-programme peak: 0.14 was set by ear with that factor in.
  if (sound === 'slam') return peak / SILENT_PROGRAMME_PEAK;
  // startOscBass: the 18 dB resonance on a saw's fundamental (2/pi) raises the peak 5 times, then the soft clip holds it.
  if (sound === 'oscBass') return 0.4 * Math.tanh(2.5 * 5.06 * peak);
  return peak;
}

// ── Patches ─────────────────────────────────────────────────────────────────

/** 8-bit sample in the dispatch upload layout: 32-byte header, then signed PCM, looped whole. */
function amigaSample(pcm: Int8Array, centerRate: number): Uint8Array {
  const out = new Uint8Array(32 + pcm.length);
  const v = new DataView(out.buffer);
  v.setUint32(0, pcm.length, true);
  v.setInt32(4, 0, true);
  v.setInt32(8, pcm.length, true);
  v.setUint8(12, 8);
  v.setUint32(16, centerRate, true);
  v.setUint8(22, 1);
  out.set(new Uint8Array(pcm.buffer), 32);
  return out;
}

/** 16-byte waves: half the usual 32, so a high siren stays under Paula's fastest DMA rate. */
const WAVE_LEN = 16;
const wave16 = (f: (phase: number) => number): Int8Array =>
  Int8Array.from({ length: WAVE_LEN }, (_, i) => Math.round(127 * f(i / WAVE_LEN)));
const triangle = (p: number): number => (p < 0.5 ? 4 * p - 1 : 3 - 4 * p);

function noisePcm(): Int8Array {
  let s = 0x7ff1;
  return Int8Array.from({ length: 4096 }, () => {
    s = (s >> 1) ^ (s & 1 ? 0xb400 : 0);
    return (s & 0xff) - 128;
  });
}

function uploadAmiga(to: ChipUploads, p: number): void {
  const samples: Array<[Int8Array, number]> = [
    [wave16((x) => (x < 0.5 ? 1 : -1)), 4181],
    [wave16((x) => 1 - 2 * x), 4181],
    [wave16((x) => (x < 0.125 ? 1 : -1)), 4181],
    [wave16(triangle), 4181],
    [noisePcm(), 8363],
  ];
  samples.forEach(([pcm, rate], i) => {
    to.setSample(i, amigaSample(pcm, rate), p);
    to.setAmigaInstrument(i, new Uint8Array([4, i, 0, 0x02, 0]), p);
  });
  to.renderSamples(p);
}

const op = (o: Partial<FurnaceOperatorConfig>): FurnaceOperatorConfig =>
  ({ enabled: true, mult: 1, tl: 0, ar: 15, dr: 0, d2r: 0, sl: 0, rr: 9, dt: 0, sus: true, ...o });

type FmPatch = [feedback: number, modulator: Partial<FurnaceOperatorConfig>, opllPreset?: number];

const FM_PATCHES: FmPatch[] = [
  [2, { mult: 2, tl: 34 }],           // siren: square-like; a louder modulator cancels the fundamental
  [6, { mult: 1, tl: 20 }],           // osc bass: saw-like
  [7, { mult: 3, tl: 10 }],           // crush bass: hard and buzzy
  [0, { mult: 1, tl: 63 }],           // ping, subs: sine
  [7, { mult: 15, tl: 0 }],           // noise: feedback chaos on the carrier
];

const instrument = (config: Partial<FurnaceConfig>): Uint8Array => encodeFurnaceInstrument({
  chipType: 2, algorithm: 0, feedback: 0, fms: 0, ams: 0, fms2: 0, ams2: 0, ops: 2, opllPreset: 0, fixedDrums: false,
  operators: [op({}), op({})], macros: [], opMacros: [{}, {}], wavetables: [], ...config,
}, 'Dub');

const upload2op = (chipType: number, patches: FmPatch[]) => (to: ChipUploads, p: number): void =>
  patches.forEach(([feedback, modulator, opllPreset = 0], i) =>
    to.setInstrumentFull(i, instrument({ chipType, feedback, opllPreset, operators: [op(modulator), op({})] }), p));

/** Four-operator chips modulate deeper than the OPL: their own modulator levels, so the fundamental stays loudest. */
const MODULATOR_TL_4OP = [42, 40, 36, 127, 0];

/** The same patches on a four-operator chip: algorithm 4 with its second pair silent. */
const upload4op = (chipType: number) => (to: ChipUploads, p: number): void =>
  FM_PATCHES.forEach(([feedback, modulator], i) => {
    const on = { ar: 31, dt: 3 }; // Furnace's detune counts from 3
    const off = op({ enabled: false, tl: 127, ...on });
    to.setInstrumentFull(i, instrument({
      chipType, feedback, algorithm: 4, ops: 4, opMacros: [{}, {}, {}, {}],
      operators: [op({ ...on, ...modulator, tl: MODULATOR_TL_4OP[i] }), off, op(on), off],
    }), p);
  });

/** 32-step wave in the dispatch upload layout: length, highest value, then the steps, all int32. */
function wavetable(max: number, f: (phase: number) => number): Uint8Array {
  const wave = new Uint8Array(8 + 32 * 4);
  const v = new DataView(wave.buffer);
  v.setInt32(0, 32, true);
  v.setInt32(4, max, true);
  for (let i = 0; i < 32; i++) v.setInt32(8 + i * 4, Math.round((max / 2) * (1 + f(i / 32))), true);
  return wave;
}

function uploadGameBoy(to: ChipUploads, p: number): void {
  // Software envelope on (byte 4), so volume commands reach a sounding note.
  to.setGBInstrument(0, new Uint8Array([15, 0, 0, 64, 1, 0, 0, 0]), p);
  to.setWavetable(0, wavetable(15, triangle), p);
}

const WAVES: Array<(phase: number) => number> = [
  (x) => (x < 0.5 ? 1 : -1), (x) => 1 - 2 * x, (x) => (x < 0.125 ? 1 : -1), triangle,
];

const uploadPcEngine = (to: ChipUploads, p: number): void =>
  WAVES.forEach((w, i) => to.setWavetable(i, wavetable(31, w), p));

/** No noise channel: the noise is a voice whose wave is swapped for another random one on every tick. */
function uploadScc(to: ChipUploads, p: number): void {
  WAVES.forEach((w, i) => to.setWavetable(i, wavetable(255, w), p));
  const noise = noisePcm();
  const frames = 32;
  for (let n = 0; n < frames; n++) to.setWavetable(4 + n, wavetable(255, (x) => noise[(n * 32 + x * 32) * 4] / 128), p);
  to.setInstrumentFull(1, instrument({
    divInsType: 18, // DIV_INS_SCC
    macros: [{ code: 3, type: 0, data: Array.from({ length: frames }, (_, n) => 4 + n), loop: 0, release: -1, mode: 0 }],
  }), p);
}

const NO_UPLOAD = (): void => { /* the chip's own waveforms need no instrument data */ };

export const CHIP_DUB_FAMILIES: ReadonlyMap<number, ChipDubFamily> = new Map(([
  {
    platform: P.AMIGA, volMax: 64, minNote: 24, maxNote: 93,
    siren: { chan: 0, ins: 0, transpose: -12 }, oscBass: { chan: 1, ins: 1, transpose: -12 },
    crushBass: { chan: 1, ins: 2, transpose: -12 },
    tone: { chan: 2, ins: 3, transpose: -12 }, noise: { chan: 3, ins: 4 },
    noisePitch: { move: 'legato', low: 84, high: 128, snare: 120 },
    peaks: { siren: 0.264, oscBass: 0.293, crushBass: 0.461, ping: 0.225, snare: 0.245, subSwell: 0.255, radioRiser: 0.259, subBooster: 0.269, slam: 0.457 },
    upload: uploadAmiga,
  },
  {
    platform: P.OPL3, volMax: 63, volDb: 0.75, minNote: 24, maxNote: 96,
    siren: { chan: 0, ins: 0 }, oscBass: { chan: 1, ins: 1 }, crushBass: { chan: 1, ins: 2 },
    tone: { chan: 2, ins: 3 }, noise: { chan: 3, ins: 4 },
    noisePitch: { move: 'legato', low: 84, high: 132, snare: 120 },
    peaks: { siren: 0.137, oscBass: 0.167, crushBass: 0.155, ping: 0.126, snare: 0.134, subSwell: 0.131, radioRiser: 0.140, subBooster: 0.142, slam: 0.250 },
    upload: upload2op(2, FM_PATCHES),
  },
  {
    // The triangle has no volume: the ping and the subs are switched on and off, as on the console.
    platform: P.NES, volMax: 15, minNote: 33, maxNote: 96,
    siren: { chan: 0, ins: 0, mode: 2, transpose: -12 }, oscBass: { chan: 1, ins: 0, mode: 1, transpose: -12 },
    crushBass: { chan: 1, ins: 0, mode: 0, transpose: -12 },
    tone: { chan: 2, ins: 0 }, noise: { chan: 3, ins: 0, mode: 0 },
    noisePitch: { move: 'noteOn', low: 72, high: 87, snare: 82 },
    peaks: { siren: 0.203, oscBass: 0.258, crushBass: 0.276, ping: 0.365, snare: 0.348, subSwell: 0.287, radioRiser: 0.234, subBooster: 0.273, slam: 0.557 },
    upload: NO_UPLOAD,
  },
  {
    // Three voices: the noise and the tone shots share the third one.
    platform: P.AY8910, volMax: 15, volDb: 3, minNote: 24, maxNote: 96,
    siren: { chan: 0, ins: 0, mode: 0 }, oscBass: { chan: 1, ins: 0, mode: 0 }, crushBass: { chan: 1, ins: 0, mode: 2 },
    tone: { chan: 2, ins: 0, mode: 0 }, noise: { chan: 2, ins: 0, mode: 1 },
    noisePitch: { move: 'ayRegister', low: 0, high: 30, snare: 24 },
    peaks: { siren: 0.156, oscBass: 0.179, crushBass: 0.225, ping: 0.154, snare: 0.201, subSwell: 0.186, radioRiser: 0.155, subBooster: 0.188, slam: 0.251 },
    upload: NO_UPLOAD,
  },
  {
    platform: P.GB, volMax: 15, minNote: 36, maxNote: 96,
    siren: { chan: 0, ins: 0, mode: 2 }, oscBass: { chan: 1, ins: 0, mode: 1 }, crushBass: { chan: 1, ins: 0, mode: 0 },
    tone: { chan: 2, ins: 0, wave: 0, transpose: 12 }, noise: { chan: 3, ins: 0, mode: 0 },
    noisePitch: { move: 'noteOn', low: 76, high: 118, snare: 106 },
    peaks: { siren: 0.142, oscBass: 0.236, crushBass: 0.253, ping: 0.137, snare: 0.200, subSwell: 0.130, radioRiser: 0.183, subBooster: 0.130, slam: 0.265 },
    upload: uploadGameBoy,
  },
  {
    // Sega PSG: nothing below 109 Hz, so the basses and subs play an octave or more up. White noise has three pitches.
    platform: P.SMS, volMax: 15, volDb: 2, minNote: 45, maxNote: 96,
    siren: { chan: 0, ins: 0, transpose: -24 }, oscBass: { chan: 1, ins: 0, minNote: 45, transpose: -24 }, crushBass: { chan: 1, ins: 0, minNote: 45, transpose: -24 },
    tone: { chan: 2, ins: 0, minNote: 45, transpose: -24 }, noise: { chan: 3, ins: 0, mode: 1 },
    noisePitch: { move: 'legato', low: 60, high: 62, snare: 61 },
    peaks: { siren: 0.28, oscBass: 0.28, crushBass: 0.28, ping: 0.28, snare: 0.34, subSwell: 0.25, radioRiser: 0.27, subBooster: 0.28, slam: 0.43 },
    upload: NO_UPLOAD,
  },
  {
    platform: P.YM2612, volMax: 127, volDb: 0.75, minNote: 24, maxNote: 96,
    siren: { chan: 0, ins: 0 }, oscBass: { chan: 1, ins: 1 }, crushBass: { chan: 1, ins: 2 },
    tone: { chan: 2, ins: 3 }, noise: { chan: 3, ins: 4 },
    noisePitch: { move: 'legato', low: 84, high: 132, snare: 120 },
    peaks: { siren: 0.41, oscBass: 0.43, crushBass: 0.47, ping: 0.39, snare: 0.43, subSwell: 0.4, radioRiser: 0.44, subBooster: 0.43, slam: 0.77 },
    upload: upload4op(0),
  },
  {
    platform: P.SNES, volMax: 127, minNote: 24, maxNote: 93,
    siren: { chan: 0, ins: 0, mode: 0, transpose: -12 }, oscBass: { chan: 1, ins: 1, mode: 0, transpose: -12 },
    crushBass: { chan: 1, ins: 2, mode: 0, transpose: -12 },
    tone: { chan: 2, ins: 3, mode: 0, transpose: -12 }, noise: { chan: 3, ins: 3, mode: 1 },
    noisePitch: { move: 'ayRegister', low: 12, high: 31, snare: 28 },
    peaks: { siren: 0.79, oscBass: 0.82, crushBass: 1.08, ping: 0.75, snare: 0.99, subSwell: 0.77, radioRiser: 0.98, subBooster: 0.7, slam: 1.04 },
    upload: uploadAmiga,
  },
  {
    // Noise is on the last two of the six channels only.
    platform: P.PCE, volMax: 31, volDb: 1.5, minNote: 24, maxNote: 96,
    siren: { chan: 0, ins: 0, wave: 0, transpose: -12 }, oscBass: { chan: 1, ins: 0, wave: 1, transpose: -12 }, crushBass: { chan: 1, ins: 0, wave: 2, transpose: -12 },
    tone: { chan: 2, ins: 0, wave: 3, transpose: -12 }, noise: { chan: 4, ins: 0, mode: 1 },
    noisePitch: { move: 'noteOn', low: 60, high: 91, snare: 84 },
    peaks: { siren: 0.23, oscBass: 0.23, crushBass: 0.31, ping: 0.23, snare: 0.24, subSwell: 0.17, radioRiser: 0.19, subBooster: 0.18, slam: 0.35 },
    upload: uploadPcEngine,
  },
  {
    // AUDCTL 0x28 joins channels 3 and 4 into one 16-bit voice that reaches the subs; tone and noise share it.
    platform: P.POKEY, volMax: 15, minNote: 24, maxNote: 93,
    siren: { chan: 0, ins: 0, mode: 0x28, wave: 5, minNote: 48 },
    oscBass: { chan: 1, ins: 0, mode: 0x28, wave: 7 }, crushBass: { chan: 1, ins: 0, mode: 0x28, wave: 6, minNote: 33 },
    tone: { chan: 2, ins: 0, mode: 0x28, wave: 5 }, noise: { chan: 2, ins: 0, mode: 0x28, wave: 0 },
    noisePitch: { move: 'legato', low: 120, high: 168, snare: 156 },
    peaks: { siren: 0.21, oscBass: 0.23, crushBass: 0.27, ping: 0.22, snare: 0.22, subSwell: 0.21, radioRiser: 0.18, subBooster: 0.22, slam: 0.22 },
    upload: NO_UPLOAD,
  },
  {
    platform: P.SCC, volMax: 15, minNote: 24, maxNote: 96,
    siren: { chan: 0, ins: 0, wave: 0, transpose: -12 }, oscBass: { chan: 1, ins: 0, wave: 1, transpose: -12 }, crushBass: { chan: 1, ins: 0, wave: 2, transpose: -12 },
    tone: { chan: 2, ins: 0, wave: 3, transpose: -12 }, noise: { chan: 3, ins: 1 },
    noisePitch: { move: 'legato', low: 84, high: 132, snare: 114 },
    peaks: { siren: 0.13, oscBass: 0.15, crushBass: 0.23, ping: 0.11, snare: 0.13, subSwell: 0.12, radioRiser: 0.12, subBooster: 0.12, slam: 0.24 },
    upload: uploadScc,
  },
  {
    // One user patch for the whole chip: it is the noise, the tuned sounds are the chip's ROM voices.
    platform: P.OPLL, volMax: 15, volDb: 3, minNote: 24, maxNote: 96,
    siren: { chan: 0, ins: 0 }, oscBass: { chan: 1, ins: 1 }, crushBass: { chan: 1, ins: 2 },
    tone: { chan: 2, ins: 3 }, noise: { chan: 3, ins: 4 },
    noisePitch: { move: 'legato', low: 84, high: 132, snare: 120 },
    peaks: { siren: 0.21, oscBass: 0.37, crushBass: 0.28, ping: 0.21, snare: 0.29, subSwell: 0.28, radioRiser: 0.1, subBooster: 0.1, slam: 0.29 },
    upload: upload2op(11, [[0, {}, 8], [0, {}, 7], [0, {}, 10], [0, {}, 4], [7, { mult: 15, tl: 0 }]]),
  },
  {
    // PC-98: three FM voices, so tone and noise share the third.
    platform: P.YM2203, volMax: 127, volDb: 0.75, minNote: 24, maxNote: 96,
    siren: { chan: 0, ins: 0 }, oscBass: { chan: 1, ins: 1 }, crushBass: { chan: 1, ins: 2 },
    tone: { chan: 2, ins: 3 }, noise: { chan: 2, ins: 4 },
    noisePitch: { move: 'legato', low: 84, high: 132, snare: 120 },
    peaks: { siren: 0.27, oscBass: 0.28, crushBass: 0.31, ping: 0.25, snare: 0.27, subSwell: 0.26, radioRiser: 0.27, subBooster: 0.28, slam: 0.27 },
    upload: upload4op(0),
  },
  {
    platform: P.YM2151, volMax: 127, volDb: 0.75, minNote: 24, maxNote: 96,
    siren: { chan: 0, ins: 0 }, oscBass: { chan: 1, ins: 1 }, crushBass: { chan: 1, ins: 2 },
    tone: { chan: 2, ins: 3 }, noise: { chan: 3, ins: 4 },
    noisePitch: { move: 'legato', low: 84, high: 132, snare: 120 },
    peaks: { siren: 0.27, oscBass: 0.28, crushBass: 0.31, ping: 0.25, snare: 0.27, subSwell: 0.26, radioRiser: 0.27, subBooster: 0.29, slam: 0.48 },
    upload: upload4op(1),
  },
] satisfies ChipDubFamily[]).map((f) => [f.platform, f]));

// ── Command builder ─────────────────────────────────────────────────────────

/** GoatTracker note byte to MIDI on the scale the siren presets are written for (0x60 = C2). */
export const midiOfNoteByte = (byte: number): number => byte - 0x60 + 36;
/** Furnace counts notes from C-5. */
const furnaceNote = (midi: number, p?: Patch): number => Math.round(midi) + 48 + (p?.transpose ?? 0);

/** The pitch a patch really plays: a note below its channel is raised by whole octaves. */
export const playedMidi = (p: Patch, midi: number): number =>
  p.minNote === undefined || midi >= p.minNote ? midi : midi + 12 * Math.ceil((p.minNote - midi) / 12);

const FRAME = 1 / 60;
const clamp = (x: number, lo: number, hi: number): number => Math.max(lo, Math.min(hi, x));

function volumeOf(f: ChipDubFamily, amplitude: number): number {
  if (amplitude <= 0) return 0;
  const v = f.volDb ? f.volMax + (20 * Math.log10(amplitude)) / f.volDb : f.volMax * amplitude;
  return Math.round(clamp(v, 0, f.volMax));
}

/** Key a patch on at time 0. `note` is a Furnace note. */
function keyOn(f: ChipDubFamily, p: Patch, note: number, amplitude: number): ChipCommand[] {
  const c = (cmd: number, v1: number, v2 = 0): ChipCommand => ({ at: 0, cmd, chan: p.chan, v1, v2 });
  return [
    c(DivCmd.INSTRUMENT, p.ins, 1),
    c(DivCmd.VOLUME, volumeOf(f, amplitude)),
    ...(p.mode === undefined ? [] : [c(DivCmd.STD_NOISE_MODE, p.mode)]),
    ...(p.wave === undefined ? [] : [c(DivCmd.WAVE, p.wave)]),
    c(DivCmd.NOTE_ON, note),
  ];
}

/** A voice with a volume and pitch per frame, keyed off at the end. Only changes are sent. */
function voice(
  f: ChipDubFamily, p: Patch, seconds: number,
  amplitude: (x: number) => number, note: (x: number) => number, move: 'legato' | 'noteOn' | 'ayRegister' = 'legato',
): ChipCommand[] {
  const frames = Math.max(2, Math.round(seconds / FRAME));
  const ay = move === 'ayRegister';
  const pitchCmd = ay ? DivCmd.STD_NOISE_FREQ : move === 'noteOn' ? DivCmd.NOTE_ON : DivCmd.LEGATO;
  let pitch = Math.round(note(0));
  let vol = volumeOf(f, amplitude(0));
  const out = keyOn(f, p, ay ? furnaceNote(60) : pitch, amplitude(0));
  if (ay) out.push({ at: 0, cmd: pitchCmd, chan: p.chan, v1: pitch, v2: 0 });
  for (let i = 1; i < frames; i++) {
    const at = i * FRAME;
    const nextVol = volumeOf(f, amplitude(i / frames));
    const nextPitch = Math.round(note(i / frames));
    if (nextVol !== vol) out.push({ at, cmd: DivCmd.VOLUME, chan: p.chan, v1: nextVol, v2: 0 });
    if (nextPitch !== pitch) out.push({ at, cmd: pitchCmd, chan: p.chan, v1: nextPitch, v2: 0 });
    vol = nextVol;
    pitch = nextPitch;
  }
  out.push({ at: frames * FRAME, cmd: DivCmd.NOTE_OFF, chan: p.chan, v1: 0, v2: 0 });
  return out;
}

const decay = (x: number): number => Math.exp(-3.5 * x);

/** The commands of a one-shot. `midi` is the pitch of the tuned ones. */
export function shotCommands(f: ChipDubFamily, sound: ShotSound, durationMs: number, midi: number): ChipCommand[] {
  const sec = durationMs / 1000;
  const n = f.noisePitch;
  const at = (offset: number) => furnaceNote(playedMidi(f.tone, midi) + offset, f.tone);
  switch (sound) {
    case 'ping': return voice(f, f.tone, sec, decay, () => at(0));
    case 'subSwell': return voice(f, f.tone, sec, (x) => Math.sin(Math.PI * clamp(x, 0.08, 1)), () => at(0));
    // Lands sharp and falls to the note, as the WebAudio sub does.
    case 'subBooster': return voice(f, f.tone, sec, decay, (x) => at(7 * Math.max(0, 1 - (x * sec) / 0.045)));
    case 'snare': return voice(f, f.noise, sec, decay, () => n.snare, n.move);
    case 'radioRiser': return voice(f, f.noise, sec, (x) => 0.3 + 0.7 * x, (x) => n.low + (n.high - n.low) * x, n.move);
    case 'slam': {
      const thump = (x: number) => at(12 * Math.max(0, 1 - 4 * x));
      // One voice for both (AY): tone and noise together, through the chip's mixer.
      if (n.move === 'ayRegister' && f.tone.chan === f.noise.chan) {
        return [
          ...voice(f, { ...f.tone, mode: 2 }, sec, decay, thump),
          { at: 0, cmd: DivCmd.STD_NOISE_FREQ, chan: f.noise.chan, v1: n.snare, v2: 0 },
        ].sort((a, b) => a.at - b.at);
      }
      // One voice without a mixer: noise that falls.
      if (f.tone.chan === f.noise.chan) return voice(f, f.noise, sec, decay, (x) => n.snare - 24 * Math.min(1, 4 * x), n.move);
      return [...voice(f, f.noise, sec, decay, () => n.snare, n.move), ...voice(f, f.tone, sec, decay, thump)]
        .sort((a, b) => a.at - b.at);
    }
  }
}

export function heldCommands(f: ChipDubFamily, sound: HeldSound, midi: number): ChipCommand[] {
  return keyOn(f, f[sound], heldNote(f, sound, midi), 1);
}

/** The Furnace note of a held sound, kept inside what the chip's channel can play. */
export const heldNote = (f: ChipDubFamily, sound: HeldSound, midi: number): number =>
  furnaceNote(clamp(playedMidi(f[sound], midi), f.minNote, f.maxNote), f[sound]);

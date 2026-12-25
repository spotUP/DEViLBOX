/**
 * Furnace AY song -> ProTracker 3 module bytes (Vortex Tracker II format) for the standard PT3 player
 * (public/zx/pt3player.asm, S.V.Bulba's universal PT2/PT3 player) on a ZX Spectrum 128. Replaces the register-stream
 * capture route (zxAyStream) once tools/zx-pt3-check.ts passes. Layout follows the player's INIT/PTDECOD:
 * header (201 bytes), position list, pattern table, samples, ornaments, then the three channel streams per pattern.
 *
 * Mapping: Furnace instrument -> PT3 sample (volume, waveform and noise macros) plus a PT3 ornament (arpeggio macro),
 * both resampled from the Furnace tick rate to the player's fixed 50 Hz frame; order -> position; pattern rows -> one
 * skip-counted PT3 line each, with per-row delays from the accumulated Furnace tick time (groove included).
 * Pitch slides (01/02, E1/E2; linear or period slides) become PT3 glissando (command 1) fitted per row. Pitch macros and other
 * slide effects are not converted and are reported lossy.
 */

import { compatFlagLosses, ignoresNextOrder, rowJump, straightenJumps } from '../furnaceCompatLosses';
import type { FurnaceModule } from '../../import/formats/FurnaceSongParser';
import type { FurnaceMacro } from '../../import/formats/furnace/FurnaceInstrumentParser';
import type { FurnacePatternCell } from '../../import/formats/furnace/FurnacePatternParser';
import { convertFurnaceNoteValue } from '../../import/formats/furnace/FurnacePatternParser';
import { keyOffClearsArp } from '../furnaceKeyOn';
import { expandProcMacro } from '../nes/famistudioSong';
import { tapBlock, header, codeBlocks, basicLoader } from './zxTap';
import { FurnaceSpeeds } from '../furnaceSpeeds';
import { AY_CLOCK_SEL, ZX_AY_CLOCK, furnaceAyClock } from '../../furnace/ayClock';
import { pt3NoteTableFor } from '../vectrex/pt3Tables';

export interface Pt3Song { module: Uint8Array; lossy: string[]; channelsWithNotes: boolean[]; frames: number }

class Lossy {
  private counts = new Map<string, number>();
  add(item: string, n = 1): void { this.counts.set(item, (this.counts.get(item) ?? 0) + n); }
  list(): string[] { return [...this.counts].map(([k, n]) => `${k}: ${n}`); }
  entries(): [string, number][] { return [...this.counts]; }
}

const AY8910 = 0x80, AY8930 = 0x9a; // Furnace file system ids (FurnaceSongParser.ts)
const CHANNELS = 3;
const MACRO_VOL = 0, MACRO_ARP = 1, MACRO_NOISE = 2, MACRO_WAVE = 3, MACRO_PITCH = 4, MACRO_PHASE_RESET = 14;
/** Furnace AY envelope macros (ay.cpp): ex2 = shape (R13), ex3/alg = auto-envelope numerator/denominator, ex5 = period. */
const MACRO_ENV_SHAPE = 6, MACRO_AUTO_NUM = 7, MACRO_AUTO_DEN = 8, MACRO_ENV_PERIOD = 16;
const ENV_MACROS = [MACRO_ENV_SHAPE, MACRO_AUTO_NUM, MACRO_AUTO_DEN, MACRO_ENV_PERIOD];
const MAX_SAMPLES = 31, MAX_ORNAMENTS = 15, PT3_TICKS = 64;
/** Frames of one sample or ornament. bytesOf raises it to LONG_TICKS for a bake that only serves as the reference of a drift. */
let MAX_TICKS = PT3_TICKS;
const LONG_TICKS = 1024;
/** sampleBytes items that say a bake does not fit 64 frames: buildPt3 measures these per row (DRIFT_LOSS) instead. */
const LONG_ITEM = /^(instrument macro (longer|loop)|vibrato cycle|pitch macro ramp longer)/;
const ORN_LOSS = `arpeggio on some notes (PT3 has ${MAX_ORNAMENTS} ornaments; the note plays without it)`;
/** Frames whose pitch, volume or mixer the 64 frame samples miss although every row start puts the sample back in step. */
const DRIFT_LOSS = 'vibrato or macro past 64 frames (player frames out of step)';
/** Pitch difference that counts as out of step. */
const DRIFT_CENTS = 10;
/** A dropped pitch macro or vibrato sample frame counts as out of tune past this (the zx-pt3-check pitch tolerance). */
const BENT_CENTS = 35;
// A frame on the wrong noise period weighs two frames of bend error in the slot fill: measured on Vectrex_Torture,
// 2 takes noiseBad 10/14 to 3/3 with pitch unchanged; 3 and above start costing bends (pitchBad 69 -> 90+).
const NOISE_WEIGHT = 2;
/** When bent samples run out of slots, a bent sample may play another bent bake of the same shape whose every frame stays
 * within these cents of its own pitch (one slot for both): tried in order, 0 = identical bakes only, until none is dropped. */
const NEAR_LADDER = [0, 20, 35];
/** Notes that play such a shared sample further off pitch than their own one. It never decides between two builds. */
const SHARE_LOSS = 'vibrato or pitch macro a little off pitch (PT3 has 31 samples; the note plays the nearest one, at most 35 cents off)';
/** Furnace channel volume (playback.cpp): volume << 8 plus a fraction; the AY's volMax is (15 << 8) | 0xff. */
const VOL_TOP = (15 << 8) | 0xff;
/** Furnace channel volume (<< 8) after each tick from the note on (0A slides, later cell volumes); the last value holds. */
type VolSlide = number[];
/** Furnace 0Axy speed per tick (playback.cpp): y slides down, else x up; 0A00 stops. */
const volSlideSpeed = (v: number): number => (v <= 0 ? 0 : (v & 15) ? -(v & 15) * 64 : (v >> 4) * 64);
/** Channel volume after F8xx / F9xx (playback.cpp: single volume step up / down; it also ends a running slide). */
const volStep = (vol: number, e: { type: number; value: number }): number => Math.max(0, Math.min(VOL_TOP, vol + (e.type === 0xf8 ? 256 : -256) * e.value));
/** Player calls per second; furnaceToPt3 sets it for one conversion (ZX 60 Hz songs: 60, see playerHzFor). */
let FRAME_HZ = 50;
/** A running glissando is kept for the next row while its worst frame stays this close (the checker allows 35). */
const GLISS_REUSE_CENTS = 30;
/** The same limit for the last build, taken when its extra slide commands fit the module: 30 cents plus the tone table's error is heard. */
const GLISS_TIGHT_CENTS = 10;
const ZX_CLOCK = ZX_AY_CLOCK;
/** Furnace AY clock by clockSel flag (ay.cpp setFlags; ay8930.cpp is the same except 15 = default), then customClock.
 * Non-linear slides move the period register, so their speed in Hz follows this clock (Vectrex songs use 4 = 1.5 MHz). */

/** Octave-1 tone periods (PT3 notes 0..11) the player depacks, by header table number; table 2 differs between
 * versions 3.0..3.4r (old, header version 3) and 3.4x+ (new, version 6). From MM-PTxPlay.asm T_PACK/NT_DATA; the
 * player's +-1 corrections are left out. Each further octave halves the period. */
const TONE_TABLES: Array<{ version: number; table: number; periods: number[] }> = [
  { version: 6, table: 0, periods: [0xC22, 0xB73, 0xACF, 0xA33, 0x9A1, 0x917, 0x894, 0x819, 0x7A4, 0x737, 0x6CF, 0x66D] },
  { version: 6, table: 1, periods: [0xEF8, 0xE10, 0xD60, 0xC80, 0xBD8, 0xB28, 0xA88, 0x9F0, 0x960, 0x8E0, 0x858, 0x7E0] },
  { version: 3, table: 2, periods: [0xD3E, 0xC80, 0xBCC, 0xB22, 0xA82, 0x9EC, 0x95C, 0x8D6, 0x858, 0x7E0, 0x76E, 0x704] },
  { version: 6, table: 2, periods: [0xD10, 0xC55, 0xBA4, 0xAFC, 0xA5F, 0x9CA, 0x93D, 0x8B8, 0x83B, 0x7C5, 0x755, 0x6EC] },
  { version: 6, table: 3, periods: [0xCDA, 0xC22, 0xB73, 0xACF, 0xA33, 0x9A1, 0x917, 0x894, 0x819, 0x7A4, 0x737, 0x6CF] },
];
interface Tuning { version: number; table: number; periods: number[]; noteOffset: number; cents: number }
/** clock scales the table the way the Vectrex exporter retunes it (pt3Tables.ts): periods x clock / ZX_CLOCK. */
/** AY envelope period for an auto-envelope num/den on a tone period (ay.cpp tick: (freq * den / num) >> 4). */
export const autoEnvPeriod = (tone: number, num: number, den: number): number => Math.floor(Math.floor((tone * den) / num) / 16);
/** A live auto-envelope: num/den, the note's Furnace tone period (fur), the envelope slide's step per tick (add) and
 * the PT3 clock over the Furnace AY clock (k). off: semitones from the arpeggio step envStep picks to the note fur stands for. */
export interface AutoEnv { num: number; den: number; fur: number; add: number; k: number; off?: number }
/** PT3 envelope period for the period ay.cpp writes when the tone period is x times the note's: the floor happens in
 * Furnace units, then the clock conversion rounds to the nearest PT3 period. */
export const autoEnvPt3 = (a: AutoEnv, x = 1): number => Math.round((autoEnvPeriod(Math.round(a.fur * x), a.num, a.den) + a.add) * a.k);
/** Period the player writes for note n: Bulba's depacked table (truncating octave shifts, +-1 corrections), not periods/2^octave. */
const noteTables = new Map<string, number[]>();
const pt3Period = (t: Tuning, n: number, clock = ZX_CLOCK): number => {
  const key = `${t.table}/${t.version}/${clock}`;
  let nt = noteTables.get(key);
  if (!nt) noteTables.set(key, (nt = pt3NoteTableFor(t.table, t.version, clock)));
  return nt[n];
};
/** Hz Furnace plays for note nv (C-0 = 0, A-4 = 57), period floor of the 12-bit AY counter included. */
const furnaceHz = (tuningHz: number, nv: number, ayClock = AY_CLOCK_SEL[0]): number => Math.max(ayClock / (16 * 4095), tuningHz * 2 ** ((nv - 57) / 12));
/** Table, version and note offset with the smallest worst-case pitch error over the notes the song uses. The residual
 * is a PT3 limit: the player has four fixed tone tables and no fine tune. */
function pickTuning(tuningHz: number, notes: number[], clock = ZX_CLOCK, ayClock = AY_CLOCK_SEL[0]): Tuning {
  const hz = tuningHz > 0 ? tuningHz : 440;
  const used = notes.length ? notes : [48, 57, 60];
  let best: Tuning | undefined;
  for (const t of TONE_TABLES) for (let k = 0; k <= 30; k++) {
    const cand = { ...t, noteOffset: k, cents: 0 };
    let worst = 0;
    for (const nv of used) {
      const n = nv - k;
      if (n < 0 || n > 95) continue;
      worst = Math.max(worst, Math.abs(1200 * Math.log2(clock / (16 * pt3Period(cand, n, clock)) / furnaceHz(hz, nv, ayClock))));
    }
    cand.cents = worst;
    if (!best || worst < best.cents - 1e-9) best = cand;
  }
  return best!;
}
/** BASIC PRINT lines: the S.V. Bulba player is shipped with credit. */
const PT3_CREDIT = ['PT3 player (c) 2004-2007', 'S.V.Bulba, Vortex Tracker II'];
const MODULE_BASE = 0xC000;
/** One ZX Spectrum 128 bank. Other targets pass their own room to furnaceToPt3. */
const ZX_BANK = 0x4000;
/** Largest module in bytes; furnaceToPt3 sets it for one conversion, like FRAME_HZ. */
let MODULE_CAP = ZX_BANK;

/** Macro value per tick; the last value holds, or the loop restarts. */
function expand(mac: FurnaceMacro | undefined, ticks: number, fallback: number): number[] {
  if (!mac) return new Array<number>(ticks).fill(fallback);
  const raw: number[] = [];
  const speed = Math.max(1, mac.speed || 1);
  for (let i = 0; i < Math.max(0, mac.delay || 0); i++) raw.push(mac.data[0]);
  for (const v of mac.data.slice(0, mac.length)) for (let i = 0; i < speed; i++) raw.push(v);
  const loop = mac.loop >= 0 && mac.loop < mac.length ? (mac.delay || 0) + mac.loop * speed : -1;
  return Array.from({ length: ticks }, (_, t) => (t < raw.length ? raw[t] : loop >= 0 ? raw[loop + ((t - raw.length) % (raw.length - loop))] : raw[raw.length - 1]));
}
/** Furnace macro up to its release point (macroInt.cpp: past rel the macro holds, or loops when loop < rel, until the
 * note is released). The tail past it plays as a sample of its own on the release (releaseIns), which reports a tail it loses. */
function sustain(mac: FurnaceMacro): FurnaceMacro {
  const rel = mac.release;
  if (!(rel >= 0 && rel < mac.length)) return mac;
  return { ...mac, length: rel + 1, loop: mac.loop >= 0 && mac.loop < rel ? mac.loop : -1 };
}
/** Furnace macros after a macro release (note 254/255; macroInt.cpp doMacro): a macro held at its release point plays
 * on from its held step to its end, looping only when loop > rel; a macro without one keeps running. Null: no macro has a tail.
 * shortcut: assumes the note reached the release point before the release; a looping macro without one restarts. */
function releaseTail(macros: FurnaceMacro[]): FurnaceMacro[] | null {
  if (!macros.some((x) => x.release >= 0 && x.release < x.length - 1)) return null;
  return macros.map((x) => {
    if (x.length <= 0) return x;
    const loop = x.loop >= 0 && x.loop < x.length ? x.loop : -1, rel = x.release;
    // shortcut: loop == rel (back to the held step) plays the tail once and holds its end.
    // The first released tick replays the held step (macroInt.cpp: val=val[pos++] re-reads rel before moving on).
    if (rel >= 0 && rel < x.length - 1) return { ...x, data: x.data.slice(rel, x.length), length: x.length - rel, loop: loop > rel ? loop - rel : -1, delay: 0, release: -1 };
    if (rel >= 0 && rel < x.length) return { ...x, data: [x.data[rel]], length: 1, loop: -1, delay: 0, release: -1 };
    return loop >= 0 ? x : { ...x, data: [x.data[x.length - 1]], length: 1, delay: 0, release: -1 };
  });
}
/** An ADSR or LFO macro stores parameters (bottom, top, rates), not steps: run Furnace's state machine into a plain sequence.
 * An ADSR that stands still while the note is held gets that step as its release point.
 * shortcut: its release starts one tick late, because releaseTail replays the held step first. */
function plainMacro(mac: FurnaceMacro, version?: number): FurnaceMacro {
  const x = expandProcMacro(mac, version, true);
  return x !== mac && x.release >= 0 ? { ...x, release: x.release - 1, loop: -1 } : x;
}
const macroSpan = (m: FurnaceMacro | undefined): number => (m ? (m.delay || 0) + m.length * Math.max(1, m.speed || 1) : 1);
const macroLoop = (m: FurnaceMacro | undefined): number => (m && m.loop >= 0 && m.loop < m.length ? (m.delay || 0) + m.loop * Math.max(1, m.speed || 1) : -1);

/** Furnace tick index played at each 50 Hz player frame, for a macro of
 * lenTicks ticks looping at loopTick (-1: hold the last tick). A loop is unrolled to whole tick cycles that end on a
 * frame boundary, so the PT3 loop repeats the same ticks as Furnace. Residual: up to one frame of jitter per tick,
 * the player's 50 Hz interrupt. */
function frameTicks(lenTicks: number, loopTick: number, tickHz: number, lossy: Lossy, what: string): { idx: number[]; loop: number } {
  const r = tickHz / FRAME_HZ;
  // Frame f sounds for ticks [f*r, (f+1)*r); play the tick at the window midpoint, the one that sounds longest in it.
  // Taking the tick at the frame start lagged by one frame in 2 of every 5 frames of a 60 Hz song. 50 Hz: unchanged.
  const at = (f: number): number => Math.floor(f * r + r / 2 + 1e-9);
  const wrap = (t: number): number => (t < lenTicks ? t : loopTick < 0 ? lenTicks - 1 : loopTick + ((t - loopTick) % (lenTicks - loopTick)));
  const range = (n: number): number[] => Array.from({ length: n }, (_, f) => wrap(at(f)));
  if (loopTick < 0) {
    const n = Math.max(1, Math.ceil(lenTicks / r - 1e-9));
    if (n > MAX_TICKS) { lossy.add(`${what} longer than ${MAX_TICKS} frames (cut)`); return { idx: range(MAX_TICKS), loop: MAX_TICKS - 1 }; }
    return { idx: range(n), loop: n - 1 };
  }
  const cyc = lenTicks - loopTick;
  const f0 = Math.ceil(loopTick / r - 1e-9);
  for (let p = 1; f0 + p <= MAX_TICKS; p++) {
    const k = (p * r) / cyc;
    if (Math.abs(k - Math.round(k)) < 1e-6 && Math.round(k) >= 1) return { idx: range(f0 + p), loop: f0 };
  }
  lossy.add(`${what} loop does not fit ${MAX_TICKS} frames at ${tickHz} Hz (loop phase drifts)`);
  const n = Math.min(MAX_TICKS, f0 + Math.max(1, Math.round(cyc / r)));
  return { idx: range(n), loop: Math.min(f0, n - 1) };
}

/** PT3 sample: per frame b0 (noise), b1 (volume, tone/noise masks) and a 16-bit tone offset added to the note period. */
/** PT3 sample from Furnace AY macros. The wave macro is a bitmask (ay.cpp psgMode = wave & 7): bit 0 tone, bit 1 noise,
 * bit 2 hardware envelope. Furnace writes R6 = 31 - duty, so the noise offset is inverted. mode: the channel's tone (1), noise (2) and envelope (4)
 * bits from effects 20xx and 22xy, for instruments without a wave macro. */
/** basePeriod: the note's PT3 period, needed for a pitch macro (code 4), which becomes per-frame tone offsets. Furnace
 * ay.cpp: pitch2 = val (absolute) or pitch2 += val per tick (relative, mode 1); with linear pitch pitch2 is 1/128 note
 * (period * 2^(-pitch2/1536)), else it is subtracted from the period; the period is clamped to 0..4095. */
/** slide: the note's volume curve baked in (effect 0Axy and cell volumes); the channel volume is then 15. */
/** Channel pitch state a note's sample bakes in (playback.cpp): vibrato 04xy (depth y, rate x, fine E4, sine shape) and
 *  E5xx fine pitch, both in the same 1/128 note (linear) or period units as the pitch macro. */
export interface Vib { depth: number; rate: number; fine: number; pitch: number; start?: number; phase?: number; skew?: number }
const VIB_TABLE = Array.from({ length: 64 }, (_, i) => Math.trunc(127 * Math.sin((i / 64) * 2 * Math.PI)));
/** Vibrato plus E5 pitch on Furnace tick T of the note. The vibrato position is 0 on the note and advances by the rate on
 *  every tick, the note tick included (playback.cpp: commit note resets it, then the per-tick block adds the rate).
 *  A change without a note (start > 0) counts from the note tick of that row, from the position it had there (phase).
 *  shortcut: compat flag continuousVibrato (position kept across notes) is not read; upgrade when a song sets it. */
const gcd = (a: number, b: number): number => (b ? gcd(b, a % b) : a);
function vibPitch(v: Vib, T: number): number {
  const pos = ((v.phase ?? 0) + v.rate * (T - (v.start ?? 0) + 1)) & 63;
  return v.pitch + Math.trunc(((v.depth * VIB_TABLE[pos] * v.fine) >> 4) / 15);
}
/** Period each ornament frame plays (the arpeggio step added to the note), and the frame the ornament loops to. */
interface ArpBase { loop: number; base: number[] }
/** Frame of the ornament step a row's auto-envelope period is written for: of the steps that repeat, the one whose period
 *  lies nearest the middle of them all, so the sample's envelope offsets (-16..15) reach the others. */
const envStep = (loop: number, periods: number[]): number => {
  const tail = periods.slice(loop), mid = (Math.min(...tail) + Math.max(...tail)) / 2;
  return loop + tail.reduce((a, x, i) => (Math.abs(x - mid) < Math.abs(tail[a] - mid) ? i : a), 0);
};
/** Semitones of that step in ornament bytes. */
const envSemi = (orn: number[]): number => {
  const semis = orn.slice(2).map((x) => (x << 24) >> 24);
  return semis[envStep(orn[0], semis.map((x) => 2 ** (-x / 12)))];
};
/** Lossy item for notes whose envelope does not follow the arpeggio. */
const ENV_ARP_LOSS = 'auto-envelope with arpeggio (the envelope stays on one step; PT3 sets it once per row)';
function sampleBytes(macros: FurnaceMacro[], lossy: Lossy, tickHz: number, toneShift: number, mode = 1, basePeriod?: number, linear = true, slide?: VolSlide, vib?: Vib, exact?: number[], auto?: AutoEnv, arp?: ArpBase): number[] {
  const pick = (code: number): FurnaceMacro | undefined => macros.find((x) => x.code === code && x.length > 0);
  for (const mac of macros) if (mac.length > 0 && ![MACRO_VOL, MACRO_ARP, MACRO_NOISE, MACRO_WAVE, MACRO_PITCH, MACRO_PHASE_RESET, ...ENV_MACROS].includes(mac.code)) lossy.add(`macro code ${mac.code} (pitch or other)`);
  const pitch = basePeriod === undefined ? undefined : pick(MACRO_PITCH);
  for (const c of ENV_MACROS) {
    const mac = pick(c);
    if (mac && new Set(mac.data.slice(0, mac.length)).size > 1) lossy.add(c === MACRO_ENV_PERIOD ? 'envelope period macro that changes within a note (its first value plays; PT3 sets the envelope once per row)'
      : `envelope ${c === MACRO_ENV_SHAPE ? 'shape' : 'ratio'} macro that changes within a note (its last value plays from the start; PT3 sets the envelope once per row)`);
  }
  const vol = pick(MACRO_VOL), wave = pick(MACRO_WAVE), noise = pick(MACRO_NOISE);
  const longest = [vol, wave, noise, pitch].reduce((a, m) => (macroSpan(m) > macroSpan(a) ? m : a), undefined as FurnaceMacro | undefined);
  const ticks = macroSpan(longest);
  const ft = frameTicks(ticks, macroLoop(longest), tickHz, lossy, 'instrument macro');
  let idx = ft.idx, loop = ft.loop;
  const v = expand(vol, ticks, 15), w = expand(wave, ticks, mode), n = expand(noise, ticks, 0);
  // Pitch macro offset per frame, from the absolute Furnace tick of that frame (a relative macro accumulates).
  const r = tickHz / FRAME_HZ, at = (f: number): number => Math.floor(f * r + r / 2 + 1e-9);
  let per: ((f: number) => number) | null = null;
  const vibOn = vib !== undefined && basePeriod !== undefined && (vib.pitch !== 0 || (vib.depth > 0 && vib.rate > 0));
  const skew = vib?.skew ?? 0, vStart = vib?.start ?? 0;
  const vp = (f: number): number => (vibOn ? vibPitch(vib, Math.max(vStart, at(f + skew))) : 0);
  // PT3 adds a sample step's tone offset to the ornament's note, and a linear bend is a fraction of the period that sounds:
  // each arpeggio step needs its own offset, so the steps are unrolled over the whole arpeggio.
  // shortcut: a macro and an arpeggio cycle that share no cycle within MAX_TICKS frames keep the row note's offset.
  let arpAt: ArpBase | undefined;
  if (arp && (vibOn || pitch)) {
    const cyc = idx.length - loop, ac = arp.base.length - arp.loop;
    const from = Math.max(loop, arp.loop - skew), len = from + (cyc * ac) / gcd(cyc, ac);
    if (len <= MAX_TICKS) {
      arpAt = arp;
      const was = idx, wasLoop = loop;
      idx = Array.from({ length: len }, (_, f) => was[stepAt(wasLoop, was.length, f)]);
      loop = from;
    }
  }
  const baseAt = (f: number): number => (arpAt ? arpAt.base[stepAt(arpAt.loop, arpAt.base.length, f + skew)] : basePeriod!);
  // engine.cpp calcFreq: linear pitch scales the period by 2^(-p/1536), non-linear pitch subtracts period units.
  let raw = false; // exact: the unrounded offsets
  const toPer = (f: number, mp: number, vpf = 0): number => {
    const b = baseAt(f);
    let q = linear ? b * 2 ** (-vpf / 1536) : b - vpf;
    q = linear ? q * 2 ** (-mp / 1536) : q - mp;
    const d = Math.max(0, Math.min(4095, q)) - b;
    return raw ? d : Math.round(d);
  };
  if (vibOn) {
    per = (f: number): number => toPer(f, 0, vp(f));
    // Unroll the macros to a whole vibrato cycle: P frames hold a whole number of V-tick cycles and of macro loops.
    const V = vib.depth > 0 && vib.rate > 0 ? 64 / gcd(64, vib.rate) : 1;
    let pv = 1;
    while (pv <= MAX_TICKS && Math.abs(((pv * r) / V) % 1) > 1e-6 && Math.abs(((pv * r) / V) % 1) < 1 - 1e-6) pv++;
    const cyc = idx.length - loop, P = (cyc * pv) / gcd(cyc, pv);
    const wrap = (f: number): number => (f < idx.length ? idx[f] : idx[loop + ((f - idx.length) % cyc)]);
    // A vibrato started mid-note loops only from a frame it already runs on (whole macro cycles later).
    while (vStart > 0 && at(loop + skew) < vStart && loop + cyc < MAX_TICKS) loop += cyc;
    if (V > 1 || loop !== ft.loop) {
      // The vibrato phase must also match at the loop start: from frame loop on, every P frames repeat.
      if (loop + P > MAX_TICKS) lossy.add(`vibrato cycle does not fit ${MAX_TICKS} frames at ${tickHz} Hz (phase drifts)`);
      idx = Array.from({ length: Math.min(MAX_TICKS, loop + P) }, (_, f) => wrap(f));
      if (loop + P > MAX_TICKS) {
        // The cycle does not fit: loop back to the frame whose vibrato the frames past the end follow most closely
        // (least pitch error, frames nearest the end weighted most since short notes end there), keeping the macro loop whole.
        let best = loop, bestErr = Infinity;
        for (let ls = loop; ls < MAX_TICKS; ls++) {
          if ((MAX_TICKS - ls) % cyc) continue;
          let err = 0;
          for (let f = MAX_TICKS; f < 4 * MAX_TICKS; f++) err += MAX_TICKS / (f - MAX_TICKS + 16) * Math.abs(vp(f) - vp(ls + ((f - MAX_TICKS) % (MAX_TICKS - ls))));
          if (err < bestErr) { bestErr = err; best = ls; }
        }
        loop = best;
      }
      loop = Math.min(loop, idx.length - 1);
    }
  }
  if (pitch && basePeriod !== undefined) {
    const pv = expand(pitch, Math.ceil(MAX_TICKS * r) + 2, 0), rel = pitch.mode === 1, abs = expand(pitch, ticks, 0);
    const plen = macroSpan(pitch), ploop = macroLoop(pitch);
    const p2 = (T: number): number => {
      let acc = 0;
      // Past the end of a macro without a loop the macro stops: pitch2 keeps the sum.
      for (let t = 0; t <= (ploop < 0 ? Math.min(T, plen - 1) : T); t++) acc = Math.max(-32768, Math.min(32767, acc + pv[t]));
      return acc;
    };
    // Absolute: the frame's (looped) tick. Relative: the frame's real tick, since the sum does not loop.
    per = (f: number): number => toPer(f, rel ? p2(at(f)) : abs[idx[Math.min(f, idx.length - 1)]], vp(f));
    // A looping relative macro keeps bending: unroll the frames (other macros wrap at their loop) until the
    // period settles at a clamp or MAX_TICKS frames, then hold the last frame.
    const ramps = rel && ploop >= 0 && pv.slice(ploop, plen).some((x) => x !== 0);
    if (ramps) {
      const ext: number[] = [];
      for (let f = 0; f < MAX_TICKS; f++) {
        ext.push(f < idx.length ? idx[f] : idx[loop + ((f - idx.length) % (idx.length - loop))]);
        if (f > 0 && per(f) === per(f - 1) && per(f) === per(f + 1) && f >= idx.length) break;
      }
      if (ext.length >= MAX_TICKS && per(MAX_TICKS - 1) !== per(MAX_TICKS)) lossy.add(`pitch macro ramp longer than ${MAX_TICKS} frames (held)`);
      if (ext.length > idx.length && loop !== idx.length - 1) lossy.add('pitch macro ramp over a looping macro (loop held after the ramp)');
      idx = ext; loop = ext.length - 1;
    }
  }
  // Volume slide (playback.cpp): vol += speed on every tick from the row's first, stopping at 0 or the top.
  // A fade re-hit every P ticks (0A plus cell volumes, e.g. a 0A0F re-hit every 2 rows) loops on its period: p frames
  // hold a whole number of periods, so the PT3 loop replays the same ticks instead of unrolling 64 frames per note.
  // A looping macro joins in when both cycles fit; else it restarts with the volume loop, which is heard far less than a
  // volume that stops moving (Drifting in Colour: a drum re-hit every 7 ticks over a 10 and a 20 tick macro).
  // shortcut: not with a pitch macro; the loop also repeats past the look-ahead window.
  const mcyc = idx.length - loop;
  let sp = slide && !per ? slidePeriod(slide) : null;
  let p = 0, f0 = 0;
  if (sp) {
    while (f0 < MAX_TICKS && (at(f0) < sp.start || f0 < loop)) f0++;
    for (p = 1; f0 + p <= MAX_TICKS && Math.abs(((p * r) / sp.ticks) % 1) > 1e-6; p++);
    if (f0 + p > MAX_TICKS) sp = null;
    else if (mcyc > 1) {
      const both = (p * mcyc) / gcd(p, mcyc);
      if (f0 + both > MAX_TICKS) lossy.add('noise or waveform loop beside a repeating volume slide (restarts with the slide)');
      p = f0 + both <= MAX_TICKS ? both : p * Math.floor((MAX_TICKS - f0) / p);
    }
  }
  const volAt = (T: number): number => (!slide ? VOL_TOP : sp && T >= slide.length ? slide[sp.start + ((T - sp.start) % sp.ticks)] : slide[Math.min(T, slide.length - 1)]);
  if (sp) {
    idx = Array.from({ length: f0 + p }, (_, f) => (f < idx.length ? idx[f] : idx[loop + ((f - idx.length) % mcyc)]));
    loop = f0;
  } else if (slide) {
    let endTick = slide.length - 1; // first tick of the final constant run
    while (endTick > 0 && slide[endTick - 1] === slide[endTick]) endTick--;
    let lim = 0; // first frame at the limit
    while (lim < MAX_TICKS - 1 && at(lim) < endTick) lim++;
    if (at(lim) < endTick) lossy.add(`volume slide longer than ${MAX_TICKS} frames (cut)`);
    // Past the limit the macros keep looping at the final volume: unroll to the limit, then one loop cycle.
    const cyc = idx.length - loop, frames = lim + 1;
    if (frames > loop) {
      const wrap = (f: number): number => (f < idx.length ? idx[f] : idx[loop + ((f - idx.length) % cyc)]);
      const n = Math.min(MAX_TICKS, cyc === 1 ? frames : frames + cyc);
      if (n < frames + (cyc === 1 ? 0 : cyc)) lossy.add('volume slide over a looping macro (loop cut)');
      idx = Array.from({ length: n }, (_, f) => wrap(f));
      loop = cyc === 1 || n < frames + cyc ? Math.min(frames, n) - 1 : frames;
    }
  }
  const bend = idx.map((_, f) => (per ? per(f) : 0));
  if (exact) { raw = true; exact.push(...idx.map((_, f) => (per ? per(f) : 0))); raw = false; }
  const reset = pick(MACRO_PHASE_RESET);
  // Phase reset (code 14) restarts the AY envelope; PT3 restarts it on each note, so only a reset after step 0 is lost.
  if (reset && reset.data.slice(1, reset.length).some((x) => x === 1) && w.some((x) => (x & 4) !== 0)) lossy.add('phase reset macro after the first step (envelope restart)');
  const out: number[] = [loop, idx.length];
  // The period auto.fur stands for: the arpeggio step the row's envelope command is written for (envStep), or off it.
  const envBase = arpAt ? arpAt.base[envStep(arpAt.loop, arpAt.base)] * 2 ** (-(auto?.off ?? 0) / 12) : basePeriod!;
  let envCut = arp !== undefined && auto !== undefined && !arpAt; // the envelope cannot follow the arpeggio
  for (const [f, t] of idx.entries()) {
    const tone = (toneShift + bend[f]) & 0xffff;
    const toneOn = (w[t] & 1) !== 0, envOn = (w[t] & 4) !== 0;
    // ay.cpp outVol = vol * macro / 15; with no slide the PT3 channel volume does that product.
    const vt = slide ? Math.floor(((volAt(at(f)) >> 8) * Math.max(0, Math.min(15, v[t]))) / 15) : v[t];
    // A silent frame masks its noise: the player lets every noise-enabled channel write the one noise register.
    const noiseOn = (w[t] & 2) !== 0 && (vt > 0 || envOn);
    // A vibrato or pitch macro moves the auto-envelope period on every tick (ay.cpp writes it whenever the frequency changes): with the
    // noise masked, bits 1-5 of the step are the player's signed envelope period offset (pt3player.asm CH_ENV).
    // shortcut: a step with noise on keeps the note's period (the bits hold the noise there), exact only with a player change.
    let eo = 0;
    if (auto && per && !noiseOn) {
      raw = true;
      const want = autoEnvPt3(auto, (baseAt(f) + per(f)) / envBase) - autoEnvPt3(auto);
      raw = false;
      eo = Math.max(-16, Math.min(15, want));
      if (arp && eo !== want) envCut = true;
    }
    const b0 = (envOn ? 0 : 0x01) | (noiseOn ? ((31 - n[t]) & 31) << 1 : (eo & 31) << 1);
    const b1 = (Math.max(0, Math.min(15, vt)) & 15) | (toneOn ? 0 : 0x10) | (noiseOn ? 0 : 0x80);
    out.push(b0, b1, tone & 0xff, tone >> 8);
  }
  if (envCut) lossy.add(ENV_ARP_LOSS);
  // A silent tail that the loop stays inside plays the same as one silent looping frame (keeps the 16 KB module small).
  let k = idx.length;
  while (k > 0 && (out[2 + (k - 1) * 4 + 1] & 15) === 0) k--;
  if (k < idx.length - 1 && out[0] >= k) { out.length = 2 + (k + 1) * 4; out[0] = k; out[1] = k + 1; }
  return out;
}

/** The bake in cands (PT3 sample bytes) that a bent bake b may share: same volume/mixer bytes, and on every frame its tone
 *  offset plays within near cents of the true pitch (base + exact(i), the unrounded period) or no further off than b
 *  itself; of those the one with the least summed cents error. undefined when none qualifies. A bake of another loop or
 *  length (the same macros baked at another tick rate after F0/FD/FE) qualifies only when no bake of b's shape does; it is
 *  compared frame by frame as both play, over the longer one and the lcm of both loops (capped at MAX_TICKS frames past it).
 *  env: the note's auto-envelope period (PT3 units), 0 for none. With it, a noise-masked frame may also hold another
 *  envelope period offset (bits 1-5 of the first byte) when that moves the envelope within near cents of b's. */
export function nearestBake(cands: number[][], b: number[], base: number | ((i: number) => number), exact: (i: number) => number, near: number, env = 0): number[] | undefined {
  // Byte j of the step x plays at frame i.
  const at = (x: number[], i: number, j: number): number => x[2 + 4 * stepAt(x[0], x[1], i) + j];
  const off = (x: number[], i: number): number => ((at(x, i, 2) | (at(x, i, 3) << 8)) << 16) >> 16;
  const baseAt = typeof base === 'number' ? (): number => base : base;
  const err = (x: number[], i: number): number => Math.abs(1200 * Math.log2(Math.max(1, baseAt(i) + off(x, i)) / Math.max(1, baseAt(i) + exact(i))));
  const eo = (x: number[], i: number): number => (((at(x, i, 0) >> 1) & 31) << 27) >> 27;
  // Cents between the envelope periods c and b play on frame i; Infinity when the first bytes differ in anything else.
  const envErr = (c: number[], i: number): number => {
    if (at(c, i, 0) === at(b, i, 0)) return 0;
    if (!env || (at(c, i, 0) & 1) !== (at(b, i, 0) & 1) || (at(b, i, 1) & 0x80) === 0) return Infinity;
    return Math.abs(1200 * Math.log2(Math.max(1, env + eo(c, i)) / Math.max(1, env + eo(b, i))));
  };
  const gcd = (x: number, y: number): number => (y ? gcd(y, x % y) : x);
  for (const same of [true, false]) {
    let best: number[] | undefined, bestErr = Infinity;
    for (const c of cands) {
      if ((c[0] === b[0] && c[1] === b[1]) !== same) continue;
      const lb = b[1] - b[0], lc = c[1] - c[0];
      const frames = same ? b[1] : Math.max(b[1], c[1]) + Math.min(MAX_TICKS, (lb * lc) / gcd(lb, lc));
      let sum = 0;
      for (let i = 0; i < frames && sum < Infinity; i++) {
        const e = err(c, i), ee = envErr(c, i);
        sum = ee <= near + 1e-9 && at(c, i, 1) === at(b, i, 1) && e <= Math.max(near, err(b, i)) + 1e-9 ? sum + e + ee : Infinity;
      }
      if (sum < bestErr) { best = c; bestErr = sum; }
    }
    if (best) return best;
  }
  return undefined;
}

/** Sample step playing at frame f of a note. */
const stepAt = (loop: number, len: number, f: number): number => (f < len ? f : loop + ((f - loop) % (len - loop)));
/** Noise periods a note hears: [sample step, R6] for every frame of the note whose step has noise on. r6: the chip's
 * noise register per Furnace tick from the note to the channel's next note. len, loop: the (unrolled) step count. */
function noiseFrames(b: number[], r6: number[], tickHz: number, len = b[1], loop = b[0]): [number, number][] {
  const r = tickHz / FRAME_HZ, out: [number, number][] = [];
  for (let f = 0; f < Math.max(1, Math.ceil(r6.length / r - 1e-9)); f++) {
    const s = stepAt(loop, len, f);
    if ((b[2 + stepAt(b[0], b[1], s) * 4 + 1] & 0x80) === 0) out.push([s, r6[Math.min(r6.length - 1, Math.floor(f * r + r / 2 + 1e-9))]]);
  }
  return out;
}
/** Frames of the note on which sample b writes another noise period than Furnace plays. */
const noiseMisses = (b: number[], r6: number[], tickHz: number): number =>
  noiseFrames(b, r6, tickHz).filter(([s, v]) => ((b[2 + s * 4] >> 1) & 31) !== v).length;
/** Sample b with the noise periods of r6. A loop whose noise steps hear more than one period is unrolled by whole cycles
 * until each step hears one (a song's noise pattern often repeats, so every loop of whole cycles is tried), or to the
 * steps within MAX_TICKS that miss the fewest frames. */
function bakeNoise(b: number[], r6: number[], tickHz: number): number[] {
  const [loop, len] = b, cyc = len - loop;
  let best: number[] = b, bestMiss = Infinity;
  for (let n = len; n <= MAX_TICKS; n += cyc) for (let from = n - cyc; from >= loop; from -= cyc) {
    const per = new Map<number, number>();
    for (const [s, v] of noiseFrames(b, r6, tickHz, n, from)) if (!per.has(s)) per.set(s, v);
    const out = [from, n];
    let held = -1; // steps the note never reaches keep the last period
    for (let s = 0; s < n; s++) {
      const at = 2 + stepAt(loop, len, s) * 4, on = (b[at + 1] & 0x80) === 0;
      held = per.get(s) ?? held;
      out.push(on && held >= 0 ? (b[at] & ~0x3e) | (held << 1) : b[at], b[at + 1], b[at + 2], b[at + 3]);
    }
    const miss = noiseMisses(out, r6, tickHz);
    if (miss < bestMiss) { best = out; bestMiss = miss; }
    if (bestMiss === 0) return best;
  }
  return best;
}

/** Smallest period P (ticks) and first tick s with slide[t] === slide[t + P] for every t >= s, when the curve repeats at
 * least twice past s and is not constant there; null otherwise. */
function slidePeriod(slide: VolSlide): { start: number; ticks: number } | null {
  const len = slide.length;
  for (let P = 2; 2 * P <= len; P++) {
    let s = len - P;
    while (s > 0 && slide[s - 1] === slide[s - 1 + P]) s--;
    if (len - s >= 2 * P && new Set(slide.slice(s, s + P)).size > 1) return { start: s, ticks: P };
  }
  return null;
}

/** True when any sample step plays the hardware envelope (b0 bit 0 clear). */
const sampleUsesEnv = (b: number[]): boolean => b.slice(2).some((x, i) => i % 4 === 0 && (x & 1) === 0);

/** Furnace arp macro step: fixed note (bit 30 or 31 set, note = v ^ 0x40000000) or a signed relative offset. */
const arpFixed = (v: number): boolean => ((v & 0xc0000000) >>> 0) === 0x40000000 || ((v & 0xc0000000) >>> 0) === 0x80000000;

/** PT3 ornament from an arp macro. An all-fixed macro becomes offsets from its first fixed note, which the caller plays
 * as the cell note (Furnace ignores the cell note then). */
function ornamentBytes(mac: FurnaceMacro, lossy: Lossy, tickHz: number): { bytes: number[]; fixed: number | null } {
  const data = mac.data.slice(0, mac.length);
  const fixedSteps = data.filter(arpFixed).length;
  const base = fixedSteps === data.length && data.length > 0 ? (data[0] ^ 0x40000000) | 0 : null;
  if (fixedSteps > 0 && base === null) lossy.add('arp macro mixing fixed and relative steps (fixed steps played as 0)');
  const ticks = macroSpan(mac);
  const steps = expand(mac, ticks, 0).map((x) => (arpFixed(x) ? (base === null ? 0 : ((x ^ 0x40000000) | 0) - base) : x | 0));
  const { idx, loop } = frameTicks(ticks, macroLoop(mac), tickHz, lossy, 'arp macro');
  return { bytes: [loop, idx.length, ...idx.map((t) => Math.max(-96, Math.min(96, steps[t])) & 0xff)], fixed: base };
}

/** Player rate for the ZX tape: 60 for songs whose base tick rate is 60 Hz (the player runs 6 ticks per 5 interrupts), else 50. */
export const playerHzFor = (m: FurnaceModule, subsong = 0): number => (Math.abs((m.subsongs[subsong]?.hz ?? 50) - 60) < 0.5 ? 60 : 50);

/** clock: the AY clock the module will play at (ZX 1773400; Vectrex 1500000 with the retuned tables of pt3Tables.ts).
 *  playerHz: player calls per second (50, or 60 for the ZX player's 60 Hz mode); frames in the result count player calls.
 *  cap: bytes the target has for the module (ZX: one bank; Vectrex: the cartridge after the player). */
export function furnaceToPt3(m: FurnaceModule, subsong = 0, title = '', author = '', clock = ZX_CLOCK, playerHz = 50, cap = ZX_BANK): Pt3Song {
  const prev = FRAME_HZ, prevCap = MODULE_CAP;
  FRAME_HZ = playerHz;
  MODULE_CAP = cap;
  try {
    const flat = straightenJumps(m, subsong, CHANNELS);
    const instruments = flat.m.instruments.map((x) => ({ ...x, macros: x.macros.map((mac) => plainMacro(mac, m.version)) }));
    const song = furnaceToPt3At({ ...flat.m, instruments }, subsong, title, author, clock);
    return { ...song, lossy: [...song.lossy, ...flat.lossy] };
  } finally { FRAME_HZ = prev; MODULE_CAP = prevCap; }
}

function furnaceToPt3At(m: FurnaceModule, subsong: number, title: string, author: string, clock: number): Pt3Song {
  // Glissando commands break the row skip runs, so a song near the cap can only fit with slides dropped on some channels.
  // Bent samples (pitch macro, vibrato) go first, those saving the fewest out-of-tune frames first, then slides: a lost bend is one note, a lost slide a channel.
  const masks = [7, 3, 5, 6, 1, 2, 4, 0];
  let last: unknown;
  let near = 0; // the NEAR_LADDER step fit builds with
  const sampleMemo: SampleMemo = new Map();
  // A song with more arpeggios than PT3 has ornaments keeps those that move the most frames, not the ones it plays first.
  const ornUses = new Map<string, number>();
  let ornKeep: Set<string> | undefined;
  let split = 2; // 2: rows cut at fast slides and at delayed effects (EC, ED, FC, E7), 1: only at delayed effects, 0: none. Cuts cost bytes.
  let carry = 7; // channels with slide pre-carry on (see glissando); its commands cost bytes, so a song near 16 KB may build better without some
  // Each build with the same build at another noiseCap, for withNoise.
  const again = new Map<Pt3Song, { built: Built; refit: (noiseCap: number) => Built | null; inStep: (resync: number, chains?: number, hold?: number) => Built | null }>();
  // Extra noise variants of a sample come last: they take only free slots and bytes, and never cost another loss.
  const withNoise = (song: Pt3Song): Pt3Song => {
    const { built, refit } = again.get(song)!;
    const others = (s: Pt3Song): string => s.lossy.filter((l) => !l.startsWith(NOISE_LOSS) && !l.startsWith(SHARE_LOSS)).join('|');
    if (!song.lossy.some((l) => l.startsWith(NOISE_LOSS))) return song;
    for (let cap = MAX_SAMPLES - built.samples; cap > 0; cap--) {
      const t = refit(cap);
      if (t && others(t.song) === others(song)) return t.song;
    }
    return song;
  };
  // share: tails play the end of another sample; its position commands cost bytes, so a song past the cap is built without them.
  const fit = (mask: number, room?: Room, bentKeep = new Set<string>(), noiseCap = 0, share = true): Built | null => {
    const at = [near, carry, split] as const;
    const build = (resync?: number, chains?: number, hold?: number): Built | null => {
      try { return buildPt3(m, subsong, title, author, mask, clock, room, bentKeep, noiseCap, at[0], at[1], sampleMemo, at[2], resync, chains, hold, share, { keep: ornKeep }); } catch (e) {
        if (!(e instanceof Error) || !e.message.startsWith('The PT3 module is')) throw e;
        last = e;
        return null;
      }
    };
    const built = build();
    if (!built && share) return fit(mask, room, bentKeep, noiseCap, false);
    if (built) again.set(built.song, { built, refit: (cap) => fit(mask, room, bentKeep, cap), inStep: build });
    return built;
  };
  // This build only counts: with more ornaments than the format holds its bytes are no valid module.
  try { buildPt3(m, subsong, title, author, 7, clock, undefined, undefined, 0, 0, 7, sampleMemo, split, undefined, 0, GLISS_REUSE_CENTS, true, { uses: ornUses }); } catch (e) {
    if (!(e instanceof Error) || !e.message.startsWith('The PT3 module is')) throw e;
  }
  if (ornUses.size > MAX_ORNAMENTS) ornKeep = new Set([...ornUses].sort((a, b) => b[1] - a[1]).slice(0, MAX_ORNAMENTS).map(([k]) => k));
  // Release tails only take the sample and ornament slots the song leaves free, and only while the module fits.
  const withTails = (mask: number): Pt3Song | null => {
    const base = fit(mask);
    if (!base) return null;
    const orns = Math.max(0, MAX_ORNAMENTS + 1 - base.orns);
    // The free slots go to the tails that the most notes release into (counted in the base build, where all are cut).
    // A tail that is the end of a heavier one plays from its sample (see tailStart) and needs no slot.
    const ranked = [...base.tailUses].sort((a, b) => b[1] - a[1]).map(([k]) => k)
      .filter((k, i, a) => !a.slice(0, i).some((h) => tailStart(bytesOfKey(h), bytesOfKey(k)) >= 0));
    // Tails and baked vibrato notes share the free slots (vibrato fills what the k tails leave): keep the split that
    // cuts or detunes the fewest notes.
    let out = base.song, lost = lostNotes(base.song);
    for (let k = Math.min(MAX_SAMPLES - base.samples, ranked.length); k >= 0 && lost > 0; k--) {
      const room: Room | undefined = k > 0 ? { samples: k, orns, keys: new Set(ranked.slice(0, k)) } : undefined;
      const t = room ? fit(mask, room) : base;
      if (!t) continue;
      let c = lostNotes(t.song);
      if (c < lost) { out = t.song; lost = c; }
      // Fill every free slot with the bent samples (pitch macro, vibrato, E5) that save the most frames heard over BENT_CENTS
      // off, counted in t where all are dropped; identical bakes share one key. A kept sample can free its plain fallback: refill until none is left.
      const vibs = [...t.bentFrames].sort((a, b) => b[1] - a[1]).map(([k]) => k);
      let v = Math.min(vibs.length, MAX_SAMPLES - t.samples), tooBig = Infinity;
      while (v > 0) {
        const tv = fit(mask, room, new Set(vibs.slice(0, v)));
        if (!tv) { tooBig = v--; continue; } // past 16 KB: drop the lightest
        c = lostNotes(tv.song);
        if (c < lost) { out = tv.song; lost = c; }
        const more = Math.min(vibs.length, tooBig - 1, v + MAX_SAMPLES - tv.samples);
        if (more <= v) break;
        v = more;
      }
    }
    return out;
  };
  // A cut tail silences the release and a dropped bend (pitch macro or vibrato) detunes a note: each bent-sample slot given up for tails
  // must save more cut notes than it detunes.
  // A cut tail goes silent, which counts double against a detuned note.
  const lostNotes = (s: Pt3Song): number => s.lossy.reduce((n, l) => n + (/^(macro release tail \(no free PT3|pitch macro on some notes|vibrato or E5 pitch on some notes \(dropped|noise period on some notes \(sample shared)/.test(l) ? (l.startsWith('macro') ? 2 : 1) * Number(l.slice(l.lastIndexOf(':') + 1)) : 0), 0);
  const dropped = (s: Pt3Song): number => s.lossy.reduce((n, l) => n + (/^(pitch macro on some notes|vibrato or E5 pitch on some notes \(dropped)/.test(l) ? Number(l.slice(l.lastIndexOf(':') + 1)) : 0), 0);
  /** The chosen build with its drifting samples put back in step where bytes and sample slots are left, at no other loss. */
  const inStep = (song: Pt3Song): Pt3Song => {
    const { built, inStep: build } = again.get(song)!;
    const slides = song.lossy.filter((l) => l.startsWith('pitch slides on channel'));
    const others = (s: Pt3Song): string => s.lossy.filter((l) => !l.startsWith(DRIFT_LOSS) && !l.startsWith(SHARE_LOSS)).join('|');
    const drift = (s: Pt3Song): number => Number(s.lossy.find((l) => l.startsWith(DRIFT_LOSS))?.split(': ').pop() ?? 0);
    let made = build(Infinity) ?? built, out = made.song, args: [number, number?] = [Infinity, undefined];
    const plain = others(out);
    if (drift(out) > 0) for (const chains of new Set([MAX_SAMPLES - built.samples, 0])) for (const min of [1, 2, 4, 8, 16, 32]) {
      const b = build(min, chains), t = b?.song;
      if (!b || !t || others(t) !== plain) continue;
      if (drift(t) < drift(out)) { made = b; out = t; args = [min, chains]; }
      break;
    }
    const tight = build(...args, GLISS_TIGHT_CENTS);
    if (tight && others(tight.song) === plain && drift(tight.song) <= drift(out)) { made = tight; out = tight.song; }
    out.lossy.push(...slides);
    if (made.slideBad > 0) out.lossy.push(`pitch slide more than ${GLISS_REUSE_CENTS} cents off on some frames (PT3 slides move in whole period steps): ${made.slideBad}`);
    return out;
  };
  const search = (): { song: Pt3Song; mask: number } | null => {
    for (const mask of masks) {
      // Near bakes share a slot only while bent samples are still dropped: each share detunes its notes a little.
      let out: Pt3Song | null = null, best = 0;
      for (const n of NEAR_LADDER) {
        near = n;
        const t = withTails(mask);
        if (t && (!out || dropped(t) < dropped(out))) { out = t; best = n; }
        if (!out || dropped(out) === 0) break;
      }
      near = best;
      if (!out) continue;
      out = withNoise(out);
      if (mask !== 7) for (let ch = 0; ch < 3; ch++) if (!((mask >> ch) & 1)) out.lossy.push(`pitch slides on channel ${ch + 1} (dropped so the module fits ${MODULE_CAP} bytes)`);
      return { song: out, mask };
    }
    return null;
  };
  // The pre-carry commands cost bytes: a song at the 16 KB cap may fit better with it on some channels only. Every carry
  // mask is tried and the best kept: slides first, then bends, then slide frames out of tune (heard), then cut tails (a
  // release a little shorter, Drifting in Colour: carry on ch2 only keeps its E1 in tune and drops fewer bends).
  const rank = (r: { song: Pt3Song; mask: number }): number[] => [masks.indexOf(r.mask), dropped(r.song), again.get(r.song)!.built.slideBad, lostNotes(r.song)];
  const better = (x: number[], y: number[]): boolean => { const k = x.findIndex((v, i) => v !== y[i]); return k >= 0 && x[k] < y[k]; };
  let top: { song: Pt3Song; mask: number } | null = null;
  for (split = 2; split >= 0; split--) {
    // Row cuts go before any slide does: no use searching with cuts that leave no room for the slides.
    carry = 0; near = 0;
    if (split > 0 && !fit(7)) continue;
    for (const c of [7, 0, 1, 2, 4, 6, 5, 3]) {
      carry = c;
      const t = search();
      if (t && (!top || better(rank(t), rank(top)))) top = t;
      if (c === 7 && t && t.mask === 7 && lostNotes(t.song) === 0) break;
    }
    if (top?.mask === 7) break;
  }
  if (top) return inStep(top.song);
  throw last;
}

const bytesOfKey = (k: string): number[] => k.split(',').map(Number);

/** The position from which sample x plays every frame of sample b, or -1. */
export function tailStart(x: number[], b: number[]): number {
  const lx = x[1] - x[0], lb = b[1] - b[0], n = Math.max(x[1], b[1]) + (lx * lb) / gcd(lx, lb);
  for (let q = 0; q < x[1]; q++) {
    let k = 0;
    while (k < n && [0, 1, 2, 3].every((j) => x[2 + 4 * stepAt(x[0], x[1], q + k) + j] === b[2 + 4 * stepAt(b[0], b[1], k) + j])) k++;
    if (k === n) return q;
  }
  return -1;
}

/** Lossy item for notes that share a sample with another noise period. */
const NOISE_LOSS = 'noise period on some notes';

/** Free sample and ornament slots a build may give to release tails. */
interface Room { samples: number; orns: number; keys?: Set<string> }
/** uses: filled with the frames each ornament (by bytes) moves off the note, all ornaments built; keep: the ones that get a slot. */
interface OrnPlan { uses?: Map<string, number>; keep?: Set<string> }
/** tailUses: notes released into each tail sample (by sample bytes), cut or not. */
/** bentFrames: out-of-tune frames each bent sample (pitch macro, vibrato or E5; by sample bytes) saves, kept or not. */
/** slideBad: slide frames played over GLISS_REUSE_CENTS off the Furnace pitch. */
interface Built { song: Pt3Song; samples: number; orns: number; tailUses: Map<string, number>; bentFrames: Map<string, number>; slideBad: number }

/** resync (last build only): sample position commands put a sample that drifts back in step on rows where that saves at
 *  least this many frames; undefined does not measure the drift. chains: sample slots for the frames past the first 64.
 *  hold: cents a running slide command may be off before a row gets its own. */
/** sampleBytes results shared by the builds of one furnaceToPt3 call (see bytesOf in buildPt3). */
type SampleMemo = Map<string, { bytes: number[]; adds: [string, number][]; exact: number[] }>;

/** A note's bake over its whole cycle, the PT3 period its tone offsets add to, and whether any frame plays noise. */
interface Truth { long: number[]; base: number; noisy: boolean }

/** One channel row before packing: inline ops, the note byte (0xd0 = none), then the special command arguments. */
type Pt3Row = { ops: number[]; note: number; args: number[] };

/** The fewest bytes that play these rows: a row count (0xB1 n) holds until the next one, so where a run differs from its
 *  neighbours an empty row (0xD0, one byte) can cost less than two new counts (two bytes each). */
export function packRows(rows: Pt3Row[]): number[] {
  const n = rows.length, at = (r: number, s: number): number => r * (n + 1) + s;
  // run[r]: rows from r to the next one that holds something. cost[at(r, s)]: bytes from row r on with count s set (0: none yet).
  const run = new Array<number>(n).fill(1), cost = new Array<number>((n + 1) * (n + 1)).fill(0), pick = [...cost];
  for (let r = n - 1; r >= 0; r--) {
    if (r + 1 < n && rows[r + 1].ops.length === 0 && rows[r + 1].note === 0xd0) run[r] = run[r + 1] + 1;
    let best = Infinity, to = 1;
    for (let k = 1; k <= run[r]; k++) if (cost[at(r + k, k)] <= best) { best = cost[at(r + k, k)]; to = k; }
    const own = rows[r].ops.length + 1 + rows[r].args.length;
    for (let s = 0; s <= n; s++) {
      const keep = s > 0 && s <= run[r] ? cost[at(r + s, s)] : Infinity;
      pick[at(r, s)] = keep <= best + 2 ? s : to;
      cost[at(r, s)] = own + Math.min(keep, best + 2);
    }
  }
  const out: number[] = [];
  for (let r = 0, s = 0; r < n; r += s) {
    const k = pick[at(r, s)];
    if (k !== s) out.push(0xb1, k);
    s = k;
    out.push(...rows[r].ops, rows[r].note, ...rows[r].args);
  }
  return [...out, 0];
}

function buildPt3(m: FurnaceModule, subsong: number, title: string, author: string, slideMask: number, clock: number, room: Room = { samples: 0, orns: 0 }, bentKeep = new Set<string>(), noiseCap = MAX_SAMPLES, near = 0, carry = 7, sampleMemo: SampleMemo = new Map(), split = 2, resync?: number, chains = 0, hold = GLISS_REUSE_CENTS, shareTails = true, ornPlan: OrnPlan = {}): Built {
  const lossy = new Lossy();
  let slideBad = 0;
  // sampleBytes by its arguments (macros by content: each build makes its own sustained copies), with the lossy items it adds.
  let drifts = false; // the bake bytesOf returned last does not fit 64 frames
  const macroKeys = new WeakMap<FurnaceMacro[], string>();
  const bytesOf = (macros: FurnaceMacro[], to: Lossy, hz: number, shift: number, mode: number, base: number | undefined, linear: boolean, slide: VolSlide | undefined, vib: Vib | undefined, exact?: number[], auto?: AutoEnv, long = false, arp?: ArpBase): number[] => {
    let mk = macroKeys.get(macros);
    if (mk === undefined) { mk = JSON.stringify(macros); macroKeys.set(macros, mk); }
    const key = JSON.stringify([mk, hz, shift, mode, base, linear, slide, vib, !!exact, auto, long, arp]);
    let hit = sampleMemo.get(key);
    if (!hit) {
      const l = new Lossy(), ex: number[] = [];
      if (long) MAX_TICKS = LONG_TICKS;
      try { hit = { bytes: sampleBytes(macros, l, hz, shift, mode, base, linear, slide, vib, exact ? ex : undefined, auto, arp), adds: l.entries(), exact: ex }; } finally { MAX_TICKS = PT3_TICKS; }
      sampleMemo.set(key, hit);
    }
    drifts = hit.adds.some(([k]) => LONG_ITEM.test(k));
    for (const [k, n] of hit.adds) if (!LONG_ITEM.test(k)) to.add(k, n);
    exact?.push(...hit.exact);
    return [...hit.bytes];
  };
  const s = m.subsongs[subsong];
  if (!s) throw new Error(`subsong ${subsong} missing`);
  for (const l of compatFlagLosses(m, subsong, CHANNELS, ['compatibleArpeggio', 'arpNonPorta', 'brokenShortcutSlides', 'ignoreDuplicateSlides', 'stopPortaOnNoteOff', 'e1e2StopOnSameNote', 'e1e2AlsoTakePriority', 'brokenSpeedSel', 'limitSlides', 'legacyVolumeSlides', 'continuousVibrato', 'oneTickCut', 'arp0Reset', 'noSlidesOnFirstTick', 'buggyPortaAfterSlide', 'rowResetsArpPos', 'resetArpPhaseOnNewNote', 'loopModality', 'oldSampleOffset'])) lossy.add(l);
  if (m.systems[0] !== AY8910 && m.systems[0] !== AY8930) throw new Error(`first chip is system ${m.systems[0]}, not an AY`);
  if (m.systems[0] === AY8930) lossy.add('AY8930 enhanced mode (played as AY-3-8910)');
  const srcClock = furnaceAyClock(m.chipFlags?.[0], m.systems[0] === AY8930);
  for (const sys of m.systems.slice(1)) lossy.add(`second chip system ${sys} (channels dropped; one AY only)`);
  if (m.subsongs.length > 1) lossy.add('other subsongs (only one exported)');
  const baseHz = s.hz > 0 ? s.hz : FRAME_HZ;
  const tickHz = s.virtualTempo > 0 && s.virtualTempoD > 0 ? (baseHz * s.virtualTempo) / s.virtualTempoD : baseHz;
  const srcCell = (ch: number, o: number, r: number): FurnacePatternCell | undefined => m.patterns.get(`${subsong}_${ch}_${s.orders[ch]?.[o]}`)?.rows[r];

  const srcLen: number[] = [];
  let loopOrder = 0, endOrder = s.ordersLen, stops = false;
  for (let o = 0; o < endOrder; o++) {
    let len = s.patLen;
    for (let r = 0; r < s.patLen && len === s.patLen; r++) {
      const fx = Array.from({ length: CHANNELS }, (_, ch) => srcCell(ch, o, r)?.effects ?? []).flat();
      // FF: the engine stops when the row that holds it has played (playback.cpp shallStopSched).
      if (fx.some((e) => e.type === 0xff)) { len = r + 1; endOrder = o + 1; stops = true; continue; }
      const to = rowJump(fx, Number(m.compatFlags?.jumpTreatment ?? 0), ignoresNextOrder(m, subsong, o)).order;
      if (to !== -1) len = r + 1;
      if (to >= 0 && to <= o) { loopOrder = to; endOrder = o + 1; }
    }
    srcLen.push(len);
  }

  // Samples and ornaments, deduplicated by content. Instruments keep their macros; samples are made per tone shift.
  const samples: number[][] = [], ornaments: number[][] = [[0, 1, 0]];
  const sampleKey = new Map<string, number>(), ornKey = new Map<string, number>([['0,1,0', 0]]);
  const addOrnament = (b: number[], report = true): number => {
    const k = b.join(',');
    const hit = ornKey.get(k);
    if (hit !== undefined) return hit;
    if (!ornPlan.uses && (ornaments.length > MAX_ORNAMENTS || (ornPlan.keep && !ornPlan.keep.has(k)))) { if (report) lossy.add(ORN_LOSS); return 0; }
    ornaments.push(b); ornKey.set(k, ornaments.length - 1);
    return ornaments.length - 1;
  };
  // semi: an arp macro that holds one step moves the note instead of taking an ornament slot; held: the same instrument
  // with that step in an ornament, for the notes that cannot move (semiFree).
  interface Ins { macros: FurnaceMacro[]; orn: number; fixed: number | null; semi: number; held?: () => Ins; lostOrn?: boolean }
  // lostOrn: the arp macro has no ornament slot; each note that plays it is reported.
  const withOrn = (macros: FurnaceMacro[], b: number[], fixed: number | null): Ins => {
    const orn = addOrnament(b, false);
    return { macros, orn, fixed, semi: 0, lostOrn: orn === 0 && b.slice(2).some((x) => x !== 0) };
  };
  const insOf = (macros: FurnaceMacro[]): Ins => {
    const arp = macros.find((x) => x.code === MACRO_ARP && x.length > 0);
    const o = arp ? ornamentBytes(arp, lossy, tickHz) : null;
    const step = o ? (o.bytes[2] << 24) >> 24 : 0;
    // Period slides, and old arp macros (they replace a 00 arpeggio), keep the step apart from the note.
    if (o && o.fixed === null && step !== 0 && linear && !flags.oldArpStrategy && o.bytes.slice(2).every((x) => x === o.bytes[2])) {
      let held: Ins | undefined;
      return { macros: macros.filter((x) => x !== arp), orn: 0, fixed: null, semi: step, held: () => (held ??= withOrn(macros, o.bytes, null)) };
    }
    return o ? withOrn(macros, o.bytes, o.fixed) : { macros, orn: 0, fixed: null, semi: 0 };
  };
  const insCache = new Map<number, Ins>(), tailCache = new Map<number, Ins | 'cut' | null>();
  const instrument = (i: number): Ins => {
    const hit = insCache.get(i);
    if (hit) return hit;
    const e = insOf((m.instruments[i]?.macros ?? []).map((x) => sustain(x)));
    insCache.set(i, e);
    return e;
  };
  let tailSamples = 0, tailOrns = 0;
  const tailUses = new Map<string, number>();
  /** The instrument's macros past note release; null when releasing changes nothing, 'cut' when its ornament has no free slot. */
  const releaseIns = (i: number): Ins | 'cut' | null => {
    if (!tailCache.has(i)) {
      const t = releaseTail(m.instruments[i]?.macros ?? []);
      const arp = t?.find((x) => x.code === MACRO_ARP && x.length > 0);
      const steps = arp?.data.slice(0, arp.length) ?? [0];
      const flat = (xs: number[]): number | null => (xs.length > 0 && xs.every((x) => x === xs[0] && !arpFixed(x)) ? xs[0] | 0 : null);
      // shortcut: an arp tail flat after its replayed held step skips that one frame instead of taking an ornament slot.
      const semi = flat(steps) ?? flat(steps.slice(1));
      const o = arp && semi === null ? ornamentBytes(arp, lossy, tickHz) : null;
      const known = o ? ornKey.get(o.bytes.join(',')) : 0;
      // shortcut: a fixed-note arp tail is cut; upgrade when a song releases into one.
      const orn = o?.fixed != null ? -1 : known ?? (o && tailOrns < room.orns ? (tailOrns++, addOrnament(o.bytes)) : -1);
      tailCache.set(i, !t ? null : orn >= 0 ? { macros: t, orn, fixed: null, semi: semi ?? 0 } : 'cut');
    }
    return tailCache.get(i) ?? null;
  };
  // A pitch macro bends by a fraction of the note's period, so its samples are made per note (n: PT3 note played).
  // A bent sample not in bentKeep (or past the sample limit) falls back to the unbent sample.
  let noiseUsed = 0;
  // Bytes of the bent sample the last sampleFor call asked for ('' = none); the frames it plays per channel.
  let lastBent = '';
  // Per bent sample frame: 1 when the unbent fallback plays it more than BENT_CENTS off. bentFrames sums those over the
  // frames each bent sample plays (bentOpen: sample, start frame, start position per channel).
  const bentEnv = new Set<string>(); // bent bakes weighed with an envelope that is heard
  const bentBad = new Map<string, number[]>(), bentFrames = new Map<string, number>();
  const bentOpen: ([string, number, number] | undefined)[] = [];
  // Bent bakes by their own bytes -> the earlier bake of the same shape (bentNear) that plays closest to the true pitch
  // (exact: unrounded period per frame), among those within near cents of it on every frame, or no further off than the
  // note's own bake; those share its key, its slot and its bentFrames weight.
  const bentCanon = new Map<string, number[]>(), bentNear: number[][] = [];
  const bentOff = new Set<string>(); // bent bakes whose shared sample plays further off than their own (SHARE_LOSS)
  const nearBake = (b: number[], base: (i: number) => number, exact: (i: number) => number, env: number): number[] => nearestBake(bentNear, b, base, exact, near, env) ?? (bentNear.push(b), b);
  /** Frame index a sample of this loop and length plays at position q. */
  const wrap = (loop: number, len: number, q: number): number => (q < len ? q : len <= loop ? len - 1 : loop + ((q - len) % (len - loop)));
  const bentPlay = (ch: number, f: number, k = '', pos = 0): void => {
    const o = bentOpen[ch], bad = o && bentBad.get(o[0]);
    if (o && bad) {
      const loop = bad[0], len = bad.length - 1;
      let n = 0;
      for (let i = 0, q = o[2]; i < f - o[1]; i++, q++) n += bad[1 + wrap(loop, len, q)];
      const ck = bentCanon.get(o[0])?.join(',') ?? o[0];
      bentFrames.set(ck, (bentFrames.get(ck) ?? 0) + n);
    }
    bentOpen[ch] = k ? [k, f, pos] : undefined;
  };
  const noiseVariants = new Map<string, number[]>(); // sample bytes before bakeNoise -> sample indexes
  // Baked vibrato samples per instrument and per vibrato setting: [PT3 note, sample index].
  const vibNear = new Map<Ins, Map<string, [number, number, number][]>>(); // note, sample, AutoEnv.off
  // cut (a release tail): 0 when the tail has no free sample slot.
  /** Silent frames (envelope, tone and noise masked, volume 0), one by default, else as many and with the same loop as
   *  sample like, so its position runs on unheard; 0 when no sample slot is free. */
  const silentSample = (like?: number[]): number => {
    const len = like?.[1] ?? 1;
    const b = [like?.[0] ?? 0, len, ...Array.from({ length: len }, () => [0x01, 0x90, 0, 0]).flat()], k = b.join(','), hit = sampleKey.get(k);
    if (hit !== undefined) return hit;
    if (samples.length >= MAX_SAMPLES) return 0;
    samples.push(b); sampleKey.set(k, samples.length);
    return samples.length;
  };
  // The bake the last sampleFor call asked for, long enough to hold its whole cycle; null when 64 frames hold it.
  // AutoEnv.off of the bake the last sampleFor call returned; null when that sample does not follow the ornament step by step.
  let bakedOff: number | null = null;
  let tailAt = 0; // the position a release tail starts at in the sample the last sampleFor call returned
  let truth: Truth | null = null, chained = 0, drift = 0;
  /** Frames of the n from truth frame `from` on that sample b, started at position pos, plays out of step. */
  const outOfStep = (tr: Truth, from: number, b: number[], pos: number, n: number): number => {
    let bad = 0;
    for (let k = 0; k < n; k++) {
      const i = 2 + 4 * stepAt(b[0], b[1], pos + k), j = 2 + 4 * stepAt(tr.long[0], tr.long[1], from + k);
      const heard = (x: number[], at: number): boolean => (x[at + 1] & 15) > 0 || (x[at] & 1) === 0;
      if (!heard(tr.long, j)) { if (heard(b, i)) bad++; continue; }
      const per = (x: number[], at: number): number => Math.max(1, tr.base + (((x[at + 2] | (x[at + 3] << 8)) << 16) >> 16));
      if (b[i + 1] !== tr.long[j + 1] || (b[i] & 1) !== (tr.long[j] & 1) || Math.abs(1200 * Math.log2(per(b, i) / per(tr.long, j))) > Math.max(DRIFT_CENTS, near)) bad++;
    }
    return bad;
  };
  /** A sample that plays the truth from frame `from` on: its own cycle when that fits, else the next 64 frames. 0: no free slot. */
  const chainSample = (tr: Truth, from: number): number => {
    const [loop, len] = tr.long, lead = Math.max(0, loop - from), fits = lead + len - loop <= MAX_TICKS;
    const n = fits ? lead + len - loop : MAX_TICKS;
    const b = [fits ? lead : n - 1, n, ...Array.from({ length: n }, (_, k) => { const j = 2 + 4 * stepAt(loop, len, from + k); return tr.long.slice(j, j + 4); }).flat()];
    const k = b.join(','), hit = sampleKey.get(k);
    if (hit !== undefined) return hit;
    if (chained >= chains || samples.length >= MAX_SAMPLES) return 0;
    chained++; samples.push(b); sampleKey.set(k, samples.length);
    return samples.length;
  };
  const sampleFor = (ins: Ins, shift: number, psg: number, n: number, slide?: VolSlide, bend = true, cut = false, vib?: Vib, r6?: number[], auto?: AutoEnv, hz = tickHz, orn?: { bytes: number[]; semi: number }, envHeard = false): number => {
    if (bend) lastBent = '';
    tailAt = 0;
    bakedOff = null;
    const mode = ins.macros.some((x) => x.code === MACRO_WAVE && x.length > 0) ? 1 : psg;
    const vibOn = vib !== undefined && (vib.pitch !== 0 || (vib.depth > 0 && vib.rate > 0));
    const pm = ins.macros.some((x) => x.code === MACRO_PITCH && x.length > 0);
    const bends = bend && (vibOn || pm);
    // The periods the ornament's steps play (semi: a release tail plays its note that many semitones off n).
    const periods = (orn ? orn.bytes.slice(2) : [0]).map((x) => pt3Period(tune, Math.max(0, Math.min(95, n + (linear ? (orn?.semi ?? 0) + ((x << 24) >> 24) : 0))), clock) + shift);
    const arp = bends && linear && orn && periods.some((x) => x !== periods[0]) ? { loop: orn.bytes[0], base: periods } : undefined;
    if (arp) bakedOff = auto?.off ?? 0;
    const base = !bends ? undefined : arp ? pt3Period(tune, Math.max(0, Math.min(95, n)), clock) + shift : periods[0];
    const baseAt = (i: number): number => (arp ? arp.base[stepAt(arp.loop, arp.base.length, i + (vib?.skew ?? 0))] : base!) - shift;
    const exact: number[] = [];
    const plain = bytesOf(ins.macros, lossy, hz, shift, mode, base, linear, slide, bends && vibOn ? vib : undefined, exact, bends ? auto : undefined, false, arp);
    truth = null;
    if (drifts && resync !== undefined) {
      const long = bytesOf(ins.macros, new Lossy(), hz, shift, mode, base, linear, slide, bends && vibOn ? vib : undefined, undefined, bends ? auto : undefined, true, arp);
      truth = { long, base: pt3Period(tune, Math.max(0, Math.min(95, n)), clock), noisy: long.slice(2).some((x, i) => i % 4 === 1 && (x & 0x80) === 0) };
    }
    // The noise period is chip state (see noiseTimeline): the same sample may need another period on another note. Its
    // first variant takes the slot of the plain sample; the next ones are extra, up to noiseCap.
    const pk = plain.join(','), variants = noiseVariants.get(pk) ?? [];
    const missed = (i: number): number => noiseMisses(samples[i - 1], r6 ?? [0], hz);
    const near = r6 ? variants.reduce((a, i) => (a === 0 || missed(i) < missed(a) ? i : a), 0) : 0;
    let b = r6 && !(near && missed(near) === 0) ? bakeNoise(plain, r6, hz) : plain;
    // An extra variant competes with bent samples for the free slots by the frames it saves over the nearest variant
    // (bentFrames key 'n' + its bytes): it is baked when the fill keeps that key, or within noiseCap.
    const nk = near ? `n${b.join(',')}` : '';
    if (nk) bentFrames.set(nk, (bentFrames.get(nk) ?? 0) + missed(near) * NOISE_WEIGHT);
    if (near && (missed(near) === 0 || (noiseUsed >= noiseCap && !bentKeep.has(nk)) || samples.length >= MAX_SAMPLES)) {
      if (missed(near) > 0) lossy.add(`${NOISE_LOSS} (sample shared with the nearest one)`);
      if (cut) tailUses.set(pk, (tailUses.get(pk) ?? 0) + 1);
      return near;
    }
    if (r6 && noiseMisses(b, r6, hz) > 0) lossy.add(`${NOISE_LOSS} (changes do not fit ${MAX_TICKS} frames)`);
    let k = b.join(',');
    if (bends) {
      lastBent = k;
      const weigh = !bentBad.has(k), weighEnv = envHeard && auto !== undefined && !bentEnv.has(k);
      if (weigh || weighEnv) {
        if (weighEnv) bentEnv.add(k);
        // Without the bake the envelope stays on the row's period: a frame it is then off by counts like a frame of tone.
        const row = auto ? autoEnvPt3(auto) : 0;
        const envMiss = (x: number[], i: number): boolean => (x[3 + 4 * i] & 0x80) !== 0 && Math.abs(1200 * Math.log2(Math.max(1, row + ((x[2 + 4 * i] << 26) >> 27)) / Math.max(1, row))) > BENT_CENTS;
        const flat = bytesOf(ins.macros, new Lossy(), hz, shift, mode, undefined, linear, slide, undefined);
        const tone = (x: number[], i: number): number => (((x[4 + 4 * i] | (x[5 + 4 * i] << 8)) << 16) >> 16) + baseAt(i);
        bentBad.set(k, [b[0], ...Array.from({ length: b[1] }, (_, i) => Number(Math.abs(1200 * Math.log2(Math.max(1, tone(flat, wrap(flat[0], flat[1], i))) / Math.max(1, tone(b, i)))) > BENT_CENTS) + Number(weighEnv && envMiss(b, i)))]);
      }
      if (weigh) {
        const truePeriod = (i: number): number => shift + exact[wrap(plain[0], plain[1], i)], env = auto ? autoEnvPt3(auto) : 0;
        const shared = nearBake(b, baseAt, truePeriod, env);
        if (!nearestBake([shared], b, baseAt, truePeriod, 0, env)) bentOff.add(k);
        bentCanon.set(k, shared);
      }
      b = bentCanon.get(k)!; k = b.join(',');
    }
    const reportShare = (): void => { if (bends && bentOff.has(lastBent)) lossy.add(SHARE_LOSS); };
    const hit = sampleKey.get(k);
    if (hit !== undefined) { reportShare(); return hit; }
    const add = (): number => {
      reportShare();
      samples.push(b); sampleKey.set(k, samples.length);
      if (r6) noiseVariants.set(pk, [...variants, samples.length]);
      return samples.length;
    };
    if (near) { if (!bentKeep.has(nk)) noiseUsed++; return add(); }
    const vk = !pm && bends ? JSON.stringify([shift, mode, slide, vib, cut, orn]) : '';
    if (bends && (!bentKeep.has(k) || samples.length >= MAX_SAMPLES)) {
      // Vibrato/E5 bends by a fraction of the period, so the sample baked for a note k semitones away bends this one
      // by 2^(k/12) times the right amount: under an octave away that is closer than the unbent note.
      const nearVib = vk ? vibNear.get(ins)?.get(vk)?.reduce<[number, number, number] | null>((a, c) => (Math.abs(c[0] - n) <= 3 && (!a || Math.abs(c[0] - n) < Math.abs(a[0] - n)) ? c : a), null) : null;
      if (nearVib) { lossy.add('vibrato or E5 pitch on some notes (sample shared with the nearest baked note)'); truth = null; if (arp) bakedOff = nearVib[2]; return nearVib[1]; }
      lossy.add(pm ? 'pitch macro on some notes (dropped so the module fits)' : 'vibrato or E5 pitch on some notes (dropped so the module fits)');
      return sampleFor(ins, shift, psg, n, slide, false, cut, undefined, r6, undefined, hz);
    }
    if (cut) tailUses.set(pk, (tailUses.get(pk) ?? 0) + 1);
    // A release that decays like the end of a sample already there starts inside that one and takes no slot.
    if (cut && !drifts && shareTails) {
      const kept = r6 || tailSamples >= room.samples || samples.length >= MAX_SAMPLES ? [] : [...room.keys ?? []].filter((x) => !sampleKey.has(x)).map(bytesOfKey);
      for (const [i, x] of [...samples, ...kept].entries()) {
        const q = tailStart(x, b);
        if (q < 0) continue;
        tailAt = q;
        if (i < samples.length) return i + 1;
        tailSamples++; samples.push(x); sampleKey.set(x.join(','), samples.length);
        return samples.length;
      }
    }
    // room holds the tails of the build without bends, so it does not know a bent tail; bentKeep has already given it a slot.
    const tailKept = cut && bends;
    if (cut && !tailKept && (tailSamples >= room.samples || samples.length >= MAX_SAMPLES || (room.keys && !room.keys.has(pk)))) return 0;
    if (cut && !tailKept) tailSamples++;
    if (samples.length >= MAX_SAMPLES) { lossy.add(`samples past ${MAX_SAMPLES} (sample ${MAX_SAMPLES} reused)`); return MAX_SAMPLES; }
    add();
    if (vk) {
      const byIns = vibNear.get(ins) ?? new Map<string, [number, number, number][]>();
      vibNear.set(ins, byIns.set(vk, [...(byIns.get(vk) ?? []), [n, samples.length, auto?.off ?? 0]]));
    }
    return samples.length;
  };

  // Effect 0xy (arpeggio, sticky until 000): steps 0,x,y of arpLen ticks each, resampled to 50 Hz frames. arpLen is the
  // channel's arp speed: subsong arpLen at start, E0xx from its row on (playback.cpp 1379; all channels with arpSpeedGlobal).
  const arpOrn = new Map<number, number>();
  const arpOrnament = (v: number, arpLen: number): number => {
    const hit = arpOrn.get(v * 256 + arpLen);
    if (hit !== undefined) return hit;
    const steps = [0, v >> 4, v & 15];
    const { idx, loop } = frameTicks(3 * arpLen, 0, tickHz, lossy, 'effect 00 arpeggio');
    const o = addOrnament([loop, idx.length, ...idx.map((t) => steps[Math.floor(t / arpLen)])]);
    arpOrn.set(v * 256 + arpLen, o);
    return o;
  };
  // Effect 00 over an arp macro (ay.cpp: the macro step is added to the note the effect sets): both sum per tick. The
  // sum repeats from the macro loop (or its last step) every lcm(macro cycle, 3 * arpLen) ticks.
  const arpWithMacro = (ins: Ins, v: number, plain: number, arpLen: number): number => {
    const mac = ins.macros.find((x) => x.code === MACRO_ARP && x.length > 0);
    if (!mac || ins.fixed !== null) return ins.fixed !== null ? ins.orn : plain;
    const span = macroSpan(mac), ml = macroLoop(mac);
    // Old arp strategy (non-linear pitch or oldArpStrategy): ay.cpp sets the pitch from the note plus the macro step on
    // every tick the macro runs, over the effect's LEGATO; the effect only plays once a non-looping macro has ended.
    const old = !linear || !!flags.oldArpStrategy;
    if (old && ml >= 0) return ins.orn;
    const start = ml < 0 ? (old ? span : span - 1) : ml, mc = ml < 0 ? 1 : span - ml, ec = 3 * arpLen;
    const len = start + (mc * ec) / gcd(mc, ec);
    const mv = expand(mac, len, 0).map((x) => (arpFixed(x) ? 0 : x | 0));
    const eff = [0, v >> 4, v & 15];
    const step = (t: number): number => (old ? (t < span ? mv[t] : eff[Math.floor((t % ec) / arpLen)]) : mv[t] + eff[Math.floor((t % ec) / arpLen)]);
    const { idx, loop } = frameTicks(len, start, tickHz, lossy, 'arp macro with effect 00');
    return addOrnament([loop, idx.length, ...idx.map((t) => Math.max(-96, Math.min(96, step(t))) & 0xff)]);
  };

  // Tuning from the notes the song plays (fixed arp notes included).
  const used = new Set<number>();
  for (let o = 0; o < endOrder; o++) for (let r = 0; r < srcLen[o]; r++) for (let ch = 0; ch < CHANNELS; ch++) {
    const cell = srcCell(ch, o, r);
    const nv = cell ? convertFurnaceNoteValue(cell) : -1;
    if (nv >= 0 && nv < 253) used.add(nv);
  }
  const tune = pickTuning(m.tuning, [...used], clock, srcClock);
  if (tune.cents > 35) lossy.add(`tone table off by up to ${Math.round(tune.cents)} cents (PT3 has four fixed tables, no fine tune)`);
  /** PT3 note and sample tone offset for Furnace note nv: past C-1..B-8 the edge note plays with the period difference. */
  const placeNote = (nv: number): { n: number; shift: number } => {
    const n = nv - tune.noteOffset;
    if (n >= 0 && n <= 95) return { n, shift: 0 };
    const edge = n < 0 ? 0 : 95;
    const want = Math.max(1, Math.min(4095, Math.round(clock / (16 * furnaceHz(m.tuning > 0 ? m.tuning : 440, nv, srcClock)))));
    return { n: edge, shift: want - Math.round(pt3Period(tune, edge, clock)) };
  };

  // Rows: one timeline over the played order. Ticks come from Furnace's speed state (FurnaceSpeeds: 09, 0F, grooves); F0
  // (rate = value * 2 / 5, at least 1 Hz) and FD/FE (virtual tempo) change the tick rate from their row on (playback.cpp).
  // A rate segment starts at frame segF; segTick is the row's first tick in it. Each row's PT3 delay is the frame difference
  // of the accumulated time, so 60 Hz songs and odd speeds keep their timing within one frame.
  // shortcut: arps keep the start rate (tickHz; samples are baked at the row's rate), and only channels A-C are read; upgrade if a song
  // changes rate under held notes or sets the speed from a second chip's channel.
  const timeline: Array<{ ticks: number; hz: number; segF: number; segTick: number }> = [];
  const flags = m.compatFlags ?? {};
  // Furnace dev258 (the app's engine and the reference): fur.cpp loads any linearPitch but 0 as full linear pitch, also in
  // songs saved before format 237 with the removed partial mode; slides, vibrato, macros and the arp strategy all follow it.
  const linear = Number(flags.linearPitch ?? 2) !== 0;
  const slideMul = linear ? Number(flags.pitchSlideSpeed ?? 4) || 4 : 1;
  // The PT3 rows of each order: the Furnace rows, cut where a delayed effect lands inside one and where a slide is too fast for one glissando (splitRow).
  const outRows: Array<Array<Array<FurnacePatternCell | undefined>>> = [];
  const cellAt = (ch: number, o: number, r: number): FurnacePatternCell | undefined => outRows[o]?.[r]?.[ch];
  /** Whether a channel plays the envelope from this row: only then is the period another channel's auto-envelope writes heard. */
  const envPlayed = (o: number, r: number): boolean => chan.some((c, ch) => {
    const own = cellAt(ch, o, r)?.instrument ?? -1, wave = m.instruments[own >= 0 ? own : c.ins]?.macros.find((x) => x.code === MACRO_WAVE && x.length > 0);
    return wave ? wave.data.slice(0, wave.length).some((x) => (x & 4) !== 0) : (c.mode & 4) !== 0;
  });
  // Delayed row (EDxx), and delayed note cut (ECxx), note release (FCxx) or macro release (E7xx) per channel, by song tick
  // (playback.cpp: one timer of each kind per channel, a new one replaces it; the row runs before a cut on the same tick).
  const delayed: Array<{ t: number; cell: FurnacePatternCell } | undefined> = [], cuts: Array<{ t: number; note: number } | undefined> = [];
  const cutCells = new WeakSet<FurnacePatternCell>(); // cells a timer made: they cut the sound but leave keyOn (playback.cpp 2558)
  const bend = [0, 0, 0]; // running 01/02 speed per channel
  const BEND_SEMIS = 4;
  const CUTS: Record<number, number> = { 0xec: 180, 0xfc: 181, 0xe7: 182 };
  const delayMode = Number(m.compatFlags?.delayBehavior ?? 2);
  /** One Furnace row starting at song tick t0 -> its PT3 rows and their first ticks. frameOf: player frame of a tick of the row.
   * An event that shares its player frame with the row start or end waits for the next tick.
   * shortcut: a timer still running at the song end is dropped, not carried over the loop. */
  const splitRow = (cells: Array<FurnacePatternCell | undefined>, t0: number, spd: number, frameOf: (t: number) => number): Array<{ at: number; cells: Array<FurnacePatternCell | undefined> }> => {
    const out: Array<{ at: number; cells: Array<FurnacePatternCell | undefined> }> = [];
    // PT3 bends the period by a fixed step per frame, Furnace's linear pitch bends the note: over BEND_SEMIS a row that is
    // audibly off (remark_music row 20: 12 semitones, up to 250 cents), so each piece gets its own step.
    let pieces = 1;
    if (split > 1 && linear) for (let ch = 0; ch < CHANNELS; ch++) {
      let once = 0;
      for (const e of cells[ch]?.effects ?? []) {
        if (e.type === 0x01 || e.type === 0x02) bend[ch] = e.value;
        if (e.type === 0x03) { bend[ch] = 0; once = e.value; }
        if (e.type === 0xe1 || e.type === 0xe2) { bend[ch] = 0; once = Math.min((e.value >> 4) * 4, ((e.value & 15) * 128) / (slideMul * spd)); }
      }
      pieces = Math.max(pieces, Math.ceil((Math.max(once, bend[ch]) * slideMul * spd) / 128 / BEND_SEMIS));
    }
    const bendAt = new Set(Array.from({ length: Math.min(pieces, spd) }, (_, k) => Math.round((k * spd) / Math.min(pieces, spd))));
    const arm = (ch: number, c: FurnacePatternCell | undefined, t: number): FurnacePatternCell | undefined => {
      if (!c?.effects.some((e) => CUTS[e.type])) return c;
      for (const e of c.effects) {
        if (!CUTS[e.type] || (e.value <= 0 && e.type !== 0xfc) || (delayMode !== 2 && e.value >= spd)) continue;
        cuts[ch] = { t: t + Math.max(1, e.value), note: CUTS[e.type] };
      }
      return { ...c, effects: c.effects.filter((e) => !CUTS[e.type]) };
    };
    for (let t = 0; t < spd; t++) {
      const free = t === 0 || (frameOf(t) > frameOf(out[out.length - 1].at) && frameOf(t) < frameOf(spd));
      const now: Array<FurnacePatternCell | undefined> = [];
      for (let ch = 0; ch < CHANNELS; ch++) {
        let c = t === 0 ? cells[ch] : undefined;
        const ed = c?.effects.find((e) => e.type === 0xed && e.value > 0);
        const late = delayed[ch];
        if (late && late.t <= t0 + t && free) {
          delayed[ch] = undefined;
          // On the tick of the next row that row runs after it: its own fields win.
          const own = ed ? undefined : c;
          c = ed || !c ? { ...late.cell } : { note: late.cell.note, octave: late.cell.octave, instrument: c.instrument >= 0 ? c.instrument : late.cell.instrument, volume: c.volume >= 0 ? c.volume : late.cell.volume, effects: [...late.cell.effects, ...c.effects] };
          if (own && convertFurnaceNoteValue(own) >= 0) { c.note = own.note; c.octave = own.octave; }
        } else if (ed && (delayMode === 2 || ed.value < spd || (delayMode === 1 && ed.value === spd))) c = undefined;
        if (ed) {
          const own = cells[ch]!, bare = { ...own, effects: own.effects.filter((e) => e.type !== 0xed) };
          if (delayMode === 2 || ed.value < spd || (delayMode === 1 && ed.value === spd)) delayed[ch] = { t: t0 + ed.value, cell: bare };
          else c = bare;
        } else if (c?.effects.some((e) => e.type === 0xed)) c = { ...c, effects: c.effects.filter((e) => e.type !== 0xed) };
        c = arm(ch, c, t0 + t);
        const cut = cuts[ch];
        if (cut && cut.t <= t0 + t && free) {
          cuts[ch] = undefined;
          c = { instrument: -1, volume: c?.volume ?? -1, effects: c?.effects ?? [], note: cut.note, octave: 0 };
          cutCells.add(c);
        }
        now.push(c);
      }
      if (t === 0 || now.some(Boolean) || (free && bendAt.has(t))) out.push({ at: t, cells: now });
    }
    return out;
  };
  {
    const sp = new FurnaceSpeeds(s, m.grooves ?? []);
    let div = baseHz, hz = tickHz, segF = 0, segTick = 0;
    let songTick = 0;
    let vtN = s.virtualTempo > 0 ? s.virtualTempo : 150, vtD = s.virtualTempoD > 0 ? s.virtualTempoD : 150;
    for (let o = 0; o < endOrder; o++) for (let r = 0; r < srcLen[o]; r++) {
      if (r === 0) outRows.push([]);
      const cells = [0, 1, 2].map((ch) => srcCell(ch, o, r));
      for (const c of cells) for (const e of c?.effects ?? []) {
        sp.effect(e.type, e.value);
        const v = e.value < 0 ? 0 : e.value & 255;
        if (e.type === 0xfd && v > 0) vtN = v;
        else if (e.type === 0xfe && v > 0) vtD = v;
        else if (e.type === 0xf0) div = Math.max(1, (v * 2) / 5);
      }
      const rowHz = (div * vtN) / vtD;
      if (Math.abs(rowHz - hz) > 1e-9) { segF += (segTick * FRAME_HZ) / hz; segTick = 0; hz = rowHz; }
      const ticks = sp.next();
      const parts = split > 0 ? splitRow(cells, songTick, ticks, (t) => Math.ceil(segF + ((segTick + t) * FRAME_HZ) / hz - 0.5 - 1e-9)) : [{ at: 0, cells }];
      parts.forEach((p, i) => {
        outRows[o].push(p.cells);
        timeline.push({ ticks: (parts[i + 1]?.at ?? ticks) - p.at, hz, segF, segTick: segTick + p.at });
      });
      segTick += ticks; songTick += ticks;
    }
    if (timeline.some((t) => t.hz !== tickHz)) lossy.add('tick rate change (F0/FD/FE): row lengths and samples follow it, arps keep the start rate');
  }
  const orderLen = outRows.map((x) => x.length);
  /** The AY has one noise register (R6). In Furnace only a step of a running noise macro (31 - value) or effect 21xx
   * writes it, the last channel wins, and the value stays for every later noise-on frame of any channel (ay.cpp tick,
   * macroInt.cpp doMacro). r6: the register after each tick of the song; starts: the ticks where each channel's sample starts or stops.
   * shortcut: a looped song plays the first pass's values again; upgrade if a song starts on noise without setting it. */
  const noiseTimeline = (): { r6: number[]; starts: number[][] } => {
    const r6: number[] = [], starts: number[][] = [[], [], []];
    const run = starts.map(() => ({ ins: 0, mac: undefined as FurnaceMacro | undefined, pos: 0, wait: 0, began: false, released: false, on: false }));
    let idx = 0, reg = 0;
    for (let o = 0; o < endOrder; o++) for (let r = 0; r < orderLen[o]; r++) {
      const spd = timeline[idx++].ticks;
      for (const [ch, c] of run.entries()) {
        const cell = cellAt(ch, o, r);
        if (!cell) continue;
        if (cell.instrument >= 0) c.ins = cell.instrument;
        const nv = convertFurnaceNoteValue(cell);
        // A release ends the span only when the tail plays as a sample of its own (releaseIns).
        if (nv >= 0 && (nv <= 253 || releaseTail(m.instruments[c.ins]?.macros ?? []))) starts[ch].push(r6.length);
        if (nv === 253) { c.mac = undefined; c.on = false; }
        else if (nv > 253) c.released = true;
        // A portamento (03) to a sounding note does not restart the macros.
        else if (nv >= 0 && !(c.on && cell.effects.some((e) => e.type === 0x03 && e.value > 0))) {
          Object.assign(c, { mac: m.instruments[c.ins]?.macros.find((x) => x.code === MACRO_NOISE && x.length > 0), pos: 0, wait: 0, began: true, released: false, on: true });
        }
        for (const e of cell.effects) if (e.type === 0x21) reg = (31 - e.value) & 31;
      }
      for (let t = 0; t < spd; t++) {
        for (const c of run) {
          if (!c.mac) continue;
          if (c.wait > 0) { c.wait--; continue; }
          const { data, length, delay, speed, loop, release } = c.mac;
          const rel = release >= 0 && release < length ? release : length, lp = loop >= 0 && loop < length ? loop : -1;
          c.wait = c.began && delay > 0 ? delay : Math.max(1, speed || 1) - 1;
          c.began = false;
          reg = (31 - data[c.pos++]) & 31;
          if (c.pos > rel && !c.released) c.pos = lp >= 0 && lp < rel ? lp : c.pos - 1;
          if (c.pos >= length) {
            if (lp >= 0 && (lp >= rel || rel >= length)) c.pos = lp;
            else c.mac = undefined;
          }
        }
        r6.push(reg);
      }
    }
    return { r6, starts };
  };
  const noise = noiseTimeline();
  /** R6 per tick from the channel's note at tick t0 to its next note. */
  const noiseFrom = (ch: number, t0: number): number[] => noise.r6.slice(t0, noise.starts[ch].find((x) => x > t0) ?? noise.r6.length);
  let rowIdx = 0, row = timeline[0], ticksAt = 0, frames = 0, curDelay = -1, firstDelay = -1;
  // smp: the sample the sounding note plays; hush: that sample while silent frames stand in for it (sample quiet), else 0.
  const chan = [0, 1, 2].map(() => ({ smp: 0, hush: 0, quiet: 0, ins: -1, arp: -1, shift: 0, outSample: -1, outOrn: -1, playOrn: 0, n: 0, mode: 1, autoNum: 0, autoDen: 0, envOut: false, envOff: 0,
    // Furnace slide: note (nv), pitch in 1/128 note, target, speed per tick (0 = none), E1/E2 (target becomes the note).
    // engine.cpp reset: vibratoFine 4 with non-linear pitch (linearPitch 0), else 15.
    vib: { depth: 0, rate: 0, fine: Number(m.compatFlags?.linearPitch ?? 2) === 0 ? 4 : 15, pitch: 0 } as Vib, arpV: 0, arpLen: Math.max(1, s.arpLen || 1),
    fnv: -1, pos: 0, slTarget: 0, slSpeed: 0, slNote: false, slTargetNote: 0,
    glide: 0, // running portamento speed (03, E1, E2), 0 = none
    // PT3 glissando: CrTnSl the player holds, last emitted "d,s" ('' = stopped), counter back at d on the next row start.
    cur: 0, gl: '', glPhase: false,
    // The 01 the previous row emitted (see glissando's two-row fit): its frame wants, base, pre-carry, (d, s), frames, end frame.
    // ptEnd: end frame of the last row a C_PORTM ran in. A glissando put on that row would stop it (demoscenetypebeat).
    ptEnd: -1,
    lastGl: null as { w: number[]; b0: number; c: number; d: number; s: number; n: number; end: number } | null,
    // PT3 portamento (C_PORTM): porta = previous PT3 note + CrTnSl for a 03 note row; pt = the running one, off = tone
    // offset from the row note, s signed step every d frames, cnt frames to the next step.
    porta: null as { n: number; cur: number } | null, pt: null as { off: number; d: number; s: number; cnt: number } | null,
    // Furnace volume (<< 8) and 0Axy speed per tick; baked: the slide in the playing sample; outVol: PT3 channel volume.
    vol: VOL_TOP, volSpeed: 0, baked: undefined as VolSlide | undefined, bakeO: -1, bakeEnd: -1, outVol: 15,
    // ptN: PT3's Note register (the last note byte played; a release keeps it), where C_PORTM starts (PrNote).
    ptN: 0,
    // Furnace outVol (ay.cpp): fOut once no vol macro runs; vmIns/vmTick: the note whose vol macro runs; stale: the
    // register plays fOut instead of the cell volume (brokenOutVol, see settleOutVol).
    fOut: 15, vmIns: -1, vmTick: 0, stale: false,
    // on: a note sounds and is not released yet. r6: noise register per tick of the note (noiseFrom).
    // keyOn: Furnace's chan.keyOn (playback.cpp): false at start and after note off / release, not after macro release.
    on: false, keyOn: false, r6: undefined as number[] | undefined,
    // Furnace vibratoPos at the row start (advances only while the depth is set); note tick and frame of the playing note.
    vpos: 0, noteTick: 0, noteFrame: 0,
    // own: the sample sampleFor gave the sounding note, truth its whole cycle when 64 frames do not hold it; play: the sample
    // the player runs and at: its position on the row start. over: semitones the note lies past the edge note. shortPorta: glide is an E1/E2.
    own: 0, truth: null as Truth | null, play: 0, at: 0, over: 0, shortPorta: false,
    semi: 0 }));
  const slideOn = (ch: number): boolean => ((slideMask >> ch) & 1) === 1;
  const brokenOutVol = !!flags.brokenOutVol;
  const hasMacro = (i: number, code: number): boolean => instrument(i).macros.some((x) => x.code === code && x.length > 0);
  /** A new note or note off ends the running vol macro: outVol keeps its last step, min(15, step) - (15 - vol) (ay.cpp).
   * With brokenOutVol a note without a vol macro keeps that outVol, and its wave macro writes it to the register. */
  const settleOutVol = (st: (typeof chan)[number], tick: number): void => {
    if (st.vmIns < 0) return;
    const mac = instrument(st.vmIns).macros.find((x) => x.code === MACRO_VOL && x.length > 0);
    const n = tick - st.vmTick;
    if (mac && n > 0) st.fOut = Math.max(0, Math.min(15, expand(mac, n, 15)[n - 1]) - (15 - (st.vol >> 8)));
    st.vmIns = -1;
  };
  const tuneHz = m.tuning > 0 ? m.tuning : 440;
  // Slide position: 1/128 note (linear) or Furnace AY period (non-linear, so pitch up = smaller value).
  const toPos = (nv: number): number => (linear ? nv * 128 : srcClock / (16 * furnaceHz(tuneHz, nv, srcClock)));
  const posHz = (pos: number): number => (linear ? furnaceHz(tuneHz, pos / 128, srcClock) : srcClock / (16 * Math.max(1, pos)));
  const up = linear ? 1 : -1;
  // Hardware envelope: one generator per chip, shape (R13) and period are chip state in Furnace and in PT3.
  // envPt3: the period (PT3 clock) an auto-envelope wrote last; ay.cpp writes it to the chip, so a later fixed-period note plays it too.
  // envAutoRow: the row (rowIdx) on which an auto-envelope wrote envPt3; ay.cpp writes it in the tick, after every
  // channel's row effects, so a 23xx/24xx on a later channel of that row does not replace it.
  let envShape = 0, envPeriod = 0, envPt3: number | null = null, envAutoRow = -1;
  // 25xx/26xx: chip-wide envelope slide (ay.cpp 655-672): every tick envSlideLow += envSlide, the period moves 1 per 8.
  // PT3 C_ENGLS (pt3player.asm C_ENGLS / CHREGS): every Env_Del frames CurESld += ESldAdd; SETENV zeroes CurESld and CurEDel.
  let envSlide = 0, envSlideLow = 0;
  /** C_ENGLS arguments (delay, add lo, add hi) for the PT3 per-frame rate nearest Furnace's at this row's tick rate. */
  const englsArgs = (hz: number): number[] => {
    const r = (envSlide / 8) * (clock / srcClock) * (hz / FRAME_HZ);
    let d = 0, a = 0;
    for (let k = 1; k <= 255 && r !== 0; k++) {
      const ak = Math.round(r * k);
      // The rate error drifts over a note (16 frames weighed) and a step of ak lands at once: a long delay with a big
      // step would hold the period for a whole row and then jump.
      const cost = (x: number, y: number): number => Math.abs(x / y - r) * 16 + Math.abs(x);
      if (ak !== 0 && (d === 0 || cost(ak, k) < cost(a, d) - 1e-9)) { d = k; a = ak; }
    }
    return [d, a & 0xff, (a >> 8) & 0xff];
  };
  // The envelope period the player runs: base from the last SETENV, a more every d frames since frame at. slideOff: ticks
  // of a sounding envelope whose slid period is over BENT_CENTS off Furnace's.
  let run = { base: 0, d: 0, a: 0, at: 0 }, slideOff = 0;
  const runAt = (f: number): number => run.base + (run.d > 0 ? run.a * Math.floor((f - run.at) / run.d) : 0);
  const envNow = (): number => envPt3 ?? (envPeriod * clock) / srcClock;
  const firstVal = (macros: FurnaceMacro[], code: number): number | null => {
    const mac = macros.find((x) => x.code === code && x.length > 0);
    return mac ? mac.data[0] : null;
  };
  const heldVal = (macros: FurnaceMacro[], code: number): number | null => {
    const mac = macros.find((x) => x.code === code && x.length > 0);
    return mac ? mac.data[macroLoop(mac) >= 0 ? 0 : mac.length - 1] : null;
  };
  /** Auto-envelope numerator/denominator in effect for a note: a non-looping macro ends on the value ay.cpp then holds; else the 29xy state. */
  const autoRatio = (st: (typeof chan)[number], macros: FurnaceMacro[]): [number, number] => {
    const numM = heldVal(macros, MACRO_AUTO_NUM), denM = heldVal(macros, MACRO_AUTO_DEN);
    return numM !== null || denM !== null ? [numM ?? 1, denM ?? 1] : [st.autoNum, st.autoDen];
  };
  /** PT3 envelope command bytes for a channel note: Furnace auto-envelope (ay.cpp: (freq * den / num) >> 4 on the played
   * tone period) or the fixed period, converted from the Furnace AY clock. */
  // envLive: a channel with auto-envelope and vibrato writes the period on every tick (ay.cpp tick: freqChanged), before
  // the chip-wide slide adds its step: the slide never accumulates, the period is the auto period plus one tick's step.
  // shortcut: stays set until that channel's next envelope set (ay.cpp: until its vibrato or ratio ends); a slide under
  // 8 (a step on some ticks only) counts as none.
  let envLive: (typeof chan)[number] | null = null;
  // pos: a slide position (toPos units) the tone plays at instead of the note.
  const autoOf = (st: (typeof chan)[number], macros: FurnaceMacro[], arpOff = 0, pos?: number): AutoEnv | undefined => {
    const [num, den] = autoRatio(st, macros);
    if (num <= 0 || den <= 0) return undefined;
    const live = st.vib.depth > 0 && st.vib.rate > 0;
    // The Furnace tone period: from the note, or past the PT3 note range from the shifted edge period.
    const note = st.shift === 0 ? srcClock / (16 * furnaceHz(tuneHz, st.n + arpOff + tune.noteOffset, srcClock))
      : ((pt3Period(tune, Math.max(0, Math.min(95, st.n + arpOff)), clock) + st.shift) * srcClock) / clock;
    // A slide scales the tone period by the slid position over the note's; the ornament offset stays on top.
    const fur = pos === undefined ? note : (note * posHz(toPos(st.n + tune.noteOffset))) / posHz(pos);
    return { num, den, fur: Math.max(0, Math.min(4095, Math.round(fur))), add: live ? Math.trunc(envSlide / 8) : 0, k: clock / srcClock };
  };
  /** The auto-envelope a bake with this ornament counts its envelope offsets from. The row's period is that of one arpeggio
   *  step (envSemi) when the offsets (-16..15) reach the others from there, else the middle between the outermost steps.
   *  off: the distance an envelope command already written has. */
  const autoArp = (st: (typeof chan)[number], macros: FurnaceMacro[], orn: number[], off?: number): AutoEnv | undefined => {
    const step = envSemi(orn), at = (semi: number): number => { const a = autoOf(st, macros, semi); return a ? autoEnvPt3(a) : 0; };
    if (off === undefined) {
      const semis = orn.slice(2 + orn[0]).map((x) => (x << 24) >> 24), lo = Math.min(...semis), hi = Math.max(...semis);
      // shortcut: past the PT3 note range (shift) the period stays on a step; upgrade when a song plays such an arpeggio there.
      off = st.shift !== 0 || (at(lo) - at(step) <= 15 && at(step) - at(hi) <= 16) ? 0 : -12 * Math.log2((2 ** (-lo / 12) + 2 ** (-hi / 12)) / 2) - step;
    }
    const a = autoOf(st, macros, step + off);
    return a && { ...a, off };
  };
  const envBytes = (st: (typeof chan)[number], macros: FurnaceMacro[], onNote = true, arpOff = 0, pos?: number): number[] => {
    const shapeM = onNote ? heldVal(macros, MACRO_ENV_SHAPE) : null;
    if (shapeM !== null) envShape = shapeM & 15;
    const [num, den] = autoRatio(st, macros);
    const fixedM = firstVal(macros, MACRO_ENV_PERIOD);
    let period: number;
    if (envLive === st) envLive = null;
    if (num > 0 && den > 0) {
      period = envPt3 = autoEnvPt3(autoOf(st, macros, arpOff, pos)!);
      if (st.vib.depth > 0 && st.vib.rate > 0) envLive = st;
      envAutoRow = rowIdx;
      // ay.cpp keeps the last num/den a macro wrote in the channel state: a later note without the macros plays it.
      st.autoNum = num; st.autoDen = den;
    } else period = fixedM === null && envPt3 !== null ? envPt3 : Math.round(((fixedM ?? envPeriod) * clock) / srcClock);
    period = Math.max(0, Math.min(0xffff, Math.round(period)));
    // Shapes 0-3 play as 9 and 4-7 as 15 on the AY; PT3 has no 0x10 + 0 envelope byte.
    const shape = envShape < 4 ? 9 : envShape < 8 ? 15 : envShape;
    return [0x10 + shape, period >> 8, period & 0xff];
  };
  /** Furnace slide over this row's ticks -> PT3 glissando arguments (delay, step lo, step hi), or null for no command.
   * PT3 plays CrTnSl + s * floor(f / d) at frame f of the row (period units added to the note period); (d, s) is the
   * least-squares fit to the period Furnace plays at each frame, the next row's first frame included.
   * prev: the channel's previous row and its frame count, when a slide starting here may pre-carry its first step there. */
  const glissando = (st: (typeof chan)[number], spd: number, n: number, prev?: { e: Pt3Row; delay: number }, next?: { cell: FurnacePatternCell | undefined }): { op: number; args: number[] } | null => {
    const last = st.lastGl; st.lastGl = null;
    if (st.fnv < 0 || (st.slSpeed <= 0 && !st.gl && !st.pt)) return null;
    const posAt: number[] = [];
    let p = st.pos, ends = false;
    for (let k = 0; k < spd; k++) {
      if (st.slSpeed > 0) {
        p = p < st.slTarget ? Math.min(st.slTarget, p + st.slSpeed) : Math.max(st.slTarget, p - st.slSpeed);
        if (p === st.slTarget) { st.slSpeed = 0; ends = true; if (flags.targetResetsSlides !== false) st.glide = 0; if (st.slNote) st.fnv = st.slTargetNote; }
      }
      posAt.push(p);
    }
    const moving = posAt.some((x) => x !== st.pos);
    // Frame n is frame 0 of the next row, where Furnace has already moved one more step. Without it the fit is too flat
    // (remark_music row 22: 8 instead of 11 period units per frame).
    let after = p;
    if (next && !(next.cell && convertFurnaceNoteValue(next.cell) >= 0)) {
      const e = next.cell?.effects.find((x) => [0x01, 0x02, 0x03, 0xe1, 0xe2].includes(x.type));
      if (!e) after = st.slSpeed <= 0 ? p : p < st.slTarget ? Math.min(st.slTarget, p + st.slSpeed) : Math.max(st.slTarget, p - st.slSpeed);
      else if (e.type === 0x01 || e.type === 0x02) after = p + (e.type === 0x01 ? up : -up) * e.value * slideMul;
    }
    st.pos = p;
    /** The portamento after this row's frames, and its offset from the row note on each of them. */
    const runPt = (from: NonNullable<typeof st.pt>): { pt: typeof st.pt; offs: number[] } => {
      let pt: typeof st.pt = { ...from };
      const offs: number[] = [];
      for (let f = 0; f < n; f++) {
        offs.push(pt?.off ?? 0);
        if (pt && --pt.cnt === 0) { pt.cnt = pt.d; pt.off += pt.s; if (Math.sign(pt.off) !== -Math.sign(pt.s)) pt = null; }
      }
      return { pt, offs };
    };
    // Furnace has arrived: the PT3 portamento ends on the row note by itself.
    if (st.pt && !st.porta && !moving) { st.ptEnd = frames; st.pt = runPt(st.pt).pt; return null; }
    if (!moving) { const was = st.gl; st.gl = ''; return was ? { op: 0x01, args: [0, 0, 0] } : null; }
    const f0 = frames - n;
    // PT3 adds the slide in period units to the ornament-shifted tone: fit it at the step the ornament holds.
    const ob = ornaments[st.playOrn], held = (ob[2 + ob[0]] << 24) >> 24;
    const base = pt3Period(tune, Math.max(0, Math.min(95, st.n + held)), clock) + st.shift;
    const want = Array.from({ length: n + 1 }, (_, f) => {
      if (f === n) return clock / (16 * posHz(after) * 2 ** (held / 12)) - base - st.cur;
      const k = Math.max(0, Math.min(spd - 1, Math.floor(((f0 + f + 0.5 - row.segF) * row.hz) / FRAME_HZ) - row.segTick));
      return clock / (16 * posHz(posAt[k]) * 2 ** (held / 12)) - base - st.cur;
    });
    let b0 = base + st.cur;
    // C_PORTM keeps the period step fitted to its first row, while a linear bend's step shrinks as the note rises and grows as
    // it falls (Second_Addition order 31: two octaves up in 14 seconds, 779 cents behind at the end). Once a row is out of
    // tune, a glissando per row takes over from the offset it reached: C_GLISS leaves CrTnSl and the Note register alone.
    if (st.pt && !st.porta) {
      const { pt, offs } = runPt(st.pt);
      // Arrived, with Furnace there in this row or the next: the portamento lands on the note, a glissando only near it.
      if ((!pt && (ends || Math.abs(want[n]) <= Math.abs(want[0] - want[n]))) || offs.every((o, f) => Math.abs(1200 * Math.log2(Math.max(1, base + o) / Math.max(1, base + want[f]))) <= GLISS_REUSE_CENTS)) { st.ptEnd = frames; st.pt = pt; return null; }
      st.cur = st.pt.off; b0 += st.cur;
      for (let f = 0; f < want.length; f++) want[f] -= st.cur;
      st.pt = null; prev = undefined;
    }
    // 03 on a note row: the note byte zeroes CrTnSl, so a glissando starts on the new note. PT3's own portamento starts
    // from the previous note + its CrTnSl (version 6+, pt3player.asm SETPORT/PrSlide), steps toward the row note and
    // stops on it (CH_STPP), which is what Furnace's 03 does.
    if (st.porta) {
      const c0 = Math.round(pt3Period(tune, Math.max(0, Math.min(95, st.porta.n + held)), clock) - pt3Period(tune, Math.max(0, Math.min(95, st.n + held)), clock) + (tune.version >= 6 ? st.porta.cur : 0));
      st.porta = null;
      if (c0 !== 0) {
        const run = (o0: number, d: number, s: number): number[] => {
          const out: number[] = []; let off = o0, cnt = d;
          for (let f = 0; f <= n; f++) { out.push(off); if (off !== 0 && --cnt === 0) { cnt = d; off += s; if (Math.sign(off) !== Math.sign(c0)) off = 0; } }
          return out;
        };
        const search = (o0: number): { bad: number; err: number; d: number; s: number; c: number } => {
          let top = { bad: Infinity, err: Infinity, d: 1, s: 1, c: o0 - c0 };
          for (let d = 1; d <= n; d++) for (let a = 1; a <= 255; a++) {
            const o = run(o0, d, -Math.sign(c0) * a);
            const nb = want.filter((w, f) => Math.abs(1200 * Math.log2(Math.max(1, b0 + o[f]) / Math.max(1, b0 + w))) > GLISS_REUSE_CENTS).length;
            const err = want.reduce((acc, w, f) => acc + (o[f] - w) ** 2, 0);
            if (nb < top.bad || (nb === top.bad && err < top.err)) top = { ...top, bad: nb, err, d, s: -Math.sign(c0) * a };
          }
          return top;
        };
        let top = search(c0);
        // Furnace's 03 moves on tick 0, C_PORTM outputs PrNote + PrSlide first: a glissando on the previous row with
        // delay = its frame count steps CrTnSl once after its last frame (CH_NOAC), and SETPORT (version 6+) starts
        // from that (remark_music rows 207, 238: frame 0 was a whole step late).
        if (prev && tune.version >= 6 && !st.gl && !st.pt && st.ptEnd !== f0 && !prev.e.ops.includes(0x01)) {
          const k0 = Math.round(want[0]);
          for (let o0 = k0 - 3; o0 <= k0 + 3; o0++) {
            if (o0 === c0 || Math.sign(o0) !== Math.sign(c0) || Math.abs(o0 - c0) > 32767) continue;
            const t = search(o0);
            if (t.bad < top.bad || (t.bad === top.bad && top.c !== 0 && t.err < top.err)) top = t;
          }
          if (top.c !== 0) prev.e.ops.push(0x01), prev.e.args.unshift(prev.delay, top.c & 0xff, (top.c >> 8) & 0xff);
        }
        const o0 = c0 + top.c;
        // Frame n is the next row's frame 0: carry the portamento state past this row.
        st.pt = { off: o0, d: top.d, s: top.s, cnt: top.d };
        for (let f = 0; f < n && st.pt; f++) if (--st.pt.cnt === 0) {
          st.pt.cnt = st.pt.d; st.pt.off += st.pt.s;
          if (Math.sign(st.pt.off) !== Math.sign(c0)) st.pt = null;
        }
        st.cur = 0; st.gl = ''; st.ptEnd = frames;
        return { op: 0x02, args: [top.d, 0, 0, Math.abs(top.s), 0] };
      }
      // The note byte zeroes CrTnSl before this row's commands: no pre-carry reaches a glissando here.
      prev = undefined;
    }
    const worstCents = (d: number, s: number): number => Math.max(...want.map((w, f) => Math.abs(1200 * Math.log2(Math.max(1, b0 + s * Math.floor(f / d)) / Math.max(1, b0 + w)))));
    // Keep the running command when it still fits: one fewer 4-byte command per row (the module has one 16 KB bank).
    if (st.gl && st.glPhase) {
      const [pd, ps] = st.gl.split(',').map(Number);
      if (worstCents(pd, ps) <= hold) { st.cur += ps * Math.floor(n / pd); st.glPhase = n % pd === 0; return null; }
    }
    // Furnace moves on tick 0 of the slide row, PT3 outputs CrTnSl before stepping it, so frame 0 of a row cannot move.
    // A glissando on the previous row with delay = its frame count steps once (by c), after its last frame (pt3player.asm
    // CH_NOAC), so this row starts at offset c; c and the row's (d, s) are fitted together (c = 0: no pre-carry).
    // A note byte zeroes CrTnSl before its row's commands run, so a previous note row still carries.
    const clamp = (v: number): number => Math.max(-32768, Math.min(32767, v));
    const badOf = (ws: number[], b: number, c: number, d: number, s: number): number =>
      ws.filter((w, f) => Math.abs(1200 * Math.log2(Math.max(1, b + c + s * Math.floor(f / d)) / Math.max(1, b + w))) > GLISS_REUSE_CENTS).length;
    const bad = (c: number, d: number, s: number): number => badOf(want, b0, c, d, s);
    /** Least-squares (d, s) for frame wants ws (offset 0 at frame 0). */
    // A slide that reaches its target in this row stops there, and the next row's stop command holds whatever offset the
    // glissando reached: that offset plays until the next note, so it must land on the target (s * floor(n / d) = end),
    // fewest frames of this row out of tune first (Drifting in Colour ch2 E1: the free fit overshot 31 cents for 14 frames).
    const fit = (ws: number[], b = b0): { err: number; d: number; s: number; c: number } => {
      let top = { err: Infinity, d: 1, s: 0, c: 0 }, topBad = Infinity;
      for (let d = 1; d < ws.length; d++) {
        let num = 0, den = 0;
        ws.forEach((w, f) => { const q = Math.floor(f / d); num += q * w; den += q * q; });
        const qn = Math.floor(n / d);
        if (ends && qn === 0) continue;
        const s = ends ? clamp(Math.round(ws[n] / qn)) : den ? clamp(Math.round(num / den)) : 0;
        const err = ws.reduce((a, w, f) => a + (s * Math.floor(f / d) - w) ** 2, 0);
        const nb = ends ? badOf(ws, b, 0, d, s) : 0;
        if (nb < topBad || (nb === topBad && err < top.err - 1e-9)) { top = { err, d, s, c: 0 }; topBad = nb; }
      }
      return top;
    };
    // Two-row fit: frame 0 here plays what the previous row's 01 reached after its last frame (its step there is one
    // Furnace no longer takes once this row's slide replaces it). Refit that 01 with this row's frames as its target
    // too, and keep it when the two rows together leave fewer frames out of tune.
    if (last && prev && last.end === f0 && prev.e.ops.includes(0x01)) {
      const a = prev.e.args, i = a.length - 3;
      if (a[i] === last.d && a[i + 1] === (last.s & 0xff) && a[i + 2] === ((last.s >> 8) & 0xff)) {
        const endOld = last.s * Math.floor(last.n / last.d);
        const score = (d: number, s: number): { bad: number; err: number; delta: number } => {
          const delta = s * Math.floor(last.n / d) - endOld, w1 = want.map((w) => w - delta), f1 = fit(w1, b0 + delta);
          const rowK = last.w.reduce((acc, w, f) => acc + (last.c + s * Math.floor(f / d) - w) ** 2, 0);
          return { bad: badOf(last.w, last.b0, last.c, d, s) + badOf(w1, b0 + delta, 0, f1.d, f1.s), err: rowK + f1.err, delta };
        };
        // Only the step size moves: a changed delay put the previous row out of tune in the Furnace comparison
        // (Vectrex_Torture f444-449) though this model scored it better.
        const d = last.d;
        let top = { ...score(d, last.s), s: last.s };
        const was = top.bad;
        for (let s = clamp(last.s - 32); s <= clamp(last.s + 32); s++) {
          const sc = score(d, s);
          if (sc.bad < top.bad || (sc.bad === top.bad && sc.err < top.err - 1e-9)) top = { ...sc, s };
        }
        if (top.bad < was) {
          a[i + 1] = top.s & 0xff; a[i + 2] = (top.s >> 8) & 0xff;
          st.cur += top.delta; b0 += top.delta;
          for (let f = 0; f < want.length; f++) want[f] -= top.delta;
        }
      }
    }
    let best = fit(want);
    // A pre-carry is taken only when it leaves fewer frames of this row out of tune than the plain fit.
    if (prev && !st.gl && st.ptEnd !== f0 && !prev.e.ops.includes(0x01)) {
      const s0 = Math.round(want[0]);
      let top = { bad: bad(0, best.d, best.s), err: Infinity, d: best.d, s: best.s, c: 0 };
      for (let c = s0 - 3; c <= s0 + 3; c++) {
        if (c === 0) continue;
        for (let d = 1; d <= n; d++) {
          let num = 0, den = 0;
          want.forEach((w, f) => { const q = Math.floor(f / d); num += q * (w - c); den += q * q; });
          // Same end rule as fit(): a slide ending in this row holds c + s * floor(n / d) after it.
          const qn = Math.floor(n / d);
          if (ends && qn === 0) continue;
          const ss = ends ? [clamp(Math.round((want[n] - c) / qn))] : den ? new Set([clamp(Math.floor(num / den)), clamp(Math.ceil(num / den))]) : [0];
          for (const s of ss) {
            const nb = bad(clamp(c), d, s);
            const err = want.reduce((a, w, f) => a + (c + s * Math.floor(f / d) - w) ** 2, 0);
            if (nb < top.bad || (nb === top.bad && top.c !== 0 && err < top.err)) top = { bad: nb, err, d, s, c: clamp(c) };
          }
        }
      }
      if (top.c !== 0) best = { err: top.err, d: top.d, s: top.s, c: top.c };
    }
    const { d, s, c } = best;
    if (c !== 0 && prev) { prev.e.ops.push(0x01); prev.e.args.unshift(prev.delay, c & 0xff, (c >> 8) & 0xff); st.cur += c; }
    slideBad += badOf(want.slice(0, n), b0, c, d, s);
    st.cur += s * Math.floor(n / d);
    st.gl = `${d},${s}`; st.glPhase = n % d === 0;
    st.lastGl = { w: want.slice(0, n), b0, c, d, s, n, end: frames };
    return { op: 0x01, args: [d, s & 0xff, (s >> 8) & 0xff] };
  };
  /** Furnace channel volume per tick from the note at (o, r) to the next note or note off in that pattern; rows past the
   *  pattern end keep the slide running. end: last row looked at. shortcut: rows past the song end repeat the last row length. */
  const volumeCurve = (ch: number, o: number, r: number, vol: number, speed: number): { curve: number[]; end: number; slid: boolean } => {
    const curve: number[] = [], maxT = Math.ceil((MAX_TICKS * tickHz) / FRAME_HZ) + 1;
    let end = r, slid = false;
    for (let rr = r, k = 0; curve.length < maxT; rr++, k++) {
      if (rr > r && rr < orderLen[o]) {
        const c = cellAt(ch, o, rr);
        if (c && convertFurnaceNoteValue(c) >= 0) break;
        if (c?.volume !== undefined && c.volume >= 0) vol = Math.min(15, c.volume) << 8;
        for (const e of c?.effects ?? []) {
          if (e.type === 0x0a) speed = volSlideSpeed(e.value);
          if (e.type === 0xf8 || e.type === 0xf9) { vol = volStep(vol, e); speed = 0; }
        }
        end = rr;
      }
      for (let t = 0, spd = timeline[Math.min(timeline.length - 1, rowIdx - 1 + k)].ticks; t < spd; t++) {
        if (speed !== 0) { slid = true; vol += speed; if (vol <= 0 || vol >= VOL_TOP) { vol = Math.max(0, Math.min(VOL_TOP, vol)); speed = 0; } }
        curve.push(vol);
      }
    }
    return { curve, end, slid };
  };
  /** The volume rises again after row (o, r) before the channel's next note or note off. */
  const risesLater = (ch: number, o: number, r: number): boolean => {
    for (; o < endOrder; o++, r = -1) for (let rr = r + 1; rr < orderLen[o]; rr++) {
      const c = cellAt(ch, o, rr);
      if (c && convertFurnaceNoteValue(c) >= 0) return false;
      if (c && (c.volume > 0 || c.effects.some((e) => e.type === 0xf8 && e.value > 0))) return true;
    }
    return false;
  };
  /** The note at (o, r) may be moved by its instrument's held arp step: no 03 slides into it or from it to the next note,
   *  and no other instrument takes it over. */
  const semiFree = (ch: number, o: number, r: number, ins: number): boolean => {
    const slides = (c: FurnacePatternCell | undefined): boolean => c?.effects.some((e) => e.type === 0x03 && e.value > 0) ?? false;
    if (slides(cellAt(ch, o, r))) return false;
    for (; o < endOrder; o++, r = -1) for (let rr = r + 1; rr < orderLen[o]; rr++) {
      const c = cellAt(ch, o, rr), nv = c ? convertFurnaceNoteValue(c) : -1;
      if (nv >= 0 && nv < 253) return !slides(c);
      if (slides(c) || (c && c.instrument >= 0 && c.instrument !== ins)) return false;
    }
    return true;
  };
  /** The instrument as the sounding note plays it: held arp step in the note (st.semi) or in an ornament. */
  const played = (st: (typeof chan)[number]): Ins => { const e = instrument(st.ins); return st.semi === 0 && e.held ? e.held() : e; };
  const channelsWithNotes = [false, false, false];
  const orderRows: Pt3Row[][][] = []; // [order][channel][row], packed after all orders so a later row can still add a command
  // The rows just written and their frame count; none at the loop start (the song end plays before it on the repeat).
  let prevRow: { e: Pt3Row[]; delay: number } | null = null;
  for (let o = 0; o < endOrder; o++) {
    const rows: Pt3Row[][] = [[], [], []];
    orderRows.push(rows);
    for (let r = 0; r < orderLen[o]; r++) {
      if (o === loopOrder && r === 0) prevRow = null;
      row = timeline[rowIdx++];
      const spd = row.ticks;
      ticksAt += spd;
      // Round half down: a tick at exactly the half-frame belongs to the frame whose midpoint it reaches (same convention as frameTicks).
      let delay = Math.ceil(row.segF + ((row.segTick + spd) * FRAME_HZ) / row.hz - 0.5 - 1e-9) - frames;
      if (delay < 1) { lossy.add('row shorter than one 50 Hz frame (lengthened)'); delay = 1; }
      if (delay > 255) { lossy.add('row longer than 255 frames (cut)'); delay = 255; }
      frames += delay;
      if (firstDelay < 0) firstDelay = curDelay = delay;
      for (let ch = 0; ch < CHANNELS; ch++) {
        let cell = cellAt(ch, o, r);
        const ops: number[] = [], args: number[] = [];
        let note = 0xd0, slideCmd = false, envSet = false, vol0 = false, smpPos = -1, ornPos = 0;
        const st = chan[ch];
        // Each pattern sets its channel volume, sample and ornament afresh: identical Furnace patterns then pack to the same PT3 bytes (shared),
        // and the song loop jumps in from the end, where the volume is whatever the last rows left.
        if (r === 0) { st.outVol = -1; st.outSample = -1; st.outOrn = -1; }
        // A portamento that still runs takes a later note without a slide of its own as its new target (playback.cpp inPorta).
        const cellNote = cell ? convertFurnaceNoteValue(cell) : -1;
        const glides = !!cell && st.on && st.glide > 0 && slideOn(ch) && cellNote >= 0 && cellNote < 253 && !cell.effects.some((e) => [0x01, 0x02, 0x03, 0xe1, 0xe2].includes(e.type));
        if (cell && glides) cell = { ...cell, effects: [...cell.effects, { type: 0x03, value: st.glide }] };
        if (cell) {
          const newIns = cell.instrument >= 0 && cell.instrument !== st.ins, wasOn = st.on;
          if (cell.instrument >= 0) st.ins = cell.instrument;
          // AY keyOffAffectsArp: a note while key is off clears the 00 arp before this row's effects (playback.cpp 887-896).
          // An EC or FC cut leaves the key on, so the arp runs on; inside a porta with noteOffResetsSlides it ends the key too.
          if (!(cutCells.has(cell) && !(st.glide > 0 && flags.noteOffResetsSlides !== false)) && keyOffClearsArp(st, cell)) { st.arp = -1; st.arpV = 0; }
          for (const e of cell.effects) if (e.type === 0xe0 && e.value > 0) {
            for (const c of flags.arpSpeedGlobal ? chan : [st]) { c.arpLen = e.value; if (c.arpV > 0) c.arp = arpOrnament(c.arpV, c.arpLen); }
          }
          for (const e of cell.effects) {
            if (e.type === 0x00) { st.arp = e.value > 0 ? arpOrnament(e.value, st.arpLen) : -1; st.arpV = e.value; }
            if (e.type === 0x22) { envShape = e.value >> 4; st.mode = (e.value & 15) !== 0 ? st.mode | 4 : st.mode & ~4; }
            if (e.type === 0x20) st.mode = ((e.value & 15) + 1) & 7; // ay.cpp DIV_CMD_STD_NOISE_MODE
            if (e.type === 0x25 || e.type === 0x26) { envSlide = e.type === 0x25 ? -e.value : e.value; slideCmd = true; }
            if (e.type === 0x29) { st.autoNum = e.value >> 4; st.autoDen = e.value & 15; }
            if (e.type === 0x23) { envPeriod = (envPeriod & 0xff00) | e.value; if (envAutoRow !== rowIdx) envPt3 = null; }
            if (e.type === 0x24) { envPeriod = (envPeriod & 0xff) | (e.value << 8); if (envAutoRow !== rowIdx) envPt3 = null; }
          }
          // Vibrato and E5 pitch are baked into the note's sample; a change while a note sounds switches to a sample that
          // bakes it from this row on (PT3 0xD1..0xEF keeps the sample position).
          const vibWas = JSON.stringify(st.vib);
          for (const e of cell.effects) {
            if (e.type === 0x04) st.vib = { ...st.vib, depth: e.value & 15, rate: e.value >> 4 };
            if (e.type === 0xe4) st.vib = { ...st.vib, fine: e.value };
            if (e.type === 0xe5) st.vib = { ...st.vib, pitch: e.value - 0x80 };
          }
          const vibChanged = JSON.stringify(st.vib) !== vibWas;
          // DIV_CMD_VOLUME runs before the note: it sets outVol only when no vol macro runs at that point.
          const nv0 = convertFurnaceNoteValue(cell), hadVolMacro = st.vmIns >= 0;
          if (nv0 >= 0 && nv0 <= 253) settleOutVol(st, ticksAt - spd);
          if (cell.volume >= 0) { if (!hadVolMacro) st.fOut = Math.min(15, cell.volume); st.stale = false; }
          if (cell.volume >= 0) st.vol = Math.min(15, cell.volume) << 8;
          let volSet = cell.volume >= 0;
          for (const e of cell.effects) {
            if (e.type === 0x0a) st.volSpeed = volSlideSpeed(e.value);
            if (e.type === 0xf8 || e.type === 0xf9) {
              st.vol = volStep(st.vol, e); st.volSpeed = 0; volSet = true; st.stale = false;
              if (!hadVolMacro) st.fOut = st.vol >> 8;
            }
          }
          let nv = convertFurnaceNoteValue(cell);
          const prevPos = st.fnv >= 0 ? st.pos : -1, prevCur = st.cur, prevPt = st.pt;
          st.porta = null;
          // A portamento to a sounding note only changes the pitch: its macros and vibrato run on (playback.cpp doNote; E1/E2
          // and, with newInsTriggersInPorta, an instrument change do restart them). PT3 restarts the sample and the
          // ornament on every note byte; C_SMPOS and C_ORPOS (special commands 3 and 4) then put both back.
          // shortcut: a volume slide baked in either note restarts them; upgrade when a song slides both at once.
          const porta03 = nv >= 0 && nv < 253 && wasOn && prevPos >= 0 && !(newIns && flags.newInsTriggersInPorta !== false)
            && (glides ? !st.shortPorta : cell.effects.some((e) => e.type === 0x03 && e.value > 0));
          const cont = porta03 && !st.hush && !st.baked && st.own > 0 && !volumeCurve(ch, o, r, st.vol, st.volSpeed).slid;
          if (porta03 && !cont) lossy.add('effect 03 with a volume slide or from volume 0 (macros restart on the note)');
          // Release (254/255) runs the macros past their release point (ay.cpp std.release(); the note keeps sounding).
          // PT3 has no release: the note is retriggered with a sample of the macro tails. Note off (253) cuts.
          let tail = (nv === 254 || nv === 255) && st.on ? releaseIns(st.ins) : null;
          if (tail === 'cut') { lossy.add('macro release tail (no free PT3 ornament; note cut)'); tail = null; nv = 253; }
          if (nv >= 253) st.on = false;
          // shortcut: the retrigger restarts a running 0A fade from the last set volume; upgrade if songs fade through a release.
          if (tail) {
            // The tail's own arp step replaces the one the note was moved by.
            st.n -= st.semi; st.fnv -= st.semi; st.pos -= st.semi * 128;
            st.semi = 0;
            note = 0x50 + Math.max(0, Math.min(95, st.n + tail.semi)); st.cur = 0; st.gl = '';
          }
          else if (nv === 253) note = 0xc0;
          else if (nv >= 0 && nv < 253) {
            st.on = true;
            channelsWithNotes[ch] = true;
            if (st.ins < 0) st.ins = 0;
            if (cont && st.vmIns >= 0) st.stale = false;
            else if (hasMacro(st.ins, MACRO_VOL)) { st.vmIns = st.ins; st.vmTick = ticksAt - spd; st.stale = false; }
            else { if (!brokenOutVol) st.fOut = st.vol >> 8; st.stale = brokenOutVol && hasMacro(st.ins, MACRO_WAVE); }
            const fixed = instrument(st.ins).fixed;
            if (fixed !== null) nv = fixed;
            st.semi = semiFree(ch, o, r, st.ins) ? instrument(st.ins).semi : 0; nv += st.semi;
            const p = placeNote(nv);
            st.shift = p.shift; st.over = nv - tune.noteOffset - p.n;
            st.n = p.n;
            note = 0x50 + p.n;
            // A PT3 note byte zeroes CrTnSl and the slide counter.
            st.fnv = nv; st.pos = toPos(nv); st.cur = 0; st.gl = ''; st.pt = null;
          }
          const isNote = note >= 0x50 && note < 0xc0;
          if (isNote) st.r6 = [...(cont ? st.r6 ?? [] : []), ...noiseFrom(ch, ticksAt - spd)];
          // Furnace resets vibratoPos only on a real note on (playback.cpp doNote): a 03 note or a release retrigger
          // restarts the PT3 sample but keeps the vibrato running from its row-start position.
          const keepVib = tail !== null || (nv >= 0 && nv < 253 && prevPos >= 0 && !glides && cell.effects.some((e) => e.type === 0x03 && e.value > 0));
          if (isNote && !cont) { if (!keepVib) st.vpos = 0; st.vib = { ...st.vib, start: 0, phase: st.vpos, skew: 0 }; st.noteTick = ticksAt - spd; st.noteFrame = frames - delay; }
          else if (vibChanged && (cont || st.on)) {
            // The old sample plays on from position p at note frame F: the new one bakes the change from tick S at frame p.
            const old = samples[st.own - 1], F = frames - delay - st.noteFrame;
            const p = !old ? F : F < old[1] ? F : old[0] + ((F - old[1]) % (old[1] - old[0]));
            st.vib = { ...st.vib, start: ticksAt - spd - st.noteTick, phase: st.vpos, skew: F - p };
            if (!cont && cell.instrument < 0) {
              const sample = old && st.ins >= 0 ? sampleFor(played(st), st.shift, st.mode, st.n, st.baked, true, false, st.vib, st.r6, st.envOut ? autoArp(st, instrument(st.ins).macros, ornaments[st.playOrn], st.envOff) : undefined, row.hz, { bytes: ornaments[st.playOrn], semi: 0 }) : 0;
              if (sample > 0) bentPlay(ch, frames - delay, lastBent, p);
              if (sample > 0) {
                if (sample !== st.outSample) { ops.push(0xd0 + sample); st.outSample = sample; }
                const at = stepAt(samples[sample - 1][0], samples[sample - 1][1], p);
                if (at !== st.at) smpPos = at;
                st.own = sample; st.truth = truth;
              }
              else lossy.add('vibrato or E5 change without a note (held until the next note)');
            }
          }
          // A note whose volume moves before the next note (0A, or cell volumes re-hitting a fade) bakes that curve into its
          // sample at channel volume 15. shortcut: the look-ahead stops at the pattern end; later changes are held.
          if (isNote) {
            const f = volumeCurve(ch, o, r, st.vol, st.volSpeed);
            // Cell volumes alone stay PT3 channel volume ops: a bake only when 0A moves the volume.
            st.baked = f.slid ? f.curve : undefined;
            st.bakeO = o; st.bakeEnd = f.end;
          } else if (st.baked && (o !== st.bakeO || r > st.bakeEnd) && (volSet || cell.effects.some((e) => e.type === 0x0a))) lossy.add('volume or 0A change after the pattern end of a fading note (held)');
          const wantVol = st.baked ? 15 : st.stale ? st.fOut : st.vol >> 8;
          // PT3 has no volume 0: 0xC0 is the release byte, which ends the row's decode (a byte after it was read as the next
          // row: remark_music f1428 played one row late). Volume 0 releases in the note's place; PT3's Volume stays.
          // A note that gets loud again without a new note runs on a silent sample until then (hush, below).
          if (st.hush && (note !== 0xd0 || wantVol > 0)) {
            if (note === 0xd0) { ops.push(0xd0 + st.hush); st.outSample = st.hush; }
            st.hush = 0;
          }
          if (wantVol !== st.outVol && (isNote || (volSet && !st.baked))) { if (wantVol === 0) vol0 = true; else { ops.push(0xc0 | wantVol); st.outVol = wantVol; } }
          if (note === 0xc0) bentPlay(ch, frames - delay);
          if (note === 0xc0) st.pt = null;
          if (note === 0xc0) st.slSpeed = st.glide = 0; // shortcut: note off ends the slide (Furnace only with noteOffResetsSlides)
          if (slideOn(ch) && st.fnv >= 0) for (const e of cell.effects) {
            if (e.type === 0xe1 || e.type === 0xe2) {
              const y = e.value & 15;
              st.glide = y ? (e.value >> 4) * 4 : 0; st.slSpeed = st.glide * slideMul;
              st.shortPorta = true; st.slTargetNote = st.fnv + (e.type === 0xe1 ? y : -y); st.slTarget = toPos(st.slTargetNote); st.slNote = true;
            }
            if (e.type === 0x01 || e.type === 0x02) {
              // shortcut: Furnace stops 01/02 at note 179/0 (limitSlides 156); the AY period clamp ends them first here.
              st.glide = 0; st.slSpeed = e.value * slideMul; st.slTarget = (e.type === 0x01 ? up : -up) * 1e9; st.slNote = false;
            }
            // 03 shares the slide state (playback.cpp): it replaces a running 01/02 and bends from the old pitch to
            // the row note.
            if (e.type === 0x03) {
              st.glide = e.value; st.shortPorta = false;
              if (e.value === 0) st.slSpeed = 0;
              else {
                if (nv >= 0 && prevPos >= 0 && tune.version < 6 && (prevCur !== 0 || prevPt)) {
                  // Header version 3 (OLDPRTM) starts C_PORTM at PrNote without CrTnSl, and PrNote is still the old note
                  // while a C_PORTM runs: start on the PT3 note nearest the pitch Furnace slid to and glide from there.
                  const want = clock / (16 * posHz(prevPos));
                  let n0 = 0;
                  for (let k = 1; k < 96; k++) if (Math.abs(Math.log(pt3Period(tune, k, clock) / want)) < Math.abs(Math.log(pt3Period(tune, n0, clock) / want))) n0 = k;
                  st.pos = prevPos; st.n = n0; st.shift = 0; note = 0x50 + n0;
                } else if (nv >= 0 && prevPos >= 0) { st.pos = prevPos; st.porta = { n: st.ptN, cur: prevPt ? prevPt.off : prevCur }; }
                st.slSpeed = e.value * slideMul; st.slTargetNote = st.fnv; st.slTarget = toPos(st.fnv); st.slNote = true;
              }
            }
          }
          if (st.ins >= 0 && (note !== 0xd0 || cell.instrument >= 0)) {
            const ins = tail ?? played(st);
            const orn = st.arp >= 0 ? arpWithMacro(ins, st.arpV, st.arp, st.arpLen) : ins.orn;
            const sample = sampleFor(ins, st.shift, st.mode, st.n, st.baked, true, tail !== null, st.vib, st.r6, isNote ? autoArp(st, ins.macros, ornaments[orn]) : undefined, row.hz, { bytes: ornaments[orn], semi: tail?.semi ?? 0 }, isNote && envPlayed(o, r));
            if (cont && sample > 0) smpPos = stepAt(samples[sample - 1][0], samples[sample - 1][1], Math.max(0, frames - delay - st.noteFrame - (st.vib.skew ?? 0)));
            if (tailAt > 0) smpPos = tailAt;
            st.own = sample; st.truth = truth;
            if (isNote && ins.lostOrn && orn === ins.orn) lossy.add(ORN_LOSS);
            bentPlay(ch, frames - delay, lastBent, cont ? smpPos : isNote ? 0 : frames - delay - st.noteFrame);
            if (cont && st.arp < 0) ornPos = stepAt(ornaments[orn][0], ornaments[orn][1], frames - delay - st.noteFrame);
            if (isNote && st.shift !== 0 && ornaments[orn].slice(2).some((x) => {
              const step = (x << 24) >> 24, want = Math.max(1, Math.min(4095, clock / (16 * furnaceHz(m.tuning > 0 ? m.tuning : 440, st.n + tune.noteOffset + st.over + step, srcClock))));
              return step !== 0 && Math.abs(1200 * Math.log2(Math.max(1, pt3Period(tune, Math.max(0, Math.min(95, st.n + step)), clock) + st.shift) / want)) > BENT_CENTS;
            })) lossy.add('arpeggio on a note outside PT3 C-1..B-8 (steps move from the edge note)');
            if (sample === 0) { lossy.add('macro release tail (no free PT3 sample; note cut)'); note = 0xc0; }
            // ay.cpp writes the auto-envelope period (and an ex2 shape) to the chip from any channel, also one that does not
            // play the envelope: another channel's envelope follows this tone. Env_En stays masked by the sample's steps.
            else if (sampleUsesEnv(samples[sample - 1] ?? []) || (isNote && autoRatio(st, ins.macros).every((x) => x > 0))) {
              // shortcut: PT3 retriggers R13 on every envelope command; Furnace only when the shape value changes.
              // Repeating shapes (8, 10, 12, 14) can differ in phase per note; exact only with a player that sets the period alone.
              // The envelope period is set once per note, for one step the ornament repeats (envSemi): exact when it settles on
              // that step (a sustained arp macro) or when the sample's envelope offsets follow it, lossy when it keeps cycling.
              const ob = ornaments[orn], tail = ob.slice(2 + ob[0]), held = envSemi(ob) + (bakedOff ?? 0);
              if (bakedOff === null && tail.some((x) => x !== tail[0]) && (ins.macros.some((x) => (x.code === MACRO_AUTO_NUM || x.code === MACRO_AUTO_DEN) && x.length > 0) || st.autoNum > 0)) lossy.add(ENV_ARP_LOSS);
              ops.unshift(...envBytes(st, ins.macros, true, held), sample * 2, ...(orn !== st.outOrn ? [0x40 | orn] : []));
              st.outSample = sample; st.outOrn = st.playOrn = orn; st.envOut = true; st.envOff = bakedOff ?? 0; envSet = true;
            } else if (note === 0xd0 && st.envOut && cell.effects.some((e) => [0x22, 0x23, 0x24, 0x29].includes(e.type))) {
              // Envelope effect without a note: 0xB2..0xBF sets shape 1..14 and the period, keeping the sample.
              const eb = envBytes(st, ins.macros, false, envSemi(ornaments[orn]) + st.envOff);
              if (eb[0] - 0x10 <= 14) { ops.push(0xb1 + eb[0] - 0x10, eb[1], eb[2]); envSet = true; }
              else lossy.add('envelope shape 15 set without a note (PT3 0xB2..0xBF reaches 1..14)');
            } else if (sample !== st.outSample || orn !== st.outOrn || st.envOut) {
              // On a note row (positions reset anyway) one changed field takes a 1-byte op: 0xD1..0xEF sample (0xD0 would end the row), 0x40..0x4F ornament.
              const one = isNote && !st.envOut ? (orn === st.outOrn && sample > 0 ? [0xd0 + sample] : sample === st.outSample ? [0x40 | orn] : null) : null;
              ops.unshift(...(one ?? [0xf0 | orn, sample * 2])); st.outSample = sample; st.outOrn = st.playOrn = orn; st.envOut = false;
            }
          }
          for (const e of cell.effects) {
            if (e.type < 0 || [0x00, 0x04, 0x09, 0x0f, 0x0b, 0x0d, 0xe0, 0xf0, 0xf8, 0xf9, 0xfd, 0xfe, 0xff, 0x20, 0x21, 0x22, 0x23, 0x24, 0x25, 0x26, 0x29, 0xe4, 0xe5].includes(e.type)) continue;
            if (e.type === 0xe3 && e.value === 0) continue;
            if (e.type === 0x0a && (isNote || e.value <= 0 || (st.baked && o === st.bakeO && r <= st.bakeEnd))) continue;
            if (slideOn(ch) && [0x01, 0x02, 0x03, 0xe1, 0xe2].includes(e.type)) continue;
            lossy.add(`effect ${e.type.toString(16).toUpperCase().padStart(2, '0')} (not played; ${(e.type === 0xec || e.type === 0xed) && split < 2 ? 'its row cuts do not fit the module' : 'no PT3 command does this here'})`);
          }
        }
        if (st.vib.depth > 0) st.vpos = (st.vpos + st.vib.rate * spd) & 63;
        for (let k = 0; k < spd && st.volSpeed !== 0; k++) {
          st.vol += st.volSpeed;
          if (st.vol <= 0 || st.vol >= VOL_TOP) { st.vol = Math.max(0, Math.min(VOL_TOP, st.vol)); st.volSpeed = 0; }
        }
        const sst = chan[ch], pos0 = sst.pos, env0: number | null = envPt3;
        const gl = slideOn(ch) ? glissando(chan[ch], spd, delay, (carry >> ch) & 1 && prevRow && (note === 0xd0 || chan[ch].porta) ? { e: prevRow.e[ch], delay: prevRow.delay } : undefined, r + 1 < orderLen[o] ? { cell: cellAt(ch, o, r + 1) } : undefined) : null;
        // ay.cpp writes the auto-envelope period on every tick the tone period changes: a slide moves the envelope too.
        // shortcut: PT3 gets the slid period once per row (row end) and retriggers R13; exact only with a player change.
        if (sst.pos !== pos0 && !envSet && !envLive && sst.envOut && sst.ins >= 0 && autoRatio(sst, instrument(sst.ins).macros).every((x) => x > 0)) {
          const eb = envBytes(sst, instrument(sst.ins).macros, false, envSemi(ornaments[sst.outOrn]) + sst.envOff, sst.pos);
          if (eb[0] - 0x10 <= 14 && envPt3 !== env0) { ops.push(0xb1 + eb[0] - 0x10, eb[1], eb[2]); envSet = true; } else envPt3 = env0;
        }
        if (gl) { ops.push(gl.op); args.push(...gl.args); }
        // SETENV stops the PT3 slide (CurEDel = 0) where Furnace's keeps running: restart it after every envelope set.
        // shortcut: PT3 adds the first step after the frame's register write, one frame after ay.cpp; exact only with a player change.
        if (envSet) run = { base: Math.round(envNow()), d: 0, a: 0, at: frames - delay };
        if (!envLive && (slideCmd || (envSet && envSlide !== 0))) {
          const [d, lo, hi] = englsArgs(row.hz), at = frames - delay;
          ops.push(0x08); args.unshift(d, lo, hi);
          run = { base: runAt(at), d, a: ((lo | (hi << 8)) << 16) >> 16, at };
        }
        // The player runs the special commands last-pushed first, so the last op's arguments come first.
        if (ch === 0 && delay !== curDelay) { curDelay = delay; ops.push(0x09); args.unshift(delay); }
        // A vibrato or instrument change under the silent frames sent another sounding sample: silence that one too.
        const heard = chan[ch].outSample > 0 && !(chan[ch].hush && chan[ch].outSample === chan[ch].quiet);
        if (heard) chan[ch].smp = chan[ch].outSample;
        // Furnace keeps a note at volume 0 running, and a later volume rise plays it (Second_Addition fades its first note in
        // from 0): swap in silent frames of the same length and loop, and the rise swaps the note's own sample back.
        if (chan[ch].hush ? heard : vol0 && chan[ch].on && chan[ch].smp > 0 && risesLater(ch, o, r)) {
          const quiet = silentSample(samples[chan[ch].smp - 1]);
          if (quiet) { ops.push(0xd0 + quiet); chan[ch].hush = chan[ch].smp; chan[ch].outSample = chan[ch].quiet = quiet; }
          else { chan[ch].hush = 0; vol0 = true; lossy.add('volume rise after volume 0 without a note (no free PT3 sample; silent)'); }
        }
        if (chan[ch].hush) vol0 = false;
        // A note at volume 0 still sets the pitch a following 03 slides from (remark_music row 46): play it on a silent
        // sample, so PT3's Note moves while the channel stays quiet; the next sounding note re-sends its own sample.
        if (vol0 && note >= 0x50 && note < 0xb0) {
          const quiet = silentSample();
          if (quiet) { ops.push(0xd0 + quiet); chan[ch].outSample = quiet; vol0 = false; }
          else lossy.add('note at volume 0 (released; a following 03 starts from the note before)');
        }
        if (vol0) note = 0xc0;
        else if (note >= 0x50 && note < 0xb0) chan[ch].ptN = note - 0x50;
        if (note === 0xc0) st.truth = null;
        if (note >= 0x50 && note < 0xb0) st.at = 0;
        if (smpPos >= 0) st.at = smpPos;
        if (st.outSample > 0) st.play = st.outSample;
        if (st.truth && resync !== undefined && !st.hush && st.play > 0) {
          const tr = st.truth, from = Math.max(0, frames - delay - st.noteFrame - (st.vib.skew ?? 0));
          let b = samples[st.play - 1], bad = outOfStep(tr, from, b, st.at, delay);
          if (bad > 0 && !tr.noisy) {
            let top = st.at, topBad = bad;
            for (let q = 0; q < b[1] && topBad > 0; q++) { const n = outOfStep(tr, from, b, q, delay); if (n < topBad) { topBad = n; top = q; } }
            const next = topBad >= resync ? chainSample(tr, from) : 0;
            if (next > 0) {
              b = samples[next - 1]; st.at = smpPos = 0; st.play = st.outSample = st.smp = next;
              ops.push(0xd0 + next); bad = outOfStep(tr, from, b, 0, delay);
            } else if (bad - topBad >= resync) { st.at = smpPos = top; bad = topBad; }
          }
          drift += bad;
        }
        // The note byte itself starts both at 0.
        if (smpPos > 0 || (smpPos === 0 && note === 0xd0)) { ops.push(0x03); args.unshift(smpPos); }
        if (ornPos > 0) { ops.push(0x04); args.unshift(ornPos); }
        if (ornPlan.uses && st.on && st.playOrn > 0) {
          const ob = ornaments[st.playOrn], k = ob.join(','), f0 = frames - delay - st.noteFrame;
          for (let f = 0; f < delay; f++) if (ob[2 + stepAt(ob[0], ob[1], f0 + f)] !== 0) ornPlan.uses.set(k, (ornPlan.uses.get(k) ?? 0) + 1);
        }
        if (st.play > 0) st.at = stepAt(samples[st.play - 1][0], samples[st.play - 1][1], st.at + delay);
        rows[ch].push({ ops, note, args });
      }
      prevRow = { e: rows.map((c) => c[c.length - 1]), delay };
      // ay.cpp tick(): the slide moves the chip period, so a later note's envelope set writes the slid period.
      for (let k = 0; k < spd && envSlide !== 0 && !envLive; k++) {
        envSlideLow += envSlide;
        for (; envSlideLow > 7 || envSlideLow < -7; envSlideLow -= 8 * Math.sign(envSlideLow)) {
          const dir = Math.sign(envSlideLow);
          if (envPt3 !== null) envPt3 = Math.max(0, Math.min(0xffff, envPt3 + (dir * clock) / srcClock));
          else envPeriod = Math.max(0, Math.min(0xffff, envPeriod + dir));
        }
        if (chan.some((c) => c.on && c.envOut) && Math.abs(1200 * Math.log2(Math.max(1, runAt(frames - delay + Math.floor((k * delay) / spd))) / Math.max(1, envNow()))) > BENT_CENTS) slideOff++;
      }
    }
  }
  // A stopped song repeats one silent position.
  if (stops) { orderRows.push([0, 1, 2].map(() => [{ ops: [], note: 0xc0, args: [] }])); loopOrder = endOrder; }
  if (drift > 0) lossy.add(DRIFT_LOSS, drift);
  if (slideOff > 0) lossy.add(`envelope slide more than ${BENT_CENTS} cents off on some ticks (PT3 moves the envelope in whole periods, from the next frame on)`, slideOff);
  const patternBytes: number[][][] = orderRows.map((rows) => rows.map(packRows));
  for (let ch = 0; ch < CHANNELS; ch++) bentPlay(ch, frames);

  // Module layout.
  const patKey = new Map<string, number>();
  const patList: number[][][] = [];
  const positions: number[] = [];
  for (const p of patternBytes) {
    const k = p.map((c) => c.join(',')).join('|');
    if (!patKey.has(k)) { patKey.set(k, patList.length); patList.push(p); }
    positions.push(patKey.get(k)! * 3);
  }
  const posAt = 201, patTab = posAt + positions.length + 1;
  const blobs: number[][] = [...samples, ...ornaments];
  const body: number[] = [];
  const blobPtr: number[] = [];
  let at = patTab + patList.length * 6;
  for (const b of blobs) { blobPtr.push(at); body.push(...b); at += b.length; }
  // Every pattern has a pointer per channel, so equal channel streams of different patterns are stored once.
  const streamAt = new Map<string, number>();
  const patPtr: number[][] = patList.map((p) => p.map((c) => {
    const k = c.join(',');
    let a = streamAt.get(k);
    if (a === undefined) { a = at; streamAt.set(k, a); body.push(...c); at += c.length; }
    return a;
  }));
  const mod = new Uint8Array(at);
  const put = (o: number, text: string, len: number): void => { for (let i = 0; i < len; i++) mod[o + i] = text.charCodeAt(i) || 0x20; };
  put(0, `ProTracker 3.${tune.version} compilation of`, 30);
  put(30, title.replace(/[^\x20-\x7E]/g, '?'), 32);
  put(62, ' by ', 4);
  put(66, author.replace(/[^\x20-\x7E]/g, '?'), 32);
  mod[99] = tune.table; mod[100] = Math.max(1, firstDelay); mod[101] = positions.length + 1;
  mod[102] = Math.min(loopOrder, positions.length - 1);
  const w = (o: number, v: number): void => { mod[o] = v & 0xff; mod[o + 1] = v >> 8; };
  w(103, patTab);
  const nS = samples.length;
  for (let i = 0; i < 32; i++) w(105 + i * 2, i >= 1 && i <= nS ? blobPtr[i - 1] : blobPtr[0] ?? posAt);
  for (let i = 0; i < 16; i++) w(169 + i * 2, i < ornaments.length ? blobPtr[nS + i] : blobPtr[nS]);
  positions.forEach((p, i) => { mod[posAt + i] = p; });
  mod[posAt + positions.length] = 0xff;
  patPtr.forEach((p, i) => p.forEach((a, c) => w(patTab + i * 6 + c * 2, a)));
  mod.set(body, patTab + patList.length * 6);
  if (mod.length > MODULE_CAP) throw new Error(`The PT3 module is ${mod.length} bytes; the player has room for ${MODULE_CAP}. Shorten the song.`);
  if (!channelsWithNotes.some(Boolean)) lossy.add('no notes in the first three channels');
  return { song: { module: mod, lossy: lossy.list(), channelsWithNotes, frames }, samples: samples.length, orns: ornaments.length, tailUses, bentFrames, slideBad };
}

export interface Pt3Player { bytes: Uint8Array; loadAddress: number; entry: number; dataAddress: number; bankOffset: number; rateOffset?: number }

/** BASIC loader, player code block at 32768, the module in bank 0 at 49152 (CLEAR 32767; LOAD ""CODE; OUT 32765; RANDOMIZE USR). */
export function buildZxPt3Tap(module: Uint8Array, player: Pt3Player, title = 'devilbox', playerHz = 50): Uint8Array {
  const code = Uint8Array.from(player.bytes);
  code[player.bankOffset] = 0x10;
  if (playerHz !== 50) {
    if (playerHz !== 60 || player.rateOffset === undefined) throw new Error(`The ZX PT3 player has no ${playerHz} Hz mode.`);
    code[player.rateOffset] = 1;
  }
  const name = title.replace(/[^\x20-\x7E]/g, '?').slice(0, 10);
  const loader = basicLoader([0], player, [...PT3_CREDIT, ...(title ? [title.slice(0, 32)] : [])]);
  const parts = [
    tapBlock(0x00, header(0, name, loader.length, 10, loader.length)), tapBlock(0xFF, loader),
    ...codeBlocks('player', player.loadAddress, code),
    ...codeBlocks('song', player.dataAddress, module),
  ];
  const tap = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let o = 0;
  for (const p of parts) { tap.set(p, o); o += p.length; }
  return tap;
}

export { MODULE_BASE };

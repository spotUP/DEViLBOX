/**
 * maniacsOfNoiseGrid.ts - the Maniacs of Noise tracker grid, read from the module's own sequences and patterns.
 *
 * Source of truth: third-party/nuade/players/maniacsofnoise (mon_module.c detection and layouts, mon_commands.c
 * grammar, mon_voice.c / mon_old.c / mon_new.c timing and pitch, mon_walk.c block walk). A module is the replayer's
 * 68k image (file offset = address): three entry jumps, then code, then a data block whose song table, instrument
 * records and period table lie at version-specific offsets (MON_LAYOUTS below, matched by an FNV-1a signature of the
 * code).
 *
 * A song record holds four sequence offsets (from the song table; 0 = voice off), the master volume and the tempo.
 * A sequence is a list of words: below 0xF000 a pattern offset, from 0xF000 a command (Transpose, Repeat, FadeIn,
 * FadeOut, Tempo, Jump, Stop). A pattern is a byte list ended by End: a note byte is followed by a length (ticks =
 * length * tempo); the other commands are described by monCommandOf(). A note plays the period
 * (periodTable[note + transpose] * instrument tuning) >> 10. The grid note is the typed note: the period of the stored
 * byte without the sequence's transpose, read through periodToPitch (428 = C-2, measured, not a base constant; the player's low periods are the octave below C-0); the
 * semitones the transpose adds are the placement's `playTranspose`. A voice that loops a wave of 64 bytes or less is named
 * as it is heard, waveShift semitones above its period (audibleShift: 64 bytes 12, 32 bytes 24, 16 bytes 36); a sample
 * keeps its period's name.
 *
 * Layers (docs/FORMAT_COMMAND_STREAM_GRID.md): blockRows carry every sequence and pattern a voice reaches byte-exact,
 * one carrier cell per byte (cutoff = 1, period = byte). The display grid is one row per interrupt tick of the subsong,
 * from its start to the tick where the player's state repeats (or the song stops or fades out).
 * A stored note byte is played by every repeat that reaches it: `placements`.
 *
 * Columns (each is the argument byte of the command in force when the note starts, so every note that command reaches
 * shows, and an edit writes, the same byte): instrument column = Instrument argument + 1; volume column = Volume
 * argument + 0x10 (0..64 only; blank = the instrument's own volume, which an Instrument command brings back); effect 1
 * (3xx) = the Slide start-note byte and effect 2 (4xx) = the Slide length byte, on the one note a Slide precedes. 4xx
 * alone = a SlideNote: the pitch glides there from the note before without a new attack. A Release, Wait or Rest shows as
 * a note-off. Note lengths change the tick count (the rows move), so they are not a column.
 * Subsongs: `subsong` picks the song record; the count is the module's subsongCount byte.
 */
import type { Pattern, TrackerCell } from '@/types';
import { cellFieldsEqual } from '@/engine/uade/UADEPatternEncoder';
import { periodToPitch } from '@/lib/amiga/periodNotes';
import { audibleShift } from '@/lib/amiga/audibleShift';
import { NOTE_OFF_VALUE, isPitchedNote, pitchToNoteValue } from '@/lib/tracker/noteValue';

export const MANIACS_OF_NOISE_ROWS_PER_PATTERN = 64;
export const MON_VOLUME_BASE = 0x10;
export const MON_SLIDE_NOTE_EFFECT = 0x03;
export const MON_SLIDE_LENGTH_EFFECT = 0x04;
const MAX_TICKS = 30000;
const COMMAND_GUARD = 4096;
const VOICES = 4;
const INSTRUMENT_BYTES = 64;
const MAX_SUBSONGS = 0x7f;
const MASK_ADDRESS = 0xc;
/** Entries of the period table, the same in all versions (8192 down to 135). */
const PERIOD_ENTRIES = 72;
/** DeliTracker's volume, the song volume at the start (maniacsofnoise.c MASTER_VOLUME). */
const MASTER_VOLUME = 64;
const FNV_SEED = 0xcbf29ce484222325n;
const FNV_PRIME = 0x100000001b3n;

type Version = 'Gyroscope' | 'FlimbosQuest' | 'DeathTrap' | 'DragonWars' | 'MysteryWorldsEnd';

interface Layout {
  version: Version; signature: bigint; codeStart: number;
  interrupt: number; start: number; base: number; songTable: number; stride: number; periodTable: number; subsongCount: number;
}

const L = (version: Version, signature: bigint, interrupt: number, start: number, base: number, songTable: number,
  stride: number, periodTable: number, subsongCount: number, codeStart = 0): Layout =>
  ({ version, signature, codeStart, interrupt, start, base, songTable, stride, periodTable, subsongCount });

const MON_LAYOUTS: Layout[] = [
  L('Gyroscope', 0xFA6BCD0FF900A6F7n, 0x156, 0x62, 0x662, 0x1CA, 16, 0x13A, 0x134),
  L('FlimbosQuest', 0xB64E92DF48E1501Dn, 0x17E, 0x8A, 0x6A2, 0x1E2, 16, 0x152, 0x14C),
  L('DeathTrap', 0xE7D3E4869AC694CFn, 0x19A, 0xA4, 0x68C, 0x5C2, 12, 0x1B2, 0x1AC),
  L('DeathTrap', 0x423B2D249E7E8B0Fn, 0x19A, 0xA4, 0x68C, 0x5C2, 12, 0x1B2, 0x1AC),
  L('DragonWars', 0xC90A6CA2679CC325n, 0x19A, 0xA4, 0x6FA, 0x5C2, 12, 0x1B2, 0x1AC),
  L('MysteryWorldsEnd', 0x190BD113467DBD36n, 0x19A, 0xA4, 0x7DA, 0x5C2, 12, 0x1B2, 0x1AC, 0x30),
];

/** mon_module.c wave_table: address of the wave table, only in the version whose wave lists hold table indexes. */
const MYSTERY_WORLDS_WAVE_TABLE = 0x1aa4;

const be16 = (b: Uint8Array, o: number): number => (o >= 0 && o + 1 < b.length ? (b[o] << 8) | b[o + 1] : 0);
const s16 = (v: number): number => (v << 16) >> 16;
const pcTarget = (b: Uint8Array, at: number): number => at + s16(be16(b, at));

export interface ManiacsOfNoiseModule {
  layout: Layout; base: number; songs: number; instruments: number; subsongCount: number;
}

/** FNV-1a of the code from `first` to `end`; a `lea d16(pc),a3` that loads the voice mask address counts as zero. */
function codeSignature(b: Uint8Array, first: number, end: number): bigint | null {
  if (first > end || end > b.length) return null;
  let hash = FNV_SEED;
  for (let at = first; at < end; at++) {
    const word = at - ((at - first) & 1);
    const masked = word >= first + 2 && be16(b, word - 2) === 0x47fa && pcTarget(b, word) === MASK_ADDRESS;
    hash = BigInt.asUintN(64, (hash ^ BigInt(masked ? 0 : b[at])) * FNV_PRIME);
  }
  return hash;
}

/** mon_locate: the module's version layout and data block, or null when the file is not a known Maniacs of Noise module. */
export function detectManiacsOfNoise(b: Uint8Array): ManiacsOfNoiseModule | null {
  if (b.length < 0x100) return null;
  const jumps: number[] = [];
  for (let i = 0; i < 3; i++) {
    if (be16(b, i * 4) !== 0x4efa) return null;
    jumps.push(pcTarget(b, i * 4 + 2));
  }
  const [init, interrupt, startSong] = jumps;
  if (be16(b, init) !== 0x4bfa || (be16(b, init + 4) << 16 | be16(b, init + 6)) >>> 0 !== 0x08ad0000) return null;
  const base = pcTarget(b, init + 2);
  if (be16(b, startSong + 0x16) !== 0xb02d) return null;
  const countOffset = s16(be16(b, startSong + 0x18));
  const signature = codeSignature(b, init, base);
  if (signature === null) return null;
  const layout = MON_LAYOUTS.find(l => l.signature === signature && (l.codeStart === 0 || l.codeStart === init)
    && l.subsongCount === countOffset && interrupt - init === l.interrupt && startSong - init === l.start
    && base - init === l.base);
  if (!layout) return null;
  const countAt = base + layout.subsongCount;
  if (countAt >= b.length || b[countAt] === 0 || b[countAt] > MAX_SUBSONGS || base > b.length || layout.songTable >= b.length - base) return null;
  const songs = base + layout.songTable;
  const subsongCount = b[countAt];
  return { layout, base, songs, subsongCount, instruments: songs + subsongCount * layout.stride };
}

export type MonCommand = 'Note' | 'End' | 'Instrument' | 'Volume' | 'Slide' | 'SlideNote' | 'Release' | 'Arpeggio' | 'Wait' | 'Swing' | 'Rest' | 'Unknown';

/** mon_pattern_command: which command a pattern byte is. */
export function monCommandOf(version: Version, byte: number): MonCommand {
  if (version === 'Gyroscope') {
    switch (byte) {
      case 0xff: return 'End';
      case 0xfe: return 'Instrument';
      case 0xfd: return 'Volume';
      case 0xfc: return 'Slide';
      case 0xfb: return 'SlideNote';
      default: return 'Note';
    }
  }
  if ((byte & 0x80) === 0) return 'Note';
  const old: MonCommand[] = ['End', 'Instrument', 'Volume', 'Slide', 'SlideNote', 'Release'];
  const next: MonCommand[] = [...old, 'Arpeggio', 'Wait', 'Swing', 'Rest'];
  const table = version === 'FlimbosQuest' ? old : next;
  return table[byte & 0xf] ?? 'Unknown';
}

const ARGS: Record<MonCommand, number> = {
  Note: 1, End: 0, Instrument: 1, Volume: 1, Slide: 2, SlideNote: 3, Release: 1, Arpeggio: 2, Wait: 1, Swing: 1, Rest: 1, Unknown: 0,
};

const isOld = (v: Version): boolean => v === 'Gyroscope' || v === 'FlimbosQuest';

type SeqCommand = 'Transpose' | 'Repeat' | 'FadeIn' | 'FadeOut' | 'Tempo' | 'Jump' | 'Stop' | 'Unknown';
const SEQ_COMMANDS: SeqCommand[] = ['Transpose', 'Repeat', 'FadeIn', 'FadeOut', 'Tempo', 'Jump', 'Stop'];
const seqCommandOf = (word: number): SeqCommand => SEQ_COMMANDS[(word >> 8) & 0xf] ?? 'Unknown';
const isPatternWord = (word: number): boolean => word < 0xf000;

/** The note byte a voice plays is valid when it reads as a Note. */
const isNoteByte = (version: Version, byte: number): boolean => monCommandOf(version, byte) === 'Note';

export interface ManiacsOfNoiseSample { pcm: Uint8Array; loopStart: number; loopEnd: number }

/**
 * The sound of instrument `n` (0-based), as the player's own mon_instrument_pcm reads it: a sample with its loop, or
 * the first wave of the instrument's wave list, looped whole. Null when the record leads to no sound in the file.
 */
export function maniacsOfNoiseSample(b: Uint8Array, m: ManiacsOfNoiseModule, n: number): ManiacsOfNoiseSample | null {
  const { version } = m.layout;
  const at = m.instruments + n * INSTRUMENT_BYTES;
  if (at + INSTRUMENT_BYTES > b.length) return null;
  const isSample = isOld(version) ? b[at] === 0 : b[at] !== 0 || version === 'DragonWars';
  let start = m.songs + (((be16(b, at + 4) << 16) | be16(b, at + 6)) >>> 0);
  let words = be16(b, at + 8);
  if (!isSample) {
    const wave = firstWave(b, m, m.songs + s16(be16(b, at + 4)));
    if (!wave) return null;
    ({ start, words } = wave);
  }
  start -= start & 1; // Paula reads words
  if (words === 0 || start < 0 || start >= b.length) return null;
  const pcm = b.slice(start, start + words * 2);
  if (!isSample) return { pcm, loopStart: 0, loopEnd: pcm.length };
  const loop = be16(b, at + 10);
  if (loop === 0xffff || loop >= words) return { pcm, loopStart: 0, loopEnd: 0 };
  const from = version === 'Gyroscope' ? s16(loop) : s16(loop) * 2;
  return from >= 0 && from < pcm.length ? { pcm, loopStart: from, loopEnd: pcm.length } : { pcm, loopStart: 0, loopEnd: 0 };
}

/** The first wave a wave list plays: its commands set the length or the speed, a jump first means no wave. */
function firstWave(b: Uint8Array, m: ManiacsOfNoiseModule, list: number): { start: number; words: number } | null {
  if (m.layout.version === 'MysteryWorldsEnd') {
    for (let at = list, g = 0; g < COMMAND_GUARD && at >= 0 && at < b.length; g++, at += 2) {
      if (b[at] === 0xff) return null;
      if (b[at] === 0xfe) continue;
      const entry = MYSTERY_WORLDS_WAVE_TABLE + b[at] * 4;
      return { words: be16(b, entry), start: m.songs + s16(be16(b, entry + 2)) };
    }
    return null;
  }
  let words = 0;
  for (let at = list, g = 0; g < COMMAND_GUARD && at >= 0 && at < b.length; g++, at += 4) {
    const word = be16(b, at);
    if (word === 0xffff) return null;
    if (word === 0xfffd) words = be16(b, at + 2);
    else if (word !== 0xfffe) return { words, start: m.songs + s16(word) };
  }
  return null;
}

/** The longest loop that is one wave cycle to the ear. */
const LONGEST_WAVE = 64;

/**
 * Semitones instrument `n` (0-based, -1 = none selected) sounds above its period's name; 0 for a sample.
 * shortcut: the first wave names every note; a wave list that changes its wave length while the note plays moves the pitch heard.
 */
export function maniacsOfNoiseWaveShift(b: Uint8Array, m: ManiacsOfNoiseModule, n: number): number {
  const sound = n >= 0 ? maniacsOfNoiseSample(b, m, n) : null;
  const loop = sound ? sound.loopEnd - sound.loopStart : 0;
  return loop > 0 && loop <= LONGEST_WAVE ? audibleShift(loop) : 0;
}

export interface ManiacsOfNoisePlacement {
  voice: number; tick: number;
  /** File offset of the stored note byte. */
  offset: number;
  /** The typed note; the player sounds it `playTranspose` semitones higher. */
  note: number;
  playTranspose: number;
  /** Grid note minus the stored byte. */
  delta: number;
  instrument: number;
  transpose: number;
  tuning: number;
  /** Semitones the voice's wave adds to the period's name (maniacsOfNoiseWaveShift). */
  waveShift: number;
  /** File offset of the Instrument argument in force (-1 = the voice's default instrument). */
  instrumentAt: number;
  /** Volume argument in force: its offset (-1 = none yet) and value. */
  volumeAt: number; volume: number;
  /** The Slide before this note: offsets and values of its start-note and length bytes (-1 = no slide; a SlideNote has only a length). */
  slideNoteAt: number; slideNote: number; slideLengthAt: number; slideLength: number;
}

/** One play of a timed Note, Release or Rest item: the ticks it holds, for a note typed inside them. */
export interface ManiacsOfNoiseHold {
  voice: number; tick: number; dur: number;
  /** File offset of the item (its command byte; the length byte follows). */
  offset: number;
  /** A Release or Rest (a note may replace it from its first tick). */
  rest: boolean;
  /** Ticks per length unit (the tempo) when the item was read. */
  unit: number;
  /** File offset of the pattern that holds the item. */
  pattern: number;
  transpose: number; tuning: number; waveShift: number;
  /** Grid instrument in force; `instrumentSet` = an Instrument command chose it. */
  instrument: number; instrumentSet: boolean;
}

export interface ManiacsOfNoiseGrid {
  patterns: Pattern[];
  voices: number;
  filePatternAddrs: number[];
  filePatternSizes: number[];
  trackMap: number[][];
  blockRows: TrackerCell[][];
  placements: ManiacsOfNoisePlacement[];
  holds: ManiacsOfNoiseHold[];
  /** File offsets of the sequence words that name a pattern. */
  patternWords: number[];
  ticks: number;
  /** The tick the song goes round to, on a pattern boundary; -1 = the song ends. */
  loopTick: number;
  module: ManiacsOfNoiseModule;
  /** Highest instrument number any voice selects, plus one. */
  instrumentCount: number;
}

export function encodeManiacsOfNoiseStream(rows: TrackerCell[]): Uint8Array {
  return Uint8Array.from(rows, c => (c.period ?? 0) & 0xff);
}

const emptyCell = (): TrackerCell => ({ note: 0, instrument: 0, volume: 0, effTyp: 0, eff: 0, effTyp2: 0, eff2: 0 });

const periodEntry = (b: Uint8Array, m: ManiacsOfNoiseModule, note: number): number => be16(b, m.base + m.layout.periodTable + note * 2);
/** mon_scaled_period: table entry times tuning, shifted by 10. */
const scaledPeriod = (b: Uint8Array, m: ManiacsOfNoiseModule, note: number, tuning: number): number =>
  Number((BigInt(periodEntry(b, m, note & 0xff)) * BigInt(tuning)) >> 10n) & 0xffff;
const heardPitch = (b: Uint8Array, m: ManiacsOfNoiseModule, byte: number, transpose: number, tuning: number): number | null => {
  const period = scaledPeriod(b, m, (byte + transpose) & 0xff, tuning);
  return period > 0 ? periodToPitch(period) : null;
};

/** The typed note of a stored byte (`waveShift` above its period's name), and the semitones the sequence's transpose adds to it when it plays; null = no pitch. */
function typedNote(b: Uint8Array, m: ManiacsOfNoiseModule, byte: number, transpose: number, tuning: number, waveShift: number): { note: number; playTranspose: number } | null {
  const played = heardPitch(b, m, byte, transpose, tuning);
  if (played === null) return null;
  const heard = played + waveShift;
  // A byte past the table is only a note with its transpose: the typed note is the one heard, less that transpose.
  const own = byte < PERIOD_ENTRIES ? heardPitch(b, m, byte, 0, tuning) : played - ((transpose << 24) >> 24);
  const pitch = own !== null && pitchToNoteValue(own + waveShift) !== 0 ? own + waveShift : heard;
  const note = pitchToNoteValue(pitch);
  return note === 0 ? null : { note, playTranspose: heard - pitch };
}

/** One past the last byte of a pattern: the grammar to its End command. */
function patternEnd(b: Uint8Array, version: Version, start: number): number {
  let at = start;
  while (at < b.length) {
    const cmd = monCommandOf(version, b[at]);
    if (cmd === 'Unknown') return Math.min(at + 1, b.length);
    at += 1 + ARGS[cmd];
    if (cmd === 'End') break;
  }
  return Math.min(at, b.length);
}

interface Voice {
  running: boolean; track: number; sequence: number; pattern: number; patternStart: number;
  repeat: number; transpose: number; ticksLeft: number; restart: boolean; instrument: number; instrumentNumber: number; swing: number;
  instrumentAt: number; volumeAt: number; volume: number; slideAt: number;
}

/**
 * Build the grid of a Maniacs of Noise module (`subsong`, 0-based); null when it is not one. `waveNames` false names every
 * note by its period, as grids saved before 2026-12-24 do (moduleNoteNames.ts).
 */
export function buildManiacsOfNoiseGrid(buf: Uint8Array, sourceFile: string, subsong = 0, waveNames = true): ManiacsOfNoiseGrid | null {
  const m = detectManiacsOfNoise(buf);
  if (!m) return null;
  const { version, stride } = m.layout;
  const old = isOld(version);
  const u8 = (o: number): number => (o >= 0 && o < buf.length ? buf[o] : 0);
  const songAt = (offset: number): number => m.songs + s16(offset);
  if (subsong < 0 || subsong >= m.subsongCount) return null;
  const record = m.songs + subsong * stride;
  const tracks = Array.from({ length: VOICES }, (_, i) => be16(buf, record + i * 2));
  let tempo = u8(record + 10);

  const blockIndex = new Map<number, number>();
  const blockRows: TrackerCell[][] = [];
  const addrs: number[] = [];
  const sizes: number[] = [];
  const patternWords: number[] = [];
  const addBlock = (start: number, end: number): void => {
    if (blockIndex.has(start) || start < 0 || start >= buf.length || end <= start) return;
    blockIndex.set(start, blockRows.length);
    blockRows.push(Array.from(buf.subarray(start, end), byte => ({ ...emptyCell(), cutoff: 1, period: byte })));
    addrs.push(start);
    sizes.push(end - start);
  };
  // Static blocks: each voice's sequence (to its first Stop or Jump word) and the patterns it names.
  for (let v = 0; v < VOICES; v++) {
    if (tracks[v] === 0) continue;
    const track = songAt(tracks[v]);
    let at = track;
    for (let n = 0; n < COMMAND_GUARD && at + 1 < buf.length; n++) {
      const word = be16(buf, at);
      at += 2;
      if (isPatternWord(word)) { const p = songAt(word); patternWords.push(at - 2); addBlock(p, patternEnd(buf, version, p)); continue; }
      const c = seqCommandOf(word);
      if (c === 'Stop' || c === 'Jump' || c === 'Unknown') break;
    }
    addBlock(track, at);
  }

  const voices: Voice[] = tracks.map(t => ({
    running: t !== 0, track: t !== 0 ? songAt(t) : 0, sequence: t !== 0 ? songAt(t) : 0, pattern: 0, patternStart: 0,
    repeat: 1, transpose: 0, ticksLeft: 0, restart: true, instrument: -1, instrumentNumber: 0, swing: 0,
    instrumentAt: -1, volumeAt: -1, volume: 0, slideAt: -1,
  }));
  let instrumentRegister = -1;
  let playing = true;
  let master = MASTER_VOLUME;
  let fade = { direction: 0, reload: 0, counter: 0, target: 0 };
  let maxInstrument = 0;
  const timelines: TrackerCell[][] = [[], [], [], []];
  const placements: ManiacsOfNoisePlacement[] = [];
  const holds: ManiacsOfNoiseHold[] = [];
  const shifts = new Map<number, number>();
  const shiftOf = (v: Voice): number => {
    if (!waveNames || v.instrumentAt < 0) return 0;
    let shift = shifts.get(v.instrumentNumber);
    if (shift === undefined) shifts.set(v.instrumentNumber, (shift = maniacsOfNoiseWaveShift(buf, m, v.instrumentNumber)));
    return shift;
  };
  // A hold is recorded only when its ticks are exactly length * tempo (no swing), so a split keeps the total.
  const hold = (vi: number, v: Voice, tick: number, offset: number, rest: boolean, ins: number): void => {
    if (v.ticksLeft > 0 && v.ticksLeft === u8(offset + 1) * tempo) holds.push({
      voice: vi, tick, dur: v.ticksLeft, offset, rest, unit: tempo, pattern: v.patternStart, transpose: v.transpose, tuning: ins, waveShift: shiftOf(v),
      instrument: v.instrumentAt >= 0 ? v.instrumentNumber + 1 : 0, instrumentSet: v.instrumentAt >= 0,
    });
  };
  const tuningOf = (addr: number): number => (addr < 0 ? 0 : be16(buf, addr + 2));
  const lengthTicks = (v: Voice, length: number): number => {
    const t = (length * tempo - (old ? 0 : v.swing)) & 0xffff;
    if (!old) v.swing = 0;
    return t;
  };

  // mon_sequence_next: false when a Stop ends the song.
  const sequenceNext = (v: Voice, repeating: boolean): boolean => {
    if (repeating) {
      v.repeat = (v.repeat - 1) & 0xff;
      if (v.repeat !== 0) { v.pattern = v.patternStart; return true; }
      v.repeat = 1;
    }
    let at = v.sequence;
    for (let g = 0; g < COMMAND_GUARD; g++) {
      const word = be16(buf, at);
      at += 2;
      if (isPatternWord(word)) {
        v.patternStart = songAt(word); v.pattern = v.patternStart; v.sequence = at;
        return true;
      }
      const param = word & 0xff;
      switch (seqCommandOf(word)) {
        case 'Transpose': v.transpose = param; break;
        case 'Repeat': v.repeat = param; break;
        case 'Tempo': tempo = param; break;
        case 'Jump': at = v.track + param * 2; break;
        case 'FadeIn': fade = { direction: 1, reload: param, counter: param, target: u8(record + 8) }; master = 0; break;
        case 'FadeOut': fade = { direction: -1, reload: param, counter: param, target: 0 }; break;
        default: playing = false; return false;
      }
    }
    playing = false;
    return false;
  };

  // What each tick read, to compare the ticks before a loop with those at its end.
  const events: string[] = [];
  const logEvent = (vi: number, v: Voice, tick: number, offset: number): void => {
    events[tick] = `${events[tick] ?? ''}${vi}@${offset},${v.transpose},${v.instrumentAt},${v.volumeAt};`;
  };
  const instrumentOf = (v: Voice): number => (v.instrumentAt >= 0 ? v.instrumentNumber + 1 : 0);
  const silence = (vi: number, v: Voice, tick: number, offset: number): void => {
    logEvent(vi, v, tick, offset);
    timelines[vi][tick] = { ...emptyCell(), note: NOTE_OFF_VALUE };
  };
  // `glideAt`: the length byte of a SlideNote (it replaces a Slide still waiting), else -1.
  const place = (vi: number, v: Voice, tick: number, offset: number, ins: number, glideAt = -1): void => {
    logEvent(vi, v, tick, offset);
    const slide = glideAt >= 0 ? -1 : v.slideAt;
    const lengthAt = glideAt >= 0 ? glideAt : slide >= 0 ? slide + 1 : -1;
    v.slideAt = -1;
    const waveShift = shiftOf(v);
    const typed = typedNote(buf, m, u8(offset), v.transpose, ins, waveShift);
    if (!typed) return;
    const { note, playTranspose } = typed;
    const cell: TrackerCell = { ...emptyCell(), note, instrument: instrumentOf(v) };
    if (v.volumeAt >= 0 && v.volume <= 0x40) cell.volume = MON_VOLUME_BASE + v.volume;
    if (slide >= 0) { cell.effTyp = MON_SLIDE_NOTE_EFFECT; cell.eff = u8(slide); }
    if (lengthAt >= 0) { cell.effTyp2 = MON_SLIDE_LENGTH_EFFECT; cell.eff2 = u8(lengthAt); }
    timelines[vi][tick] = cell;
    placements.push({
      voice: vi, tick, offset, note, playTranspose, delta: note - u8(offset), instrument: instrumentOf(v), transpose: v.transpose, tuning: ins, waveShift,
      instrumentAt: v.instrumentAt, volumeAt: v.volumeAt, volume: v.volume,
      slideNoteAt: slide, slideNote: slide >= 0 ? u8(slide) : 0, slideLengthAt: lengthAt, slideLength: lengthAt >= 0 ? u8(lengthAt) : 0,
    });
  };

  const readPattern = (vi: number, v: Voice, tick: number): boolean => {
    let ins = tuningOf(instrumentRegister);
    let at = v.pattern;
    for (let g = 0; g < COMMAND_GUARD; g++) {
      const at0 = at;
      const byte = u8(at++);
      const cmd = monCommandOf(version, byte);
      switch (cmd) {
        case 'Note': {
          const length = u8(at++);
          place(vi, v, tick, at0, ins);
          v.ticksLeft = lengthTicks(v, length);
          hold(vi, v, tick, at0, false, ins);
          v.pattern = at;
          return true;
        }
        case 'End':
          if (!sequenceNext(v, true)) return false;
          at = v.pattern;
          break;
        case 'Instrument': {
          v.instrumentAt = at;
          v.volumeAt = -1; // mon_select_instrument: the voice takes the instrument's own volume
          const n = u8(at++);
          v.instrumentNumber = n; maxInstrument = Math.max(maxInstrument, n + 1);
          v.instrument = m.instruments + n * INSTRUMENT_BYTES;
          instrumentRegister = v.instrument;
          ins = tuningOf(instrumentRegister);
          break;
        }
        case 'Volume': v.volumeAt = at; v.volume = u8(at); at += 1; break;
        case 'Slide': v.slideAt = at; at += 2; break;
        case 'SlideNote': {
          place(vi, v, tick, at, ins, at + 1);
          v.ticksLeft = lengthTicks(v, u8(at + 2));
          at += 3;
          v.pattern = at;
          return true;
        }
        case 'Release': case 'Rest':
          silence(vi, v, tick, at0);
          v.ticksLeft = lengthTicks(v, u8(at++));
          hold(vi, v, tick, at0, true, ins);
          v.pattern = at;
          return true;
        case 'Wait':
          silence(vi, v, tick, at0);
          v.ticksLeft = u8(at++);
          v.pattern = at;
          return true;
        case 'Swing': v.swing = u8(at++); break;
        case 'Arpeggio': at += 2; break;
        default: playing = false; return false;
      }
    }
    playing = false;
    return false;
  };

  // maniacsofnoise.c run_fade: one step every `reload` ticks; a fade-out that reaches 0 ends the song.
  const runFade = (): void => {
    if (fade.direction === 0) return;
    fade.counter = (fade.counter - 1) & 0xff;
    if (fade.counter !== 0) return;
    fade.counter = fade.reload;
    master = (master + fade.direction) & 0xff;
    if (master !== fade.target) return;
    fade.direction = 0;
    if (master === 0) playing = false;
  };
  const R = MANIACS_OF_NOISE_ROWS_PER_PATTERN;
  /** The player's state after a tick, and that tick: the same state again is the loop. */
  const seen = new Map<string, number>();
  let tick = 0;
  let ticks = MAX_TICKS;
  let loopTick = -1;
  for (; tick < ticks && playing; tick++) {
    for (let vi = VOICES - 1; vi >= 0 && playing; vi--) {
      const v = voices[vi];
      if (!v.running) continue;
      if (v.restart) {
        v.restart = false;
        if (!sequenceNext(v, false)) break;
      } else {
        instrumentRegister = v.instrument;
        v.ticksLeft = (v.ticksLeft - 1) & 0xffff;
        if (v.ticksLeft !== 0) continue;
      }
      if (!readPattern(vi, v, tick)) break;
    }
    if (playing) runFade();
    if (!playing || loopTick >= 0) continue;
    const key = `${tempo}|${instrumentRegister}|${master},${fade.direction},${fade.counter},${fade.reload},${fade.target}|${voices.map(v => [v.sequence, v.pattern, v.patternStart, v.repeat, v.transpose, v.ticksLeft, v.instrument, v.swing, v.slideAt, v.volumeAt >= 0 ? v.volume : -1].join(',')).join('|')}`;
    const first = seen.get(key);
    if (first === undefined) { seen.set(key, tick); continue; }
    loopTick = first + 1;
    ticks = tick + 1;
    // The loop starts as early as the ticks before it read the same as the ticks at its end.
    while (loopTick > 0 && events[loopTick - 1] === events[ticks - 1]) { loopTick--; ticks--; }
    // It goes round to a pattern's first row: rows of the next pass fill the pattern the loop starts in.
    const whole = Math.ceil(loopTick / R) * R;
    ticks += whole - loopTick;
    loopTick = whole;
  }
  if (loopTick < 0 || !playing) { ticks = Math.max(1, tick); loopTick = -1; }
  const inGrid = placements.filter(pl => pl.tick < ticks);
  // An item that runs past the grid's end goes on in the loop, so it is not a hold to type in.
  const held = holds.filter(h => h.tick + h.dur <= ticks);

  const numPatterns = Math.ceil(ticks / R);
  const rowsOf = (p: number): number => Math.min(R, ticks - p * R);
  const patterns: Pattern[] = Array.from({ length: numPatterns }, (_, p) => ({
    id: `pattern-${p}`, name: `Pattern ${p}`, length: rowsOf(p),
    channels: timelines.map((line, ch) => ({
      id: `channel-${ch}`, name: `Voice ${ch + 1}`, muted: false, solo: false, collapsed: false,
      volume: 100, pan: 0, instrumentId: null, color: null,
      rows: Array.from({ length: rowsOf(p) }, (_, r) => ({ ...(line[p * R + r] ?? emptyCell()) })),
    })),
    importMetadata: {
      sourceFormat: 'MOD' as const, sourceFile, importedAt: new Date().toISOString(),
      originalChannelCount: 4, originalPatternCount: blockRows.length, originalInstrumentCount: maxInstrument,
    },
  }));
  const blockAt: number[][] = [[], [], [], []];
  for (const pl of inGrid) {
    const block = addrs.findIndex((a, i) => pl.offset >= a && pl.offset < a + sizes[i]);
    const p = Math.floor(pl.tick / R);
    if (blockAt[pl.voice][p] === undefined && block >= 0) blockAt[pl.voice][p] = block;
  }
  const trackMap = patterns.map((_, p) => [0, 1, 2, 3].map(v => blockAt[v][p] ?? -1));
  return { patterns, voices: VOICES, filePatternAddrs: addrs, filePatternSizes: sizes, trackMap, blockRows, placements: inGrid, holds: held, patternWords, ticks, loopTick, module: m, instrumentCount: maxInstrument };
}

/** Subsongs the module holds (its subsongCount byte); 0 when it is not a Maniacs of Noise module. */
export const maniacsOfNoiseSubsongCount = (b: Uint8Array): number => detectManiacsOfNoise(b)?.subsongCount ?? 0;

/** A subsong sounds when its walked grid has a note. */
export const maniacsOfNoiseSubsongAudible = (b: Uint8Array, subsong: number): boolean =>
  (buildManiacsOfNoiseGrid(b, '', subsong)?.placements.length ?? 0) > 0;

export interface ManiacsOfNoiseEditResult { data: Uint8Array; patched: number; warnings: string[] }

/**
 * Write the grid's note edits into the module. A changed note cell becomes the stored note byte whose period (with the
 * placement's instrument tuning) reads as that typed note, nearest to the current byte; a note whose instrument alone
 * changed gets the byte that keeps its name with the new instrument's tuning and wave length. The edit is made in place,
 * so an unedited export is byte-identical. A note typed inside a Note, Release or Rest item's ticks splits
 * the item: the pattern is rewritten with the split (appended to the module when it grows, and the sequence words of this
 * subsong repointed; the old pattern stays for other subsongs). Placements that play one byte must agree, else the byte is left
 * and a warning returned. Instrument, volume and slide columns are written to their command argument bytes; lengths are not.
 */
export function applyManiacsOfNoiseGridEdits(source: Uint8Array, edited: Pattern[], subsong = 0): ManiacsOfNoiseEditResult {
  const base = buildManiacsOfNoiseGrid(source, '', subsong);
  const out = new Uint8Array(source);
  const warnings: string[] = [];
  if (!base) return { data: out, patched: 0, warnings: ['the module is not a Maniacs of Noise module'] };
  const m = base.module;
  const R = MANIACS_OF_NOISE_ROWS_PER_PATTERN;
  const cellAt = (voice: number, tick: number): TrackerCell | undefined => edited[Math.floor(tick / R)]?.channels[voice]?.rows[tick % R];
  const placed = new Set<string>();
  const wanted = new Map<number, { bytes: Set<number>; edited: boolean }>();
  const slot = (offset: number) => {
    let w = wanted.get(offset);
    if (!w) { w = { bytes: new Set(), edited: false }; wanted.set(offset, w); }
    return w;
  };
  // The instrument names the note (tuning, wave length), so notes are matched in the module that holds the instrument edits.
  const instrumentWants = new Map<number, Set<number>>();
  for (const pl of base.placements) {
    if (pl.instrumentAt < 0) continue;
    const ins = cellAt(pl.voice, pl.tick)?.instrument ?? pl.instrument;
    instrumentWants.set(pl.instrumentAt, (instrumentWants.get(pl.instrumentAt) ?? new Set<number>()).add(ins));
  }
  const reinstrumented = new Uint8Array(source);
  for (const [offset, wants] of instrumentWants) {
    const [ins] = wants;
    if (wants.size === 1 && ins >= 1 && ins <= base.instrumentCount) reinstrumented[offset] = ins - 1;
  }
  const named = new Map(buildManiacsOfNoiseGrid(reinstrumented, '', subsong)?.placements.map(p => [`${p.voice}:${p.tick}`, p]));
  for (const pl of base.placements) {
    placed.add(`${pl.voice}:${pl.tick}`);
    const plays = named.get(`${pl.voice}:${pl.tick}`) ?? pl;
    const cell = cellAt(pl.voice, pl.tick);
    const w = slot(pl.offset);
    const current = source[pl.offset];
    if (!cell) { w.bytes.add(current); continue; }
    const want = cell.note ?? 0;
    if (want === plays.note) w.bytes.add(current);
    else {
      let byte = -1;
      if (isPitchedNote(want)) {
        for (let d = 0; d < 256 && byte < 0; d++) {
          for (const b of [current - d, current + d]) {
            if (b >= 0 && b < 256 && isNoteByte(m.layout.version, b) && typedNote(source, m, b, pl.transpose, plays.tuning, plays.waveShift)?.note === want) { byte = b; break; }
          }
        }
      }
      if (byte >= 0) { w.bytes.add(byte); w.edited = true; }
      else { warnings.push(`voice ${pl.voice + 1} tick ${pl.tick}: note ${want} has no stored byte for this instrument or removes the note; not written`); w.bytes.add(current); }
    }
    const where = `voice ${pl.voice + 1} tick ${pl.tick}`;
    // A column is the argument byte of the command in force; cells sharing the byte must agree (the editor moves them together).
    const column = (offset: number, shown: number, want: number, byte: number | null, what: string): void => {
      if (offset < 0 || want === shown) { if (offset >= 0) slot(offset).bytes.add(source[offset]); return; }
      if (byte === null) { warnings.push(`${where}: ${what} cannot be stored in this command; not written`); if (offset >= 0) slot(offset).bytes.add(source[offset]); return; }
      const t = slot(offset); t.bytes.add(byte); t.edited = true;
    };
    const ins = cell.instrument ?? 0;
    // Past the last instrument the song selects the replayer reads other data as an instrument: its tuning can take the note out of the period table.
    column(pl.instrumentAt, pl.instrument, ins, ins >= 1 && ins <= base.instrumentCount ? ins - 1 : null, `instrument ${ins}`);
    const vol = cell.volume ?? 0;
    const shownVol = pl.volumeAt >= 0 && pl.volume <= 0x40 ? MON_VOLUME_BASE + pl.volume : 0;
    column(pl.volumeAt, shownVol, vol, vol >= MON_VOLUME_BASE && vol <= MON_VOLUME_BASE + 0xff ? vol - MON_VOLUME_BASE : null, 'the volume');
    // A changed effect letter reads as another value than the shown one, so it is refused like an unstorable byte.
    const effect = (offset: number, shown: number, type: number, typ: number | undefined, eff: number | undefined, what: string): void => {
      if (offset >= 0) column(offset, shown, typ === type ? eff ?? 0 : -1, typ === type ? eff ?? 0 : null, what);
      else if (typ) warnings.push(`${where}: this note has no command for ${what}; the effect is not written`);
    };
    effect(pl.slideNoteAt, pl.slideNote, MON_SLIDE_NOTE_EFFECT, cell.effTyp, cell.eff, 'the slide note');
    effect(pl.slideLengthAt, pl.slideLength, MON_SLIDE_LENGTH_EFFECT, cell.effTyp2, cell.eff2, 'the slide length');
  }
  let patched = 0;
  for (const [offset, w] of wanted) {
    if (!w.edited) continue;
    if (w.bytes.size === 1) { out[offset] = [...w.bytes][0]; patched++; }
    else warnings.push(`stream byte ${offset}: cells that play it were edited to different notes; not written`);
  }
  // A note typed inside an item's ticks: the item ends at the typed tick and the new note takes the rest.
  const version = m.layout.version;
  const withInstrument = base.placements.find(pl => pl.instrumentAt >= 0);
  const instrumentCommand = withInstrument ? source[withInstrument.instrumentAt - 1] : -1;
  const splits = new Map<number, { hold: ManiacsOfNoiseHold; adds: Map<number, { byte: number; instrument: number }> }>();
  const refused = new Set<string>();
  const split = (v: number, tick: number, cell: TrackerCell): boolean => {
    const no = (why: string): boolean => { refused.add(why); return false; };
    const h = base.holds.find(x => x.voice === v && tick >= x.tick && tick < x.tick + x.dur && (x.rest || tick > x.tick));
    // shortcut: a tempo change inside the item's ticks is not seen (the new note would get the new tempo), upgrade when a song needs it.
    const k = h ? (tick - h.tick) / h.unit : 0;
    if (!h) return no('no note or rest holds the tick');
    if (!Number.isInteger(k)) return no('the tick is between two length steps');
    const ins = cell.instrument || h.instrument;
    const other = ins !== h.instrument;
    if (other && (instrumentCommand < 0 || !h.instrumentSet || ins > 256)) return no('the voice has no instrument command to switch back to');
    if (other && ins > base.instrumentCount) return no(`the song has no instrument ${ins}`);
    const tuning = other ? be16(source, m.instruments + (ins - 1) * INSTRUMENT_BYTES + 2) : h.tuning;
    const waveShift = other ? maniacsOfNoiseWaveShift(source, m, ins - 1) : h.waveShift;
    let byte = -1;
    for (let b = 0; b < 256 && byte < 0; b++) if (isNoteByte(version, b) && typedNote(source, m, b, h.transpose, tuning, waveShift)?.note === cell.note) byte = b;
    if (byte < 0) return no('the note has no stored byte for this instrument');
    const s = splits.get(h.offset) ?? { hold: h, adds: new Map() };
    const add = { byte, instrument: other ? ins : 0 };
    const prev = s.adds.get(k);
    if (prev && (prev.byte !== add.byte || prev.instrument !== add.instrument)) return no('two plays of the item were typed differently');
    s.adds.set(k, add);
    splits.set(h.offset, s);
    return true;
  };
  let stray = 0;
  edited.forEach((pat, p) => pat.channels.forEach((chn, v) => chn.rows.forEach((cell, r) => {
    if (placed.has(`${v}:${p * R + r}`)) return;
    if (cellFieldsEqual(cell, base.patterns[p]?.channels[v]?.rows[r] ?? emptyCell())) return;
    if (isPitchedNote(cell.note) && cellFieldsEqual({ ...cell, note: 0, instrument: 0 }, emptyCell()) && split(v, p * R + r, cell)) return;
    stray++;
  })));
  if (stray > 0) warnings.push(`${stray} edited cell(s) are not on a note; not written${refused.size ? ` (${[...refused].join('; ')})` : ' (the stream would change length)'}`);
  if (splits.size === 0) return { data: out, patched, warnings };
  const tail: number[] = [];
  for (const start of new Set([...splits.values()].map(s => s.hold.pattern))) {
    const end = patternEnd(out, version, start);
    const bytes: number[] = [];
    let count = 0;
    for (let i = start; i < end; i++) {
      const s = splits.get(i);
      if (!s) { bytes.push(out[i]); continue; }
      const adds = [...s.adds].sort((a, b) => a[0] - b[0]);
      if (adds[0][0] > 0) bytes.push(out[i], adds[0][0]);
      adds.forEach(([k, add], j) => {
        if (add.instrument) bytes.push(instrumentCommand, add.instrument - 1);
        bytes.push(add.byte, (adds[j + 1]?.[0] ?? out[i + 1]) - k);
        if (add.instrument) bytes.push(instrumentCommand, s.hold.instrument - 1);
      });
      count += adds.length;
      i++;
    }
    if (bytes.length === end - start) { out.set(bytes, start); patched += count; continue; }
    if ((out.length + tail.length) & 1) tail.push(0);
    const word = out.length + tail.length - m.songs;
    const words = base.patternWords.filter(at => m.songs + s16(be16(out, at)) === start);
    if (word > 0x7fff || words.length === 0) { warnings.push(`pattern at ${start}: the split pattern cannot be reached by a sequence word; not written`); continue; }
    for (const at of words) { out[at] = word >> 8; out[at + 1] = word & 0xff; }
    tail.push(...bytes);
    patched += count;
  }
  const data = new Uint8Array(out.length + tail.length);
  data.set(out);
  data.set(tail, out.length);
  return { data, patched, warnings };
}

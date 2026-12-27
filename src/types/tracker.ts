/**
 * Tracker Types - Pattern Editor Data Structures
 * Aligned with FastTracker II / XM format with DEViLBOX extensions
 */

import type { DubLane } from './dub';
import type { ChopEvent, ChopOptions } from '@/lib/audio/BreakPatternGenerator';
import type { SampleSlicing, SliceHitClass } from './beatSlicer';
import type { EffectNotation } from '@/lib/tracker/effectNotation';
import type { NoteColumnCell } from '@/lib/tracker/noteColumns';
import type { SunVoxSource } from '@/lib/song/sunvoxTimeline';

/**
 * XM-Compatible Note Value
 * 0 = no note (empty)
 * 1-96 = notes (1 = C-0, 13 = C-1, 25 = C-2, ..., 97 = C-8)
 * 97 = note off (key release)
 *
 * Note encoding: (octave * 12) + semitone + 1
 * Example: C-4 = (4 * 12) + 0 + 1 = 49
 */
export type NoteValue = number; // 0-97 (XM format)

/**
 * XM-Compatible Instrument Value
 * 0 = no instrument
 * 1-128 = instrument number (XM range)
 */
export type InstrumentValue = number; // 0-128 (XM format)

/**
 * XM-Compatible Volume Column Value
 * 0x00-0x0F = nothing
 * 0x10-0x50 = set volume 0-64
 * 0x60-0x6F = volume slide down
 * 0x70-0x7F = volume slide up
 * 0x80-0x8F = fine volume down
 * 0x90-0x9F = fine volume up
 * 0xA0-0xAF = set vibrato speed
 * 0xB0-0xBF = vibrato
 * 0xC0-0xCF = set panning
 * 0xD0-0xDF = pan slide left
 * 0xE0-0xEF = pan slide right
 * 0xF0-0xFF = tone portamento
 */
export type VolumeValue = number; // 0x00-0xFF (XM volume column)

/**
 * XM-Compatible Effect Type
 * 0-35 = FastTracker II effect types
 */
export type EffectType = number; // 0-35 (XM effect type) + 36-38 (DEViLBOX dub extension: 36=global move, 37=per-channel move, 38=param step)

/**
 * XM-Compatible Effect Parameter
 * 0x00-0xFF = effect parameter value
 */
export type EffectParam = number; // 0x00-0xFF

/**
 * TrackerCell - Core pattern data cell
 *
 * XM-Compatible Core (5 bytes):
 * - note: Note value (0-97)
 * - instrument: Instrument number (0-128)
 * - volume: Volume column (0x00-0xFF)
 * - effTyp: Effect type (0-35)
 * - eff: Effect parameter (0x00-0xFF)
 *
 * DEViLBOX Extensions:
 * - effect2: Second effect (string format for now)
 * - accent/slide: TB-303 controls
 * - cutoff/resonance/envMod/pan: Automation lanes
 * - period: Amiga period for accurate MOD playback
 */
export interface TrackerCell {
  // XM-compatible core (5 bytes)
  note: NoteValue;              // 0 = empty, 1-96 = notes, 97 = note off
  instrument: InstrumentValue;  // 0 = no instrument, 1-128 = instrument
  volume: VolumeValue;          // 0x00-0xFF (volume column effects)
  effTyp: EffectType;           // 0-35 (effect type)
  eff: EffectParam;             // 0x00-0xFF (effect parameter)

  // DEViLBOX extensions (stored in extended format)
  effect?: string;              // Legacy string format (e.g., "E01", "300") - combines effTyp+eff
  effTyp2: EffectType;          // Second effect type (0-35)
  eff2: EffectParam;            // Second effect parameter (0x00-0xFF)
  effect2?: string;             // Legacy string format (migration only)
  // Extra effect slots 3-8 (optional; populated from Furnace imports)
  effTyp3?: EffectType;  eff3?: EffectParam;
  effTyp4?: EffectType;  eff4?: EffectParam;
  effTyp5?: EffectType;  eff5?: EffectParam;
  effTyp6?: EffectType;  eff6?: EffectParam;
  effTyp7?: EffectType;  eff7?: EffectParam;
  effTyp8?: EffectType;  eff8?: EffectParam;

  // TB-303 specific columns (flexible like effect columns)
  // 0 = empty, 1 = accent, 2 = slide, 3 = mute, 4 = hammer, 5 = tie (src/engine/td3Step.ts)
  flag1?: number;
  flag2?: number;
  flag3?: number;
  flag4?: number;

  // Automation columns (optional)
  cutoff?: number;              // 0x00-0xFF
  resonance?: number;           // 0x00-0xFF
  envMod?: number;              // 0x00-0xFF
  pan?: number;                 // 0x00-0xFF

  // MOD/XM period (for accurate Amiga playback)
  period?: number;              // Amiga period (113-856 for MOD)

  // DEViLBOX: Probability/maybe (0-100, percentage chance note plays)
  probability?: number;         // undefined/0 = always play, 1-99 = percentage

  /** Format ornament sub-column (PT3 ornament 0..15), one hex digit after probability. Absent = the format has no
   *  ornament column; -1 = this line sets none. Shown when the channel's first row carries it. */
  ornament?: number;

  /** Mix columns (lib/tracker/mixColumns.ts), 0..255; absent = no change, the last value above holds.
   *  Mixer pan (0x80 = centre) and the channel's level into send bus 1 and 2. */
  mixPan?: number;
  sendA?: number;
  sendB?: number;

  // Sonic Arranger: per-row instrument arpeggio table selector
  // 0 = no instrument arp (use XM 0xy if present), 1-3 = SA arp table 0-2
  saArpTable?: number;
  /** The source pattern this grid cell shows a line of (Sonic Arranger, Fred Editor): the header names it under the cursor. */
  sourcePattern?: number;

  /** Jochen Hippel TFMX only: the sound-sequence transpose the decoder applied when this note started (negative = the sequence fixes the pitch). The shown note is the pitch played; this is what turns it back into the pattern note. Absent = 0. */
  hippelSeq?: number;

  // Sonic Arranger: raw SA effect/arg for WASM-direct routing
  // Effects 1,2,4,7,8,A are handled by WASM synth, not XM replayer
  saEffect?: number;
  saEffectArg?: number;

  /** SoundFX only: raw effect nibble (0-9) and param byte of the source cell. Carrier for
   *  byte-exact round-trip: encode writes them verbatim while the displayed effTyp/eff
   *  still equal their decode; once the user edits the effect, it is re-encoded from XM. */
  sfxEffect?: number;
  sfxEffectArg?: number;

  /** SunTronic V1.3 only: exact source bytes of this grammar group (opcode
   *  stream until 0x00 terminator). Carrier for byte-exact round-trip: when the
   *  cell's decoded note/instrument/effects still match this, export emits it
   *  verbatim; otherwise the group is re-encoded. Ignored by cellFieldsEqual. */
  sunRaw?: number[];

  /** SunTronic V1.3 only: pool block index this display cell derives from (-1 = none). */
  sunBlockIndex?: number;
  /** SunTronic V1.3 only: 0-based grammar-row index within that pool block. */
  sunRowInBlock?: number;
  /** SunTronic V1.3 only: order position (subsong-0 entry index) this display cell belongs to. */
  sunPosition?: number;

  /** Dave Lowe / Dave Lowe New only: the row lies past the end of its channel's command stream (the channel is shorter than the longest channel of the pattern). The re-encode does not turn it into duration. */
  dlPadding?: boolean;
  /** Dave Lowe / Dave Lowe New only: the stream sets the instrument the channel already runs (a repeated word 4); the re-encode writes it again. */
  dlInstrRepeat?: boolean;
  /** Dave Lowe only: the raw SET_INSTRUMENT pointer when it is not the canonical descriptor address of the instrument id (it points past the descriptor table); the re-encode writes it back while the instrument is unedited. */
  dlInstrPtr?: number;
  /** Dave Lowe / Dave Lowe New only: set on the last row of a section that ends on a terminator word other than SEQ_ADVANCE (0 stall, 36/40 stop channel, 56 jump; DL_END_WORDS); the re-encode writes that word back. */
  dlEnd?: number;
  /** Dave Lowe / Dave Lowe New only: the long target of a jump terminator (dlEnd 56). */
  dlEndArg?: number;
  /** Dave Lowe / Dave Lowe New only: raw bytes of the portamento, vibrato, filter and flag commands (words 16-28, 44-52; DL_RAW_COMMAND_ARGS) that precede this row's note or rest; the re-encode writes them back verbatim. */
  dlCmds?: number[];
  /** Dave Lowe: how many leading dlCmds bytes the song wrote before the instrument / envelope pointer commands. */
  dlCmdsLead?: number;
  /** Dave Lowe / Dave Lowe New only: the raw duration word (bit 15 set, the replayer's song-end marker) of the note or rest this row starts; the row is one grid row long and the re-encode writes the word back. */
  dlRawDuration?: number;

  // ── Renoise-style multi-note columns (any number per cell) ──
  // Column 1 uses the primary note/instrument/volume fields above. Every further column
  // is extraNotes[col - 2]; each has independent note-off, instrument, volume and sub-row
  // delay (0-255, for strum effects). Read and write through lib/tracker/noteColumns.ts.
  extraNotes?: NoteColumnCell[];
}

export interface TrackerRow {
  cells: TrackerCell[];
}

export interface ChannelData {
  id: string;
  name: string;
  shortName?: string;
  rows: TrackerCell[];
  /** Rows of this channel's own pattern, when the channels of one pattern differ in length (TFMX: every channel
   *  plays its own pattern at its own step). `rows` is padded with empty cells to the pattern's length; the pattern
   *  view draws only the own rows and scrolls each such channel through them on its own play row. */
  ownRows?: number;
  /** Rows of unequal height (src/lib/tracker/rowHeights.ts): where each own row starts and the last one ends, in row units. Absent when every row lasts one unit. */
  rowTops?: number[];
  /** Text column of each own row (src/lib/tracker/rowHeights.ts placeTextLanes); absent: every row in the first. */
  rowLanes?: number[]; // -1: an empty row without room, its dashes are not drawn (placeTextLanes)
  /** Text columns the channel is wide, the same in every pattern of the song; absent: one. */
  textLanes?: number;
  /** Effect columns each text column draws: the most any of its rows uses in the whole song. Absent: channelMeta.effectCols in each. */
  laneEffectCols?: number[];
  muted: boolean;
  solo: boolean;
  collapsed: boolean; // Collapse channel to narrow width
  volume: number; // 0-100
  pan: number; // -100 to 100
  instrumentId: number | null;
  color: string | null; // Channel background color (CSS color value)
  recordGroup?: 0 | 1 | 2; // OpenMPT-style record group (0 = none, 1 = group 1, 2 = group 2)
  channelMeta?: {
    importedFromMOD: boolean;
    originalIndex?: number; // Original position in MOD/XM
    addedAfterImport?: boolean;
    /** The importer defines this lane even when it holds no notes (Up Rough: all 11 lanes); never hidden as unused. */
    alwaysShow?: boolean;
    channelType?: 'sample' | 'synth' | 'hybrid' | 'sunvox';
    furnaceType?: number; // Furnace DivChanType for system presets
    hardwareName?: string; // Hardware-specific channel name
    shortName?: string; // Short display name for channel headers
    effectCols?: number; // Number of effect columns (default 2)
    /** How the effect columns are written: Furnace codes as 4 hex chars, or the tracker glyph form (default). See lib/tracker/effectNotation. */
    effectNotation?: EffectNotation;
    noteCols?: number;   // Number of note columns per track (default 1, limited only by the song) — Renoise-style chords
    /** Note columns 2 and up show and edit their sub-row delay (ticks) in the field the volume sits in. Set by formats whose notes start inside a row (Ben Daglish). */
    noteColDelay?: boolean;
    /** The volume field is a raw byte of two hex nibbles, drawn and typed as hex (Speedy A1 System: attack high, release low). */
    volumeHex?: boolean;
    /** Digits of the instrument column (default 2); SunVox's module column holds 16 bits. */
    instrumentDigits?: number;
    maxVoices?: number;  // Max simultaneous voices per channel (default unlimited; 1-16)
    systemId?: number | string; // System preset identifier (number for Furnace fileID)
    sunvoxModuleId?: number; // SunVox module ID for SunVox channels
    sunvoxSource?: SunVoxSource; // The SunVox pattern, track and line these rows were read from
  };
}

// Channel color palette - muted colors that work on dark backgrounds
export const CHANNEL_COLORS = [
  null, // No color (default)
  '#ef4444', // Red
  '#f97316', // Orange
  '#eab308', // Yellow
  '#22c55e', // Green
  '#14b8a6', // Teal
  '#06b6d4', // Cyan
  '#3b82f6', // Blue
  '#8b5cf6', // Purple
  '#ec4899', // Pink
  '#6b7280', // Gray
] as const;

export interface Pattern {
  id: string;
  name: string;
  length: number; // 16, 32, 64, 128
  channels: ChannelData[];
  bpm?: number; // Optional override
  importMetadata?: ImportMetadata; // MOD/XM import metadata
  /** TD-3 .seq: the record slot of the source file this pattern was read from (the import skips empty slots). */
  td3Slot?: number;
  /** SunVox: the song line of row 0. The playhead is read from the line the SunVox player reports. */
  sunvoxStartLine?: number;
  /**
   * Per-pattern dub automation lane. Phase 1 of the Tracker Dub Studio.
   * Undefined = pattern has never been dubbed — loads + plays identically to
   * pre-Phase-1 projects. Events are performed via DubRouter.fire during
   * playback (see DubLanePlayer).
   */
  dubLane?: DubLane;
  /**
   * Beat slicer generator memory (schema 28): written by Generate on each pattern it made.
   * Undefined = not generated; loads and plays exactly as before.
   */
  chopRegion?: ChopRegion;
}

/** What one Generate wrote into one pattern, so a later Generate or live-chop edit can rebuild it. */
export interface ChopRegion {
  /** Shared by every pattern of one Generate; Date.now() at generate time, so the highest is the last. */
  generation: number;
  /** Index of this pattern inside its generation; it holds bars from `index * 4`. */
  index: number;
  firstBar: number;
  /** Channel per lane: one lane, or kick / snare / hats with Split onto Channels. */
  channels: number[];
  options: ChopOptions;
  /**
   * Live-chop overrides of the options, keyed by beat (bar * 4 + beat of the bar; a beat is 4 rows).
   * A beat with an entry plays the whole generation under the merged options and keeps that beat's rows.
   */
  barOverrides?: Record<number, Partial<Pick<ChopOptions,
    'drift' | 'variation' | 'fillFrequency' | 'seed' | 'density' | 'rolls' | 'reverses' | 'stutter'
    | 'halfTimeSwitch' | 'pitchDown' | 'pitchDrop' | 'stretch' | 'gate' | 'fade' | 'sweep' | 'pan'>>>;
  sliceSnapshot: { sourceBars: number; slices: { bar: number; step: number; hitClass: SliceHitClass; amp: number }[] };
  sourceInstrumentId: number;
  instrumentIds: number[];
  /** [slice index, reversed instrument id] pairs. */
  reverseInstrumentIds: [number, number][];
  /** 9xx playback. offsets = [slice, xx] relative to the slice's segment instrument.
   *  segments = [first slice, instrument id] pairs, set only when the break is longer than
   *  one 9xx range (0xFF * 256 frames); absent means every slice plays from the source.
   *  effTyp = the effect code that carries xx when it is not tracker 09xx (Furnace 0x90 / 0x91). */
  sampleOffset?: { offsets: [number, number][]; sliceRows: number[]; segments?: [number, number][]; effTyp?: number };
  /** Each slice's start and length in source sample frames, for time-stretch hits (9xx on the source). */
  stretchSource?: { starts: number[]; lengths: number[] };
  baseNote: number;
  speed: number;
  /** Written into a Furnace song: retrigger and delay are Furnace 0Cxx / EDxx, not E9x / EDx (chopEffects). */
  furnaceEffects?: true;
  /** Tracker format the gate, fade, sweep and pan codes are written for (chopEffectFormat); absent = 'xm'. */
  effectFormat?: 'mod' | 'xm' | 'it';
  /**
   * Furnace song: chip scale of the fade and sweep amounts (FurnaceChopScale), volMax per lane
   * (channels[k]). Absent on regions written before it: those keep the tracker amounts.
   */
  furnaceScale?: { volMax: number[]; slidesOnFirstTick: boolean; pitchSlideSpeed: number; linearPitch: boolean };
  /** Locked events of the Generate lock grid. */
  lockedRows: ChopEvent[];
  /** Generation rows the owner locked in the slice lane: Reroll, knobs, Rotate and Shuffle keep them like hand edits. */
  lockedHits?: number[];
  /** Generation rows Rotate or Shuffle wrote: not hand edits, so the next Rotate, Shuffle or regenerate moves them again. */
  movedRows?: number[];
  /** Cell fingerprint of the whole pattern as Generate left it; a mismatch means it was edited by hand. */
  fingerprint: string;
  /**
   * Adopted from hand-typed cells (Adopt as Chop), not generated: beats without an override expect
   * empty lanes, so the typed hits read as kept rows, and a later Generate never replaces the pattern.
   */
  adopted?: true;
}

/**
 * Envelope point structure for XM/IT envelopes
 * Point-based envelope with sustain/loop support
 */
export interface EnvelopePoint {
  tick: number; // X position (tick count)
  value: number; // Y position (0-64 for volume, 0-64 for pan where 32=center)
}

export interface EnvelopePoints {
  enabled: boolean;
  points: EnvelopePoint[];
  sustainPoint: number | null; // Index of sustain point
  loopStartPoint: number | null; // Index of loop start
  loopEndPoint: number | null; // Index of loop end
}

export interface AutoVibrato {
  type: 'sine' | 'square' | 'rampDown' | 'rampUp';
  sweep: number; // 0-255 - Speed of vibrato ramp-up
  depth: number; // 0-15 - Vibrato depth
  rate: number; // 0-63 - Vibrato rate
}

export interface ParsedSample {
  id: number;
  name: string;
  pcmData: ArrayBuffer;
  loopStart: number; // Sample frame index
  loopLength: number; // Loop length in frames
  loopType: 'none' | 'forward' | 'pingpong';
  volume: number; // 0-64
  finetune: number; // -128 to +127
  relativeNote: number; // -48 to +48 semitones
  panning: number; // 0-255 (128=center)
  bitDepth: 8 | 16;
  sampleRate: number;
  length: number; // Total sample length in frames
}

/**
 * Furnace macro data for playback
 * Macros control instrument parameters per-tick (volume, arpeggio, duty, etc.)
 */
export interface FurnaceMacroData {
  type: number;      // Macro type code (0=vol, 1=arp, 2=duty, 3=wave, 4=pitch, etc.)
  data: number[];    // Macro values (up to 256 steps)
  loop: number;      // Loop point (-1 = no loop)
  release: number;   // Release point (-1 = none)
  speed: number;     // Macro speed (1 = every tick, 2 = every 2 ticks, etc.)
  mode?: number;     // DivInstrumentMacro::mode (1 = relative pitch macro)
  open?: number;     // DivInstrumentMacro::open bits: 2 = ADSR, 4 = LFO, 8 = active release
  delay?: number;    // Macro start delay in ticks
}

/**
 * Furnace wavetable data for wavetable chips (GB, N163, PCE, SCC, etc.)
 */
export interface FurnaceWavetableData {
  id: number;
  data: number[];    // Waveform samples (4-bit to 8-bit depending on chip)
  len?: number;      // Length (if different from data.length)
  max?: number;      // Max value (height)
}

/**
 * Furnace-specific instrument data
 * Preserves chip-specific parameters for authentic playback
 */
export interface FurnaceInstrumentData {
  chipType: number;              // DIV_INS_* type
  synthType: string;             // Mapped SynthType for DEViLBOX engine

  // FM parameters (for FM chips: OPN, OPM, OPL, OPLL, etc.)
  fm?: {
    algorithm: number;
    feedback: number;
    fms?: number;
    ams?: number;
    fms2?: number;
    ams2?: number;
    ops?: number;
    opllPreset?: number;
    block?: number;
    fixedDrums?: boolean;
    kickFreq?: number;
    snareHatFreq?: number;
    tomTopFreq?: number;
    x1BankSlot?: number;
    powerNoiseOctave?: number;
    ws?: unknown;
    sid3?: unknown;
    nes?: unknown;
    operators: Array<{
      enabled: boolean;
      mult: number;
      tl: number;
      ar: number;
      dr: number;
      d2r: number;
      sl: number;
      rr: number;
      dt: number;
      dt2?: number;
      rs?: number;
      am?: boolean;
      ksr?: boolean;
      ksl?: number;
      sus?: boolean;
      vib?: boolean;
      ws?: number;
      ssg?: number;
      egt?: boolean;
      kvs?: number;
      dvb?: number;
      dam?: number;
    }>;
  };

  // Macros for per-tick parameter changes
  macros: FurnaceMacroData[];

  // Wavetables for wavetable chips
  wavetables: FurnaceWavetableData[];

  // Amiga/sample config (initSample, noteMap, useSample, useWave)
  amiga?: {
    initSample: number;
    useNoteMap: boolean;
    useSample: boolean;
    useWave: boolean;
    waveLen?: number;
    noteMap?: Array<{ freq: number; map: number }>;
  };

  // Per-operator macros from Furnace O1-O4 feature blocks [4 operators][N macros each]
  opMacroArrays?: FurnaceMacroData[][];

  // Chip-specific config (optional)
  chipConfig?: Record<string, unknown>;
  /** SNES envelope/gain config; the editor and TAD export read this field. */
  snes?: import('./instrument/furnace').FurnaceSNESConfig;
}

export interface ParsedInstrument {
  id: number;
  name: string;
  samples: ParsedSample[];
  volumeEnvelope?: EnvelopePoints;
  panningEnvelope?: EnvelopePoints;
  autoVibrato?: AutoVibrato;
  fadeout: number; // Volume fadeout speed (0-4095)
  sampleMap?: number[]; // XM note-to-sample mapping (96 entries)
  volumeType: 'envelope' | 'none';
  panningType: 'envelope' | 'none';

  // Furnace-specific data (for .fur imports)
  furnace?: FurnaceInstrumentData;
  rawBinaryData?: Uint8Array;  // Raw binary instrument data for upload to WASM

  // XRNS/demoscene synth data (for .xrns imports)
  xrnsSynth?: {
    synthType: string;  // 'wavesabre-slaughter', 'wavesabre-falcon', 'oidos', 'tunefish'
    pluginIdentifier?: string;
    parameters: number[];
    parameterChunk?: string;
  };
}

/**
 * Import metadata for MOD/XM files
 * Preserves original module data for editing and re-export
 */
export interface ImportMetadata {
  sourceFormat:
    | 'MOD' | 'XM' | 'IT' | 'S3M' | 'FUR' | 'HVL' | 'AHX' | 'OKT' | 'MED' | 'DIGI' | 'DBM' | 'FC'
    | 'SFX' | 'SMON' | 'SIDMON2' | 'FRED' | 'DMUG' | 'UADE' | 'TFMX'
    // Chip-dump / CPU-code formats
    | 'SID' | 'VGM' | 'YM' | 'NSF' | 'SAP' | 'AY'
    // Amiga native formats (Phase 2+)
    | '667' | '669' | 'AMOSMusicBank' | 'AON' | 'AST' | 'AVP' | 'BD' | 'C67' | 'CBA'
    | 'DigitalSymphony' | 'DM1' | 'DM2' | 'DSM' | 'DSS' | 'DTM' | 'ETX'
    | 'FaceTheMusic' | 'FMT' | 'GameMusicCreator' | 'GDM' | 'GMC'
    | 'GraoumfTracker' | 'GraoumfTracker2' | 'ICE' | 'IMF' | 'IMS' | 'IS10' | 'IS20'
    | 'JamCracker' | 'KRIS' | 'MFP' | 'MON' | 'MTM' | 'MUS' | 'NRU' | 'PLM' | 'PSF' | 'PTM'
    | 'PumaTracker' | 'QuadraComposer' | 'RK' | 'RTM' | 'SAW' | 'SC'
    | 'SonicArranger' | 'STK' | 'STM' | 'STP' | 'Symphonie' | 'TCBTracker' | 'ULT' | 'UNIC'
    // PC tracker formats
    | 'AMS' | 'DMF' | 'MadTracker2' | 'fmt' | 'xmf' | 'uax' | 'NATIVE' | 'XRNS'
    // Generic fallback
    | string;
  sourceFile: string;
  importedAt: string;
  originalChannelCount: number;
  originalPatternCount: number;
  originalInstrumentCount: number;
  /** PreTracker: single-channel track number (1-based, 0 = empty) and order transpose per channel of this position. */
  prtTrackMap?: number[];
  prtTransposeMap?: number[];
  /** Psycle: the tempo the song starts at; the transport's speed and BPM do not tell its lines per beat (psycleWalk.ts). */
  psycleTempo?: { bpm: number; linesPerBeat: number; tickShare?: number };

  // MOD/XM specific metadata
  modData?: {
    moduleType: string; // 'M.K.', 'FLT4', '6CHN', '8CHN', etc.
    initialSpeed: number; // Ticks per row
    initialBPM: number; // Beats per minute
    amigaPeriods: boolean; // true=Amiga frequency table, false=Linear frequency
    channelNames: string[];
    songMessage?: string; // Module message/comment
    songLength: number; // Number of patterns in order list
    restartPosition: number; // Pattern to restart at on loop
    patternOrderTable: number[]; // Pattern playback order (0-255 entries)
    /** Header volume of slots with no sample data (slot id -> 0-64); the MOD exporter writes it back. */
    emptySlotVolumes?: Record<number, number>;
    /** The file's 20-byte title and 22-byte sample names, one char per byte (padding, control bytes kept); written back while the name is unchanged. */
    rawTitle?: string;
    rawSampleNames?: string[];
    /** Header bytes between the tag and the pattern data, as read (Digital Tracker FA0x: 4 bytes). */
    rawTagExtra?: string;
    /** ProTracker 2.3FC PSKc chunk words as read (entry 0 default, 1..31 samples, 0xFFFF = no colour); written back byte-exact. */
    pskcWords?: number[];
    /** Bytes the header promises past the end of a cut-off file; read as zeros, left out again on export while they still are. */
    missingBytes?: number;
  };

  // Preserve original samples
  originalSamples?: {
    [instrumentId: number]: ParsedSample;
  };

  // Preserve envelope data
  envelopes?: {
    [instrumentId: number]: {
      volumeEnvelope?: EnvelopePoints;
      panningEnvelope?: EnvelopePoints;
      autoVibrato?: AutoVibrato;
      fadeout: number;
    };
  };

  // XM-specific data
  xmData?: {
    frequencyType: 'amiga' | 'linear';
    defaultPanning: number[]; // Per-channel panning (0-255)
  };

  // Furnace-specific data
  furnaceData?: {
    speed2?: number;
    hz?: number;
    virtualTempoN?: number;
    virtualTempoD?: number;
    compatFlags?: Record<string, unknown>;
    grooves?: number[][];
    subsongCount?: number;
    currentSubsong?: number;
    subsongNames?: string[];
    allSubsongs?: Array<{
      subsongIndex: number;
      patterns: unknown[][][];
      patternOrderTable?: number[];
      ordersLen?: number;
      initialBPM?: number;
      initialSpeed?: number;
    }>;
    systems?: number[];
    systemChans?: number[];
    systemName?: string;
    channelShortNames?: string[];
    effectColumns?: number[];
    chipFlags?: string[];
    tuning?: number;
  };
}

export interface PatternSequence {
  patternId: string;
  repeat: number;
}

export interface CursorPosition {
  channelIndex: number;
  rowIndex: number;
  noteColumnIndex: number; // which note column the cursor is in (0 = primary)
  columnType: 'note' | 'instrument' | 'volume' | 'effTyp' | 'effParam' | 'effTyp2' | 'effParam2' | 'flag1' | 'flag2' | 'flag3' | 'flag4' | 'cutoff' | 'resonance' | 'envMod' | 'pan' | 'probability' | 'ornament' | 'automation' | 'mixPan' | 'sendA' | 'sendB';
  digitIndex: number; // For hex input (0-2 depending on column)
  /** Format editor modes: index into the format's column list (the one cursor, P14f). Classic modes leave it unset. */
  formatColumnIndex?: number;
}

export interface BlockSelection {
  startChannel: number;
  endChannel: number;
  startRow: number;
  endRow: number;
  startColumn: CursorPosition['columnType'];
  endColumn: CursorPosition['columnType'];
  columnTypes: CursorPosition['columnType'][];
  /** The command column of each end in a channel written by name (0 = the first); absent when that end is in no command column. */
  startEffectColumn?: number;
  endEffectColumn?: number;
}

export interface ClipboardData {
  channels: number;
  rows: number;
  data: TrackerCell[][];
  columnTypes?: CursorPosition['columnType'][];
  /** The command columns that were copied apart from a channel written by name; absent when all of them were. */
  effectColumns?: [first: number, last: number];
  /** The instruments the cells use, as they were at the copy (clipboardInstruments). Absent for text from another tracker. */
  instruments?: import('./instrument').InstrumentConfig[];
}

export type ColumnVisibility = {
  note: boolean;
  instrument: boolean;
  volume: boolean;
  effect: boolean;
  effect2: boolean;
  flag1: boolean;  // TD-3 command columns, each any command (accent/slide/mute/hammer/tie)
  flag2: boolean;
  flag3: boolean;
  flag4: boolean;
  cutoff: boolean;
  resonance: boolean;
  envMod: boolean;
  pan: boolean;
  probability: boolean;
  mixPan?: boolean;
  sendA?: boolean;
  sendB?: boolean;
};

export interface TrackerState {
  patterns: Pattern[];
  sequence: PatternSequence[];
  currentPatternId: string;
  currentSequenceIndex: number;
  cursor: CursorPosition;
  selection: BlockSelection | null;
  clipboard: ClipboardData | null;
  followPlayback: boolean;
  columnVisibility: ColumnVisibility;
}

export const DEFAULT_COLUMN_VISIBILITY: ColumnVisibility = {
  note: true,
  instrument: true,
  volume: true,
  effect: true,
  effect2: true,
  flag1: false,
  flag2: false,
  flag3: false,
  flag4: false,
  cutoff: false,
  resonance: false,
  envMod: false,
  pan: false,
  probability: false,
  mixPan: false,
  sendA: false,
  sendB: false,
};

export const EMPTY_CELL: TrackerCell = {
  note: 0,        // 0 = no note
  instrument: 0,  // 0 = no instrument
  volume: 0,      // 0x00 = nothing
  effTyp: 0,      // 0 = no effect (arpeggio with 00 param = no effect)
  eff: 0,         // 0x00 = no parameter
  effTyp2: 0,     // 0 = no second effect
  eff2: 0,        // 0x00 = no second parameter
};

export const NOTE_OFF: TrackerCell = {
  note: 97,       // 97 = note off (key release)
  instrument: 0,  // 0 = no instrument
  volume: 0,      // 0x00 = nothing
  effTyp: 0,      // 0 = no effect
  eff: 0,         // 0x00 = no parameter
  effTyp2: 0,     // 0 = no second effect
  eff2: 0,        // 0x00 = no second parameter
};

// ── Editor Mode ─────────────────────────────────
export type EditorMode = 'classic' | 'furnace' | 'hively' | 'musicline' | 'goattracker' | 'klystrack' | 'jamcracker' | 'sc68' | 'tfmx' | 'sidfactory2' | 'cheesecutter' | 'maxtrax' | 'suntronic';

// ── Furnace Native Data ─────────────────────────
export interface FurnaceNativeData {
  subsongs: FurnaceSubsong[];
  activeSubsong: number;
  chipIds: number[];  // Furnace system IDs (= FurnaceDispatchPlatform values) for each chip
  systemChans?: number[];  // Per-chip channel counts from parser (sysDef; may differ from dispatch runtime)
  compatFlags?: Record<string, unknown>;  // Furnace compat flags (passed to WASM sequencer)
  grooves?: Array<{ len: number; val: number[] }>;  // Groove patterns for 09xx effect
  chipFlags?: string[];  // Per-chip flag strings (key=value\n format) for clock/model selection
  tuning?: number;  // A-4 tuning in Hz (default 440.0)
  masterVol?: number;  // Song master volume (default 1.0; old format default 2.0)
  systemVol?: number[];  // Per-chip volume (0-1, default 1.0 each)
  systemPan?: number[];  // Per-chip L/R pan (-1..+1, default 0.0 center)
  systemPanFR?: number[];  // Per-chip front/rear pan (-1..+1, default 0.0)
}

/**
 * A Furnace module's sample (the song's, not an instrument's): a sample chip
 * (ES5506, SNES, QSound, Amiga...) plays its instruments out of these. Part of
 * the song - carried by the format store and every save - so a restored song
 * plays with the samples it was saved with.
 */
export interface FurnaceModuleSample extends SampleSlicing {
  data: Int16Array | Int8Array | Uint8Array;
  rate: number;
  depth: number;
  /** Frame count (compressed depths, uploadModuleSamplesToPlatform). */
  samples?: number;
  loopStart: number;
  loopEnd: number;
  loopMode: number;
  name: string;
}

/** A Furnace module's wavetable (the song's, uploaded to wavetable chips). */
export interface FurnaceModuleWavetable {
  data: number[];
  width: number;
  height: number;
}

export interface FurnaceSubsong {
  name: string;
  patLen: number;                    // Rows per pattern (default 64)
  ordersLen: number;                 // Number of positions
  orders: number[][];                // orders[channel][position] = pattern_index
  channels: FurnaceChannelData[];    // Per-channel pattern pools
  speed1: number;
  speed2: number;
  hz: number;
  virtualTempoN: number;
  virtualTempoD: number;
  arpLen?: number;                   // Per-channel arp speed at play start (Furnace engine.cpp: MAX(1, arpLen))
  speedPattern?: number[];           // Groove-style speed pattern (1-16 entries)
}

export interface FurnaceChannelData {
  name: string;
  effectCols: number;                // 1-8 effect columns
  patterns: Map<number, FurnacePatternData>;  // pattern_index → data
}

export interface FurnacePatternData {
  rows: FurnaceRow[];
}

export interface FurnaceRow {
  note: number;        // -1=empty, 0-179=notes, 252=null, 253=off, 254=release, 255=macro-rel
  ins: number;         // -1=empty, 0-based
  vol: number;         // -1=empty, 0-127
  effects: Array<{ cmd: number; val: number }>;  // Up to 8 effect pairs
}

// ── Furnace subsong playback data (pre-converted for in-editor switching) ──
export interface FurnaceSubsongPlayback {
  name: string;
  patterns: Pattern[];
  songPositions: number[];
  initialSpeed: number;
  initialBPM: number;
  speed2?: number;
  hz?: number;
  virtualTempoN?: number;
  virtualTempoD?: number;
  grooves?: number[][];
}

// ── HivelyTracker Native Data ───────────────────
export interface HivelyNativeData {
  channels: number;              // 4 (AHX) or 4-16 (HVL)
  trackLength: number;           // Rows per track (typically 64)
  tracks: HivelyNativeTrack[];   // Pool of reusable tracks (up to 256)
  positions: HivelyNativePosition[];  // Song arrangement (up to 1000)
  tempo: number;
  speedMultiplier: number;
  /** Position the song loops back to; the live song does not carry it, so the native data does. */
  restartPosition?: number;
}

export interface HivelyNativeTrack {
  id: number;
  steps: HivelyNativeStep[];  // trackLength entries
}

export interface HivelyNativeStep {
  note: number;       // 0=empty, 1-60 (C-0 to B-4)
  instrument: number; // 0=empty, 1-63
  fx: number;         // Primary effect 0-15
  fxParam: number;    // Primary effect param 0-255
  fxb: number;        // Secondary effect 0-15
  fxbParam: number;   // Secondary effect param 0-255
}

export interface HivelyNativePosition {
  track: number[];      // track index per channel
  transpose: number[];  // signed transpose per channel (-128 to +127)
}

// ── Klystrack Native Data ──────────────────────────────────────────────────

export interface KlysNativeData {
  channels: number;
  songLength: number;
  loopPoint: number;
  songSpeed: number;
  songSpeed2: number;
  songRate: number;
  masterVolume: number;
  flags: number;
  patterns: KlysNativePattern[];
  sequences: KlysNativeSequence[];  // per-channel
  instruments: KlysNativeInstrument[];
  /**
   * Where `instruments` came from: the parser's placeholders ('stub'), the engine's songData ('engine'), or the
   * instrument editor ('edited'). A saved project with 'edited' instruments must not be overwritten by the engine's
   * copy of the original file when it is reopened; they are sent to the engine instead.
   */
  instrumentsFrom: 'stub' | 'engine' | 'edited';
  /**
   * The patterns, sequences or wavetables were edited after the engine read the file. A saved project keeps them and the
   * engine gets them when it reads the original file again (applyKlysSongData).
   */
  songEdited?: boolean;
  /** Song-level wavetable entries (the engine's copy; edited through klysWavetableEdit, which writes the engine). */
  wavetables?: KlysNativeWavetable[];
}

export interface KlysNativeWavetable {
  name: string;
  samples: number;
  loopBegin: number;
  loopEnd: number;
  baseNote: number;
  /** CYD_WAVE_* bits: 1 loop, 2 ping-pong, 4 no interpolation. */
  flags: number;
  /** Signed 16-bit sample data. */
  data: number[];
}

export interface KlysNativePattern {
  numSteps: number;
  steps: KlysNativeStep[];
}

export interface KlysNativeStep {
  note: number;        // 0=empty, 1-96 (C-0 to B-7), 97=note-off
  instrument: number;  // 0xFF=empty, 0-254
  ctrl: number;        // bitfield: legato, slide, vibrato
  volume: number;      // 0-128 or special values
  command: number;     // 16-bit effect command (type << 8 | param)
}

export interface KlysNativeSequence {
  entries: KlysNativeSeqEntry[];
}

export interface KlysNativeSeqEntry {
  position: number;    // tick position in the arrangement
  pattern: number;     // pattern index
  noteOffset: number;  // signed transpose
}

export interface KlysNativeInstrument {
  name: string;
  adsr: { a: number; d: number; s: number; r: number };
  flags: number;       // MUS_INST_* bitfield (32-bit)
  cydflags: number;    // CYD_CHN_* bitfield (32-bit)
  baseNote: number;
  finetune: number;    // signed
  slideSpeed: number;
  pw: number;
  volume: number;
  progPeriod: number;
  vibratoSpeed: number;
  vibratoDepth: number;
  pwmSpeed: number;
  pwmDepth: number;
  cutoff: number;
  resonance: number;
  flttype: number;
  ymEnvShape: number;
  buzzOffset: number;  // signed
  fxBus: number;
  vibShape: number;
  vibDelay: number;
  pwmShape: number;
  lfsrType: number;
  wavetableEntry: number;
  ringMod: number;
  syncSource: number;
  fm: {
    flags: number;     // CYD_FM_* bitfield (32-bit)
    modulation: number;
    feedback: number;
    wave: number;
    harmonic: number;
    adsr: { a: number; d: number; s: number; r: number };
    attackStart: number;
  };
  program: number[];  // 32 entries
}


/**
 * Per-voice position lists as the original editor draws them (Future Composer, Fred Editor, Music Assembler):
 * read-only, cell text ready to show. A parser fills it; SongPositionTable draws it.
 */
export interface PositionTable {
  /** The grid's song positions are this table's rows, so the table follows playback. */
  followsSongPosition?: boolean;
  /** Panel title in place of POSITIONS (Music Assembler: with its TOTAL LENGTH line). */
  title?: string;
  /** One list per voice: `rows[position][column]` is the text under `columns[column]`. */
  voices: Array<{ label: string; columns: string[]; rows: string[][] }>;
}

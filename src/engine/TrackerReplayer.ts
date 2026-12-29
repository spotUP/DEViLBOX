/**
 * TrackerReplayer - Real-time tick-based tracker playback
 *
 * This replaces PatternScheduler with a proper tick-based architecture
 * that works for ALL tracker formats (MOD, XM, IT, S3M).
 *
 * All trackers use the same fundamental architecture:
 * - CIA/timer fires every tick (2.5 / BPM seconds)
 * - Speed = ticks per row
 * - Tick 0: read row data, trigger notes
 * - Ticks 1+: process continuous effects
 *
 * Format-specific behavior is handled by effect handlers.
 */

import { patternMixFollower } from './patternMixFollower';
import { td3StepFlags } from './td3Step';
import { DavidWhittakerEngine } from './davidwhittaker/DavidWhittakerEngine';
import { breakRow, flowEffect, flowRules, type FlowRules } from '@/lib/tracker/flowRules';
import { songStateAtMs, songTimeAt, type SongPosition } from '@/lib/tracker/timeToPosition';
import { outputLatencySec, HYBRID_LOOKAHEAD_SEC, DJ_HYBRID_LOOKAHEAD_SEC } from './audioLatency';
import { composedNeoGeoSequencerRoute, externalClockChipRoute, deriveComposedNeoGeo, isReplacedForDerivedSong, sameDerivedSamples, chipPatterns, NEO_GEO_CHANNELS } from './replayer/composedNeoGeo';
import { derivedCellSyncInSong, derivedPlayState, neoGeoInstrumentIds, planStructuralEdit, isStructuralNoop, type DerivedPlayState } from './replayer/composedNeoGeoLiveSync';
import type { DerivedFurnaceNative } from '@/lib/export/deriveFurnaceNative';
import { composedFurnaceChip, chipVoices } from '@/lib/export/furnaceChipSpec';
import { notify } from '@stores/useNotificationStore';
import { isReplacedInstrument, ownModuleKeyVoices, noteVolumeIsVelocity, synthNoteVelocity } from './replayer/hybridInstruments';
import { isTonePortamentoEffect } from './replayer/SynthEffectProcessor';
import { isPerChannelNativeSynthType } from './perChannelNativeSynths';
import { isLowOctaveNote, isPitchedNote, noteValueToPitch } from '@/lib/tracker/noteValue';
import * as Tone from 'tone';
import { masterChainSettled } from './tone/masterChainBuilds';
import type { Pattern, TrackerCell, FurnaceNativeData, HivelyNativeData, KlysNativeData, FurnaceSubsongPlayback } from '@/types';
import type { TFMXNativeData } from '@/types/tfmxNative';
import { setFormatPlaybackPlaying } from './FormatPlaybackState';
import type { InstrumentConfig } from '@/types/instrument';
import { PatternAccessor } from './PatternAccessor';
import { getToneEngine } from './ToneEngine';
import { SynthRegistry } from './registry/SynthRegistry';
import { StereoSeparationNode } from './StereoSeparationNode';
import { resolveTrackerNodeSeparation } from './stereoSeparationPolicy';
// getNativeAudioNode used in audio-context utilities
import { getAutomationPlayer } from './AutomationPlayer';
import { playPadLanes, releasePadLanes } from './automation/padLanePlayback';
import { playingSongRow } from '@/lib/automation/songRows';
import { flushMasterFxLaneValues } from '@/midi/performance/parameterRouter';
import { syncCaptureToStore, resetCaptureSync } from './automation/AutomationCaptureSync';
import { useTransportStore, cancelPendingRowUpdate } from '@/stores/useTransportStore';
import { useTrackerStore } from '@/stores/useTrackerStore';
import { stepLauncherRow } from '@/lib/launcher/launcherClock';
import { setCellInPattern } from '@/stores/tracker/patternEditActions';
import { useAutomationStore } from '@/stores/useAutomationStore';
import { useCursorStore } from '@/stores/useCursorStore';
import { playheadOwnsCursor } from '@/stores/useSplitPatternStore';
import { useFormatStore } from '@/stores/useFormatStore';
import { orderSubsongLoopStart } from '@/lib/tracker/orderWalk';
import { decodeVolumeColumn, noteStartLevel } from '@/lib/tracker/volumeColumn';
import { furnaceCellChipEffects, cellSetVolumeLevel } from './replayer/furnaceCellEffects';
import { SnesFirBlender, isSnesInstrument, SNES_FIR_BLEND_EFFECT, SNES_FIR_TAP_EFFECT, SNES_FIR_TAP_COUNT } from '@/lib/furnace/snesFirBlend';
import { SNES_FIR_PRESETS } from '@/lib/furnace/snesDsp';
import { FurnaceTickEffects, TICK_STEPPED_EFFECTS } from './furnace-dispatch/FurnaceTickEffects';
import { dispatchNoteOfMidi, DivCmd } from './furnace-dispatch/FurnaceDispatchEngine';
import { noteToMidi } from '@/utils/audio-context';
import { useInstrumentStore } from '@/stores/useInstrumentStore';
import { useWasmPositionStore } from '@/stores/useWasmPositionStore';
import { useOscilloscopeStore } from '@/stores/useOscilloscopeStore';
import { unlockIOSAudio } from '@utils/ios-audio-unlock';
import { shouldSeekBackToLoop } from '@/lib/tracker/playbackOrder';
import { ft2NoteToPeriod, ft2Period2Hz, ft2GetSampleC4Rate } from './effects/FT2Tables';
// HivelyEngine used via dynamic import
// MusicLineEngine used via dynamic import

// Cached LibopenmptEngine reference for zero-latency forcePosition seeks.
// Populated on first dynamic import; thereafter synchronous access.
let _cachedLibopenmpt: typeof import('@engine/libopenmpt/LibopenmptEngine') | null = null;
function getLibopenmptSync() {
  if (_cachedLibopenmpt) return _cachedLibopenmpt.LibopenmptEngine;
  // Warm the cache (async, but only happens once)
  import('@engine/libopenmpt/LibopenmptEngine').then(m => { _cachedLibopenmpt = m; }).catch(() => {});
  return null;
}

// Extracted modules
import {
  AMIGA_PAL_FREQUENCY,
  OCTAVE_UP, PERIOD_TABLE,
  NOTE_STRING_MAP,
  GROOVE_MAP,
  NOTE_NAMES_CLEAN, xmNoteToNoteName, periodToNoteName,
  getGrooveOffset, getGrooveVelocity,
} from './replayer/PeriodTables';
import {
  C64SIDEngine,
  SF2Engine,
  startNativeEngines,
  stopNativeEngines,
  stopC64SidEngine,
  pauseNativeEngines,
  resumeNativeEngines,
  restoreNativeRouting,
  preInitMusicLine,
  rowPreviewRoute,
  previewNativeRow,
  registerLoadedSongEngine,
  releaseLoadedSongEngine,
  runningEngineStartSeams,
  setNativePatternLoop,
  setEngineRowListener,
  setEngineTempoListener,
  engineSubscriptionCount,
} from './replayer/NativeEngineRouting';
import { setRowsCarryNotes, ChannelMeterFeed } from './tone/channelMeterFeed';

/** AdPlug's worklet levels + key-on counts to the channel meters. */
const adplugMeterFeed = new ChannelMeterFeed();
// ============================================================================
// CONSTANTS (imported from replayer/PeriodTables.ts)
// ============================================================================

const PLAYERS_PER_CHANNEL = 2; // Double-buffered pool for overlap-free note transitions

// ============================================================================
// TYPES
// ============================================================================

export type TrackerFormat =
  | 'MOD' | 'XM' | 'IT' | 'S3M' | 'HVL' | 'AHX' | 'ML'
  | 'MON'   // MONOTONE (PC speaker tracker, own WASM player)
  | 'KDM'   // Ken Silverman KDM (own WASM player)
  | 'PIECE' // Aquaplus P/ECE music driver (own WASM player)
  | 'T0AST' // The 0ok Amazing Synth Tracker (own WASM player)
  | '8 Voices' // Shining 1989 Amiga 8-voice editor (own WASM player)
  | 'JXS'   // JayTrax (own WASM player)
  | 'BeRoTracker' // BeRoTracker .brt (own WASM player)
  | 'AXS' // AXS (AXSF) synth songs (own WASM player)
  | 'BUZ'   // Buzzic 1 / Buzzic 2 (own WASM player)
  // Exotic Amiga formats (Phase 2 full editing)
  | 'OKT'   // Oktalyzer
  | 'MED'   // OctaMED / MED
  | 'DIGI'  // DigiBooster
  | 'DSS'   // Digital Sound Studio (own WASM player)
  | 'DBM'   // DigiBooster Pro (.dbm)
  | 'FC'    // Future Composer 1.3/1.4
  // FlodJS-enhanced native parsers
  | 'SFX'   // Sound-FX
  | 'SMON'  // SoundMon (Brian Postma)
  | 'SIDMON2' // SidMon II
  | 'FRED'  // Fred Editor
  | 'DMUG'  // Digital Mugician
  // UADE catch-all (playback-only, 130+ formats)
  | 'UADE'
  // Chip-dump / CPU-code formats (metadata + stub patterns)
  | 'VGM'  // Video Game Music (OPN2/OPL/SN register dumps)
  | 'S98'  // S98 FM register dump (PC-88/PC-98/MSX)
  | 'YM'   // Atari ST AY/YM2149 register dumps
  | 'NSF'  // NES Sound Format (2A03 + expansion chips)
  | 'SID'  // Commodore 64 SID (PSID/RSID)
  | 'SAP'  // Atari 8-bit POKEY
  | 'GBS'  // Game Boy Sound System
  | 'AY'   // ZX Spectrum AY (ZXAYEMUL)
  | 'PiyoPiyo' // Studio Pixel PiyoPiyo (.pmd)
  | 'TFM'  // TFM Music Maker (.tfe, ZX Spectrum TurboFM, 2x YM2203)
  | 'StoneTracker' // StoneTracker (.spm song + .sps sample bank, Amiga, 8 tracks)
  | 'AmigaHybrid' // Amiga Hybrid (.hyb, samples and synth voices mixed on a 68020)
  | 'MusicMaker' // MusicMaker V8 (.sdata + .ip, Amiga, 4 or 8 voices)
  | 'KSS'  // MSX KSS (AY/SCC/OPLL/Y8950)
  | 'SNDH' // Atari ST SNDH/SC68 (YM2149 68000 code)
  | 'HES'  // PC Engine / TurboGrafx-16 HuC6280
  | 'SPC'  // Super Nintendo SPC700 sound format
  | 'GYM'  // Sega Mega Drive GYM register log (YM2612 + SN76489)
  | 'ZXTune' // ZX Spectrum / Atari ST formats played by the ZXTune engine (PT3, STC, VTX, PSG, YM, ...)
  | 'MDX'  // Sharp X68000 MDX (YM2151 OPM + ADPCM, native note data)
  | 'AnsiMusic' // ANSI music (BASIC PLAY strings in .ANS files, PC speaker)
  | 'JamCracker'       // JamCracker Pro (.jam, .jc)
  | 'FuturePlayer'     // Future Player (Wanted Team, .fp)
  | 'PMD'              // PC-98 Professional Music Driver (YM2608/OPNA)
  | 'FMP'              // PC-98 FMP/PLAY6 music driver (YM2608/OPNA)
  | 'AdPlug'           // PC AdLib/OPL formats (RAD, HSC, DRO, IMF, CMF)
  | 'KT'              // Klystrack chiptune tracker (.kt)
  | 'Organya'         // Cave Story / Organya (.org)
  | 'PxTone'          // PxTone Collage (.ptcop, .pttune)
  | 'SteveTurner'    // Steve Turner (.jpo) — Amiga 4-voice with 7-phase envelope
  | 'PreTracker'    // PreTracker (.prt) — Amiga 4-channel by Ratt/Abyss
  | 'TFMX'          // TFMX Professional (Jochen Hippel, libtfmxaudiodecoder WASM)
  | 'ASAP';         // ASAP (Another Slight Atari Player) - Atari 8-bit POKEY formats

/**
 * Channel state - all the per-channel data needed for playback
 */
export interface ChannelState {
  sampleOffsetMemory?: number;   // Last 9xx parameter, for 900
  keyPitch?: number;             // Up Rough Ting effect K of the row that is played: the key of the pad note
  // Note state
  note: number;                  // Current note (period for MOD, note number for XM)
  period: number;                // Current period (after effects)
  volume: number;                // Current volume (0-64)
  panning: number;               // Current panning (0-255, 128=center)
  basePan: number;               // Original LRRL pan position (-1 to +1) before separation

  // Sample state
  sampleNum: number;             // Current sample/instrument number
  finetune: number;              // Finetune: -8 to +7 (MOD) or -128 to +127 (XM)
  relativeNote: number;          // XM sample relative note (-96 to +95)

  // Effect memory (used by hybrid dispatch + SynthEffectProcessor)
  portaSpeed: number;            // Portamento speed (1xx, 2xx) - MOD shared
  portaTarget: number;           // Tone portamento target (3xx)
  tonePortaSpeed: number;        // Tone portamento speed
  vibratoPos: number;            // Vibrato position
  vibratoCmd: number;            // Vibrato speed/depth
  tremoloPos: number;            // Tremolo position
  tremoloCmd: number;            // Tremolo speed/depth (MOD)
  tremoloSpeed: number;          // FT2: stored separately, = (param & 0xF0) >> 2
  tremoloDepth: number;          // FT2: stored separately
  waveControl: number;           // Waveform control
  glissandoMode: boolean;        // E3x: true = semitone portamento
  tremorPos: number;             // Tremor state: bit 7 = on/off, bits 0-6 = counter
  tremorParam: number;           // Tremor parameter memory (Txy)
  noteRetrigSpeed: number;       // FT2 Rxy: retrigger speed memory
  noteRetrigVol: number;         // FT2 Rxy: retrigger volume slide memory
  noteRetrigCounter: number;     // FT2 Rxy: retrigger tick counter
  volColumnVol: number;          // FT2: volume column byte from current row (for Rxy quirk)
  volSlideSpeed: number;         // FT2: volume slide speed memory (Axx)
  panSlide: number;              // Pan slide memory (Pxx)

  // Macro state (Furnace instruments)
  macroPos: number;              // Current position in macros
  macroReleased: boolean;        // Whether note has been released
  macroPitchOffset: number;      // Current pitch offset from macros
  macroArpNote: number;          // Current arpeggio note offset

  // XM key-off state
  keyOff: boolean;               // Key-off flag — triggers fadeout + envelope release

  // Output volumes (used by hybrid dispatch)
  outVol: number;                // FT2 output volume = ch.volume (0-64)
  outPan: number;                // FT2 output panning (0-255)

  // TB-303 specific state
  previousSlideFlag: boolean;    // Previous row's slide flag (for proper 303 slide semantics)
  previousTieFlag?: boolean;     // Previous row's TD-3 tie: this row's note and note-off are skipped, the held note sounds on
  lastPlayedNoteName: string | null; // Last triggered note name for same-pitch slide detection
  soundingInstrument?: InstrumentConfig | null; // The instrument that plays lastPlayedNoteName; `instrument` can be the next one already
  xmNote: number;                // Original XM note number (for synth instruments, avoids period conversion)

  // Synth pitch tracking (for portamento/vibrato/arpeggio on synths)
  _synthDetuneOffset?: number;   // Current detune offset in semitones (for 1xx/2xx portamento)

  // Note retriggering state (for synth pitch effects via note attack/release)
  baseNote?: string;             // Original note name (e.g., "C-4") before pitch effects
  currentPitchOffset?: number;   // Current semitone offset applied (0 for base pitch)
  currentPlayingNote?: string;   // Currently playing note name after pitch offset
  currentVelocity?: number;      // Current velocity for retriggering

  // Audio nodes - player pool (pre-allocated, pre-connected)
  player: Tone.Player | null;       // Active player reference (for updatePeriod compatibility)
  playerPool: Tone.Player[];        // Pre-allocated player pool
  gainNode: Tone.Gain;
  panNode: Tone.Panner;
  muteGain: Tone.Gain;              // Dedicated mute/solo gain (always 0 or 1)
  /**
   * Dedicated "FX-route" gain, placed AFTER muteGain in the chain. Drops
   * to 0 when DeckEngine routes this channel through a per-channel FX
   * chain (enableChannelFX) — the channel stays audible via the tap
   * (which reads from `gainNode`, upstream of this node) but is removed
   * from the deck's main mix so the two paths don't double-sum.
   *
   * Independent from `muteGain` so DJ-side fx-target routing doesn't
   * collide with the user's explicit channel-mute mask.
   */
  fxRouteGain: Tone.Gain;

  // Instrument reference
  instrument: InstrumentConfig | null;

  // Mute/solo tracking for gain sync
  _muteState: boolean;
}

/**
 * Song data for playback
 */
export interface TrackerSong {
  /** The song's title only; the composer goes in author. */
  name: string;
  /** Composer / artist the file names (SID, SAP, SNDH, VGM GD3, S98, GME headers). */
  author?: string;
  format: TrackerFormat;
  patterns: Pattern[];
  instruments: InstrumentConfig[];
  songPositions: number[];       // Pattern order
  songLength: number;
  restartPosition: number;
  numChannels: number;
  initialSpeed: number;
  initialBPM: number;
  // XM frequency mode: true = linear periods (most XMs), false = amiga periods
  linearPeriods?: boolean;
  /** The file's original bytes, for byte-exact re-export (Cinter crunch, raw-mode WAV). Set by parsers that keep them. */
  originalModuleData?: { base64: string; format: 'MOD' | 'XM' | 'IT' | 'S3M' | 'UNKNOWN'; sourceFile?: string };
  /** Opened from a .dbx for a DJ deck, which plays only its rendered audio: no live synths are built for it. */
  renderOnly?: boolean;
  // Display-only note offset (semitones) — adjusts note display without affecting playback
  noteDisplayOffset?: number;
  // Per-song note offset applied during MOD export (semitones) — adjusts the
  // note-to-period mapping without affecting internal playback or display.
  // Used for S3M-origin formats (GDM/S3M) where OpenMPT notes are 60 semitones
  // above ProTracker period-table indices (S3M octave 5 = ProTracker octave 0).
  noteExportOffset?: number;
  // Furnace-specific timing/compat (optional)
  speed2?: number;
  hz?: number;
  virtualTempoN?: number;
  virtualTempoD?: number;
  compatFlags?: Record<string, unknown>;
  grooves?: number[][];
  // Furnace module-level wavetables/samples for WASM dispatch upload
  furnaceWavetables?: Array<{ data: number[]; width: number; height: number }>;
  furnaceSamples?: Array<{ data: Int16Array | Int8Array | Uint8Array; rate: number; depth: number;
    loopStart: number; loopEnd: number; loopMode: number; name: string }>;
  // HVL/AHX metadata
  hivelyMeta?: {
    stereoMode: number;
    mixGain: number;
    speedMultiplier: number;
    version: number;
  };
  /** Raw HVL/AHX binary for loading into the HivelyEngine WASM */
  hivelyFileData?: ArrayBuffer;
  /** Raw MusicLine binary for loading into the MusicLineEngine WASM */
  musiclineFileData?: Uint8Array;
  /** Byte ranges of the loaded .ml's TUNE data and SMPL chunks (start = chunk data), smplNumber per INST */
  musiclineChunks?: { tuneStart: number; tuneEnd: number; smpl: { start: number; end: number }[]; instSmpl: number[] };
  /** MusicLine INFO chunk metadata (title, author, date, duration, info text 1-5) */
  musiclineMetadata?: {
    title: string;
    author: string;
    date: string;
    duration: string;
    infoText: string[];
  };
  /** Raw C64 SID binary for loading into the C64SIDEngine */
  c64SidFileData?: Uint8Array;
  /** Raw GoatTracker .sng binary for the GoatTracker editor / SID engine */
  goatTrackerData?: Uint8Array;
  /** Raw JamCracker .jam binary for loading into the JamCrackerEngine WASM */
  jamCrackerFileData?: ArrayBuffer;
  /** Raw Future Player .fp binary for loading into the FuturePlayerEngine WASM */
  futurePlayerFileData?: ArrayBuffer;
  /** Raw PreTracker .prt binary for loading into the PreTrackerEngine WASM */
  preTrackerFileData?: ArrayBuffer;
  /** Raw Music-Assembler .ma binary for loading into the MaEngine WASM */
  maFileData?: ArrayBuffer;
  /** Raw Jochen Hippel module, decoded by libtfmxaudiodecoder in the TFMX WASM */
  hippelFileData?: ArrayBuffer;
  /** Raw Sonix Music Driver binary for loading into the SonixEngine WASM */
  sonixFileData?: ArrayBuffer;
  /**
   * External Sonix instrument files (.instr / .ss) for the SonixEngine WASM memfs.
   * Paths are memfs-relative under the virtual song dir (e.g. "sonix/Instruments/hihat.ss")
   * so sonix_song_load_instruments' sidecar-dir walk resolves them. Empty/absent for
   * self-contained modules.
   */
  sonixSidecarFiles?: Array<{ path: string; data: ArrayBuffer }>;
  /** Raw PxTone Collage binary for loading into the PxtoneEngine WASM */
  pxtoneFileData?: ArrayBuffer;
  /** pxtone EVERECORD carrier: 4 int32 per event (clock, unit, kind, value); the grid is derived from it */
  pxtoneEvents?: Int32Array;
  /** Raw Organya (.org) binary for loading into the OrganyaEngine WASM */
  organyaFileData?: ArrayBuffer;
  /** Raw Sawteeth (.st) binary for loading into the SawteethEngine WASM */
  sawteethFileData?: ArrayBuffer;
  /** Raw FM Towns EUP binary for loading into the EupminiEngine WASM */
  eupFileData?: ArrayBuffer;
  /** The FMB FM voice bank the EUP header names (0x6E2), beside the song */
  eupFmBankData?: ArrayBuffer;
  /** The PMB PCM instrument bank the EUP header names (0x6EA), beside the song */
  eupPcmBankData?: ArrayBuffer;
  /** Raw IXS binary for loading into the IxalanceEngine WASM */
  ixsFileData?: ArrayBuffer;
  /** Raw Psycle (.psy) binary for loading into the CpsycleEngine WASM */
  psycleFileData?: ArrayBuffer;
  /** Raw ProTrekkr or NoiseTrekker (.ptk, .ntk) binary, played by the ProTrekkr WASM replayer */
  protrekkrFileData?: ArrayBuffer;
  /** Raw ZXTune binary for loading into the ZxtuneEngine WASM */
  zxtuneFileData?: ArrayBuffer;
  /** Raw SC68/SNDH binary for loading into the Sc68Engine WASM */
  sc68FileData?: ArrayBuffer;
  /** Raw PumaTracker .puma binary for loading into the PumaTrackerEngine WASM */
  pumaTrackerFileData?: ArrayBuffer;
  /** ProTracker 4.1 module (MOD with PT4X samples, dynamic loops or a PT41 footer), played by libpt4. */
  protracker4FileData?: ArrayBuffer;
  /** Raw Steve Turner binary for loading into the SteveTurnerEngine WASM */
  steveTurnerFileData?: ArrayBuffer;
  /** Raw SidMon 1.0 (.sid1/.smn) binary for SidMon1ReplayerEngine WASM playback */
  sidmon1WasmFileData?: ArrayBuffer;
  /** Raw Art of Noise (.aon) binary for ArtOfNoiseEngine WASM playback */
  artOfNoiseFileData?: ArrayBuffer;
  /**
   * Raw SunTronic V1.3 module bytes for native browser playback (Gate B.2).
   * Attached ONLY when the SunTronic engine pref is 'native'; the byte-exact
   * player + Paula render + resampler worklet drive audio (no UADE at runtime).
   * Absent by default so SunTronic routes through UADE.
   */
  sunTronicSongFileData?: ArrayBuffer;
  /** Companion instrument PCM sidecars (.x etc.) for native SunTronic sampled voices. */
  sunTronicCompanionPcm?: Array<{ name: string; data: ArrayBuffer | Uint8Array }>;
  /** Raw Cinter4 (.cinter4) binary for Cinter4Engine WASM playback */
  cinter4FileData?: ArrayBuffer;
  /** Companion raw-sample PCM (.raw) for Cinter4 songs that use raw instruments */
  cinter4RawData?: ArrayBuffer;
  /**
   * Decoded-music metadata for editable Cinter4 songs. The compiled note stream was
   * decompiled into speed-1 patterns; these preserve the exact tick count and loop
   * point so re-encoding through Cinter4Exporter.encodeFromStreams is lossless.
   */
  cinter4Music?: { ticksPerTrack: number; restartTick: number };
  /** Raw QSF (.qsf/.miniqsf) binary for QsfEngine WASM playback (Capcom QSound) */
  qsfFileData?: ArrayBuffer;
  gsfFileData?: ArrayBuffer;
  /** Raw PMD (.m/.m2) binary for PmdminiEngine WASM playback (PC-98 YM2608) */
  pmdFileData?: ArrayBuffer;
  /** Raw FMP (.opi/.ovi/.ozi) binary for FmplayerEngine WASM playback (PC-98 YM2608 PLAY6) */
  fmplayerFileData?: ArrayBuffer;
  /** Raw Ben Daglish (.bd) binary for BdEngine WASM playback */
  bdFileData?: ArrayBuffer;
  /** Raw SidMon 2.0 (.sid2) binary for Sd2Engine WASM playback */
  sd2FileData?: ArrayBuffer;
  /** Whole ZX Spectrum .ay file (ZXAY EMUL) for AyletEngine WASM playback */
  ayFileData?: ArrayBuffer;
  /** PT3 on aylet: song pattern -> rows x 3 module offsets of the note byte (-1: no note byte on that line) */
  pt3NoteOffsets?: number[][][];
  /** PT3 on aylet: same shape, module offsets of the byte selecting the sample (-1: the line sets no sample) */
  pt3SampleOffsets?: number[][][];
  /** PT3 only: [pattern][row][channel] file offset of the ornament byte (-1 = the line sets none). */
  pt3OrnamentOffsets?: number[][][];
  /** PT3 module inside ayFileData (an .ay EMUL tune whose memory block holds the module): file offset and length */
  pt3ModuleAt?: { offset: number; length: number; z80Addr: number };
  /** Whole Studio Pixel PiyoPiyo .pmd for PiyoPiyoEngine worklet playback */
  piyoPiyoFileData?: ArrayBuffer;
  /** MusicMaker V8 song + instruments as one FORM/MMV8 IFF for MusicMakerEngine worklet playback */
  musicMakerFileData?: ArrayBuffer;
  /** Whole TFM Music Maker .tfe for TFMEngine WASM playback (ZXTune player + 2x ymfm YM2203) */
  tfmFileData?: ArrayBuffer;
  /** Atari ST SNDH file (raw or ICE!-packed) for PsgplayEngine (PSG play: 68000 + YM2149 + MFP + STE DMA) */
  sndhFileData?: ArrayBuffer;
  /** Jochen Hippel Atari ST playback image (HstSongEdit.image) for HippelStEngine (the WT ST player in WASM + a YM2149 core) */
  hippelStFileData?: ArrayBuffer;
  /** SNDH subtune PsgplayEngine starts (1-based; absent = the file's default) */
  sndhSubtune?: number;
  /** NSF/NSFE, GBS, HES, KSS, SPC, VGM/VGZ or GYM file for GmeEngine (game-music-emu) */
  gmeFileData?: ArrayBuffer;
  /** NSF/NSFe a converted Furnace song came from (lib/import/fileSubsongs converts another track on a switch) */
  nsfFileData?: ArrayBuffer;
  nedFileData?: ArrayBuffer;
  /** Module the Furnace loader opened (.fur, DefleMask .dmf, FamiTracker): the native export saves the edits over it (saveEditedFurFileWasm) */
  furnaceFileData?: ArrayBuffer;
  /** Track GmeEngine starts (0-based) */
  gmeTrack?: number;
  /** Tracks the file holds (read from its header at import, before any engine loads): the subsong control shows from it. */
  gmeTracks?: number;
  /** S98 register log for S98Engine (one ymfm chip per logged device) */
  s98FileData?: ArrayBuffer;
  /** Whole StoneTracker SPM song for StoneTrackerEngine WASM playback (the authors' player on a 68020 core) */
  stoneTrackerFileData?: ArrayBuffer;
  /** The SPS sample bank beside it (DeltaHuffman packed or not) */
  stoneTrackerSampleData?: ArrayBuffer;
  /** Whole Amiga Hybrid song (.hyb) for AmigaHybridEngine (our 68k player in WASM) */
  amigaHybridFileData?: ArrayBuffer;
  /** Module for NuadeEngine: nuade (emoon/nuade) plays it; which player runs is nuadePlayerId */
  nuadeFileData?: ArrayBuffer;
  /** The nuade player id (NUADE_FORMATS key), forced at load */
  nuadePlayerId?: string;
  /** The module's own file name, which the player opens it and its companions by */
  nuadeFileName?: string;
  /** Subsong to start (0-based), the native subsong model's start field */
  nuadeSubsong?: number;
  /** What the player says the file holds (asked at import, before any engine loads): the subsong control shows from it. */
  nuadeSubsongs?: { count: number; defaultSubsong: number };
  /**
   * The fields of the format's own route that held this same module (hippelFileData, uadeEditableFileData ...). playOnNuade
   * takes them off (they would start another engine); the native export puts the module back under them, so the format's
   * exporter reads it where it always has.
   */
  nuadeModuleFields?: string[];
  /** Module for EaglePlayerEngine: its eagleplayer runs on the Musashi host (eagleplayer-wasm) */
  eaglePlayerFileData?: ArrayBuffer;
  /** Which eagleplayer (EAGLE_PLAYER_FORMATS key, src/engine/eagleplayer/eaglePlayerFormats.ts) */
  eaglePlayerId?: string;
  /** The module's own file name, which the eagleplayer opens it by. */
  eaglePlayerFileName?: string;
  /**
   * How the runner's tick count meets the grid, when the parser measured it:
   * the tick at which row 0 plays and the ticks of one pass of the song (the
   * player restarts after it). Absent: tick 0 is row 0 and the grid loops
   * from restartPosition (tickGridPosition).
   */
  eaglePlayerTickGrid?: { firstTick: number; passTicks: number };
  /**
   * The grid was rebuilt from the player's Paula output (UADE scan), not
   * decoded from the file. Owner, 2026-10-06: "guessing is pointless" - such a
   * song shows the scope view until its format is reverse-engineered.
   */
  gridEstimated?: boolean;
  /**
   * A native parser walked the replayer and could not match its grid to the walk:
   * the song opens in the scope view with this reason (see gridOpensInScopeView).
   */
  gridUnmatchedReason?: string;
  /** Subsong to start (0-based index into the player's min..max), the native subsong model's start field */
  eaglePlayerSubsong?: number;
  /**
   * The subsongs of a command-stream file (lib/import/fileSubsongs): how many the file holds and
   * which one the grid was built from and the engine plays. Absent for a format with one tune.
   */
  fileSubsongs?: { count: number; current: number; fileName: string; engineFirst?: number };
  /** Raw Startrekker AM (.am/.nt) binary for StartrekkerAMEngine WASM playback */
  startrekkerAMFileData?: ArrayBuffer;
  /** Raw Startrekker AM .nt synth data for StartrekkerAMEngine WASM playback */
  startrekkerAMNtData?: ArrayBuffer;
  /** Raw SoundMon binary for SoundMonEngine WASM playback */
  soundMonFileData?: ArrayBuffer;
  /** Raw Sonic Arranger binary for SonicArrangerEngine WASM playback */
  sonicArrangerFileData?: ArrayBuffer;
  /** Raw Rob Hubbard binary for RobHubbardEngine WASM playback */
  robHubbardFileData?: ArrayBuffer;
  /** Raw Digital Mugician binary for DigMugEngine WASM playback */
  digMugFileData?: ArrayBuffer;
  /** Chuck Biscuits: the title stored in the file (song.name falls back to the file name when it is empty). */
  cbaTitle?: string;
  /** Raw XMF binary; the exporter writes it back and patches only edited cells. */
  xmfFileData?: Uint8Array;
  /** Raw AdPlug RAD binary; the exporter writes it back and patches only edited cells. */
  radFileData?: Uint8Array;
  /** RAD v1 order jump markers (order byte bit 7): `pos` = songPositions entries before the marker, `target` = raw order index (low 7 bits). */
  radOrderJumps?: Array<{ pos: number; target: number }>;
  /** RAD v1 header flags bit 6: legacy slow timer (player runs at 18.2 Hz instead of 50 Hz). */
  radSlowTimer?: boolean;
  /** Raw ZoundMonitor binary; the exporter writes it back and patches only edited cells. */
  zoundMonitorFileData?: Uint8Array;
  /** Raw Digital Symphony binary; the exporter writes it back and patches only edited cells. */
  digitalSymphonyFileData?: Uint8Array;
  /** Raw DigiBooster Pro binary; the exporter writes it back and re-packs only edited patterns. */
  digiBoosterProFileData?: Uint8Array;
  /** Raw David Whittaker binary for DavidWhittakerEngine WASM playback */
  davidWhittakerFileData?: ArrayBuffer;
  /** The grid's row clock (speed changes by processed tick) and the length of one pass, to map the replayer's tick count onto grid rows */
  davidWhittakerClock?: { speedChanges: { tick: number; speed: number }[]; passTicks: number };
  /** Raw Sound Control binary for SoundControlEngine WASM playback */
  soundControlFileData?: ArrayBuffer;
  /** Raw Delta Music 1.0 binary for DeltaMusic1Engine WASM playback */
  deltaMusic1FileData?: ArrayBuffer;
  /** Raw Delta Music 2.0 binary for DeltaMusic2Engine WASM playback */
  deltaMusic2FileData?: ArrayBuffer;
  /** Raw SoundFx binary for SoundFxEngine WASM playback */
  soundFxFileData?: ArrayBuffer;
  /** Raw Game Music Creator binary for GmcEngine WASM playback */
  gmcFileData?: ArrayBuffer;
  /** Raw Voodoo Supreme binary for VoodooEngine WASM playback */
  voodooFileData?: ArrayBuffer;  /** Raw file binary for UADE playback of editable formats (native parser provides patterns, UADE provides audio) */
  fredReplayerFileData?: ArrayBuffer;
  oktalyzerFileData?: ArrayBuffer;
  inStereo1FileData?: ArrayBuffer;
  futureComposerFileData?: ArrayBuffer;
  inStereo2FileData?: ArrayBuffer;
  quadraComposerFileData?: ArrayBuffer;  uadeEditableFileData?: ArrayBuffer;
  /** MaxTrax (MXTX) raw bytes for byte-exact export. NOT UADE-routed — MaxTrax
   *  plays natively via Sampler instruments (UADE cannot play it, ret=-1). */
  maxTraxFileData?: ArrayBuffer;
  maxTraxFileName?: string;
  /** Drive Sampler instruments from the TS scheduler (processRowForSynths /
   *  triggerNote). Normally sample playback is delegated to a WASM replayer
   *  (libopenmpt etc.) with _suppressNotes=true; formats that quantize to a
   *  tracker grid but have no WASM replayer (MaxTrax) set this so their sample
   *  instruments actually sound. */
  nativeSamplePlayback?: boolean;
  ronKlarenFileData?: ArrayBuffer;
  actionamicsFileData?: ArrayBuffer;
  monotoneFileData?: ArrayBuffer;
  kdmFileData?: ArrayBuffer;
  /** The .dtl the song was loaded from; DtlExporter writes the grid over it. */
  dtlFileData?: ArrayBuffer;
  /** SID-Wizard .swm source; grid edits rewrite it and re-export c64SidFileData. */
  sidWizardFileData?: ArrayBuffer;
  /** waves.kwv, the KDM instrument bank, loaded as a companion of the song. */
  kdmBankData?: ArrayBuffer;
  pieceFileData?: ArrayBuffer;
  voices8FileData?: ArrayBuffer;
  t0astFileData?: ArrayBuffer;
  jxsFileData?: ArrayBuffer;
  beRoTrackerFileData?: ArrayBuffer;
  axsFileData?: ArrayBuffer;
  buzFileData?: ArrayBuffer;
  activisionProFileData?: ArrayBuffer;
  synthesisFileData?: ArrayBuffer;
  dssFileData?: ArrayBuffer;
  soundFactoryFileData?: ArrayBuffer;
  faceTheMusicFileData?: ArrayBuffer;  /** Original filename hint for UADE format detection */
  uadeEditableFileName?: string;
  /** Editor-card key where neither the file name nor the stored bytes name the editor (BugMon, Appetizer, 8 Voices): first theme key. */
  themeKey?: string;
  /** Raw MDX binary for mdxmini WASM playback (Sharp X68000 YM2151) */
  mdxminiFileData?: ArrayBuffer;
  /** The PDX sample bank the MDX header names (companion file), loaded into mdxmini after the MDX so ADPCM tracks sound. */
  mdxPdxData?: ArrayBuffer;
  /** Raw V2M binary for V2MEngine WASM playback (Farbrausch V2 Synthesizer Music) */
  v2mFileData?: ArrayBuffer;
  /** The TD-3 .seq file the song was loaded from (native export writes the TD-3 format) */
  td3FileData?: ArrayBuffer;
  /** The MIDI file the song was loaded from (native export writes .mid) */
  midiFileData?: ArrayBuffer;
  /** The .sunvox project the song was loaded from (native export writes it back) */
  sunvoxFileData?: ArrayBuffer;
  /** Raw file binary for AdPlug streaming playback (patterns displayed, AdPlug renders audio) */
  adplugFileData?: ArrayBuffer;
  /** Original filename for AdPlug format detection */
  adplugFileName?: string;
  /** Ticks per row for AdPlug position tracking (capture formats) */
  adplugTicksPerRow?: number;
  /** Companion files for two-file formats (UADE smp.*, .ins, .set; AdPlug patch.003) */
  uadeCompanionFiles?: Map<string, ArrayBuffer>;
  /** Raw Symphonie Pro (.symmod) binary for SymphonieEngine playback + export */
  symphonieFileData?: ArrayBuffer;
  /** Raw module binary for libopenmpt WASM playback (MOD/XM/IT/S3M) */
  libopenmptFileData?: ArrayBuffer;
  /** The BPM libopenmptFileData itself starts at; initialBPM differs from it once the user typed another start tempo. */
  libopenmptStartBpm?: number;
  /** Raw ASAP file data for AsapEngine WASM playback (SAP/CMC/RMT/TMC/DLT/MPT etc.) */
  asapFileData?: ArrayBuffer;
  /** Original filename for ASAP format detection (extension determines format) */
  asapFilename?: string;
  /** Song AsapEngine starts (0-based); absent = the file's default song */
  asapSong?: number;
  // Native format data (preserved for format-specific editors)
  furnaceNative?: FurnaceNativeData;
  hivelyNative?: HivelyNativeData;
  /** Native klystrack data for the klystrack pattern editor */
  klysNative?: KlysNativeData;
  /** Native TFMX data for the TFMX trackstep/pattern editor */
  tfmxNative?: TFMXNativeData;
  /** Raw klystrack .kt binary for loading into the KlysEngine WASM */
  klysFileData?: ArrayBuffer;
  /** Raw TFMX mdat binary for loading into TFMXEngine WASM module player */
  tfmxFileData?: ArrayBuffer;
  /** Raw TFMX smpl binary (companion sample data) */
  tfmxSmplData?: ArrayBuffer;
  // Pre-converted subsong data for in-editor subsong switching
  furnaceSubsongs?: FurnaceSubsongPlayback[];
  furnaceActiveSubsong?: number;

  /** UADE pattern layout — enables live chip RAM patching for editable UADE formats.
   *  When present, pattern edits are written back to the module binary in UADE's
   *  emulated chip RAM, making the 68k replayer play the edited data in real-time. */
  uadePatternLayout?: import('./uade/UADEPatternEncoder').UADEPatternLayout;

  /** UADE variable-length pattern layout — for formats where cell byte size varies.
   *  Uses full-pattern re-serialization instead of per-cell patching. */
  uadeVariableLayout?: import('./uade/UADEPatternEncoder').UADEVariablePatternLayout;

  /** CIA tick of the first reconstructed row — offset for real-time position calculation.
   *  During playback, row = floor((tickCount - uadeFirstTick) / initialSpeed). */
  uadeFirstTick?: number;
  /** Rows of the loop the UADE scan stopped on: playback past the grid's end repeats its last uadeLoopRows rows. */
  uadeLoopRows?: number;
  /** Song positions in the order the player plays them, for a format whose loops are no cell effects (Face The Music). */
  playedPositions?: number[];

  /** The grid was decoded from the module by its parser: each row is `initialSpeed`
   *  player interrupts and row 0 plays on the first one. UADE's player-tick count
   *  (CIA-A Timer B) then drives the playhead (playerTickGridPosition). Set only by
   *  a parser whose grid is proven tick-exact against UADE's Paula output. */
  uadePlayerTickGrid?: boolean;
  /** Player ticks before row 0 on a uadePlayerTickGrid song (Major Tom reads its first row in the fourth tick: 3). */
  uadePlayerFirstTick?: number;
  /** Player ticks of one song pass on a uadePlayerTickGrid song: the player's restart costs one init frame, so a
   *  pass is rows*speed+1 and the playhead's tick count wraps on it (TickGrid.passTicks). */
  uadePassTicks?: number;

  /** Subsongs of a UADE-played song whose parser decoded every subsong's order:
   *  `orders[n]` is subsong n's song order over the shared patterns, `start` the
   *  subsong this grid shows. UADE is told to play exactly that subsong: UADE's
   *  number `first + n` (`first`: the player's lowest subsong, default 0). */
  uadeEditableSubsongs?: { count: number; speeds: number[]; orders?: number[][]; start?: number; first?: number };
  /** The subsong of `uadeEditableSubsongs` being played (0-based; the format store's uadeEditableCurrentSubsong). */
  uadeEditableCurrentSubsong?: number;

  /** Set by UADEParser's hybrid native routes: a grid without notes falls to the scan path, which keeps no
   *  guessed cells. Nothing rebuilds patterns from playback any more (pattern data is never guessed). */
  uadeDeferredCapture?: boolean;

  /** TFMX timing table: cumulative jiffies at each (patternIndex, row) for position sync */
  tfmxTimingTable?: { patternIndex: number; row: number; cumulativeJiffies: number }[];

  // Per-channel independent sequencing (MusicLine Editor and similar formats)
  // When present, each channel uses its own pattern sequence instead of the global songPositions.
  // channelTrackTables[chIdx][posIdx] = patternIndex  (analogous to Furnace orders matrix)
  channelTrackTables?: number[][];
  /** Read-only position lists of the original editor (Future Composer, Fred Editor, Music Assembler). */
  positionTable?: import('@/types/tracker').PositionTable;
  /** MusicLine: play-time transpose in semitones of each channelTrackTables entry (same shape, 0 on a command). One part
   *  plays under several transposes, so this is per position, not a layout playTranspose(pattern). */
  channelTrackTransposes?: number[][];
  // Per-channel ticks-per-row (overrides initialSpeed for each channel independently)
  channelSpeeds?: number[];
  // Per-channel groove speed (alternates with channelSpeeds each row; 0 = no groove)
  channelGrooves?: number[];

  /** SID Factory II store data — populated by SIDFactory2Parser, consumed by useSF2Store */
  sf2StoreData?: import('@/stores/useSF2Store').SF2LoadPayload;

  /** CheeseCutter raw 64KB C64 memory image — played by cheesecutter-wasm engine */
  cheeseCutterFileData?: ArrayBuffer;
  /** CheeseCutter store data — populated by CheeseCutterParser, consumed by useCheeseCutterStore */
  cheeseCutterStoreData?: import('@/stores/useCheeseCutterStore').CheeseCutterLoadPayload;

  /** Post-init C64 RAM patches — written to the emulator after PSID init completes.
   *  Used by CheeseCutter: the PSID driver overwrites $C000-$CFFF with its shim,
   *  but the CheeseCutter player may have music data there. These patches restore it. */
  c64MemPatches?: Array<{ addr: number; data: Uint8Array }>;

  /** SunTronic V1.3 native data — block pool + order list for live editing.
   *  Attached by parseSunTronicV13File; used by Tasks 7+ to route cell edits back
   *  to the shared pool and reproject transpose changes across all display rows. */
  sunTronicNative?: import('@/lib/import/formats/sunNativeData').SunTronicNativeData;
}

// ============================================================================
// TRACKER REPLAYER
// ============================================================================

// DisplayState now lives in PlaybackCoordinator. Re-export for backward
// compatibility with any caller that imports it from this module.
export type { DisplayState } from './PlaybackCoordinator';
import { PlaybackCoordinator, type DisplayState } from './PlaybackCoordinator';
import { cellPeriod, songUsesAmigaPeriods } from '@/lib/amiga/periodNotes';
import { isTrackerScratchCommand } from './dj/DJScratchEngine';
import { PSA_FX } from '@/lib/import/formats/commandStreamEffectGlyphs';
import { tingRowPitch } from './upRoughTing/upRoughTingKit';
import { heldModuleBytes } from './formatFileDataFields';
import { instrumentChannelUsage } from '@/lib/song/instrumentChannelUsage';
import { sunVoxPositionToLine } from '@/lib/song/sunvoxTimeline';
import { sunVoxNotesThroughMultiSynth } from '@engine/sunvox-modular/songNoteRoutes';

export class TrackerReplayer {
  // Song data
  private song: TrackerSong | null = null;
  /** The instruments the song was loaded with; song.instruments follows the edits. */
  loadedInstruments: readonly InstrumentConfig[] = [];
  // Format-dispatching pattern accessor (for native Furnace/Hively data)
  private accessor = new PatternAccessor();

  // PERF: Cached transport state — set once per scheduler interval (15ms),
  // reused by processTick() and triggerNote() to avoid repeated getState() calls
  private _cachedTransportState: ReturnType<typeof useTransportStore.getState> | null = null;

  // Playback state
  // Backed by a private field so the setter can mirror into the coordinator,
  // which uses .playing to decide whether getStateAtTime() should drain the
  // ring buffer (playing) or freeze on the last dequeued state (stopped).
  private _playing = false;
  private get playing(): boolean { return this._playing; }
  private set playing(v: boolean) {
    this._playing = v;
    this.coordinator.stateRing.playing = v;
  }
  private _songEndFiredThisBatch = false;
  // Position state lives on the coordinator. Engines call
  // coordinator.dispatchEnginePosition() directly which writes to
  // coordinator.songPos / pattPos. The accessors below let the rest of
  // TrackerReplayer keep its `this.songPos` / `this.pattPos` sites unchanged.
  private get songPos(): number { return this.coordinator.songPos; }
  private set songPos(v: number) { this.coordinator.songPos = v; }
  private get pattPos(): number { return this.coordinator.pattPos; }
  private set pattPos(v: number) { this.coordinator.pattPos = v; }
  private currentTick = 0;       // Current tick (0 to speed-1)
  // Speed (ticks per row) and BPM mirror into coordinator.context so the
  // coordinator's dispatchEnginePosition() always sees the live values when
  // it computes the row-duration hint for the display ring buffer.
  private _speed = 6;
  private get speed(): number { return this._speed; }
  private set speed(v: number) { this._speed = v; this.coordinator.context.speed = v; }
  private _bpm = 125;
  private get bpm(): number { return this._bpm; }
  private set bpm(v: number) { this._bpm = v; this.coordinator.context.bpm = v; }

  // The transport speed / BPM as this replayer last wrote or saw them. A transport value that differs
  // is the user's (speed / BPM field, MCP) typed while playing: Stop keeps it as the song's start tempo
  // instead of putting the load-time one back. Fxx writes go through putTransport* so they never count.
  private _transportSpeedSeen = 0;
  private _transportBpmSeen = 0;
  private _editedStartSpeed: number | null = null;
  private _editedStartBpm: number | null = null;
  private noteTransportEdits(): void {
    const t = useTransportStore.getState();
    if (t.speed !== this._transportSpeedSeen) this._editedStartSpeed = t.speed;
    if (t.bpm !== this._transportBpmSeen) this._editedStartBpm = t.bpm;
  }
  private putTransportSpeed(speed: number): void {
    this.noteTransportEdits();
    this._transportSpeedSeen = speed;
    useTransportStore.getState().setSpeed(speed);
  }
  private putTransportBPM(bpm: number): void {
    this.noteTransportEdits();
    this._transportBpmSeen = bpm;
    useTransportStore.getState().setBPM(bpm);
  }

  /** A BPM typed while libopenmpt owns the clock. The TS scheduler (which reads the store BPM every tick) is
   *  skipped then, so the typed tempo only arrived at the next Play. The module started at song.initialBPM;
   *  libopenmpt's tempo factor scales it to the typed BPM live. A fresh module on Play starts at factor 1. */
  applyLiveTransportBPM(bpm: number): void {
    if (!this.playing || !this.useLibopenmptPlayback || !this.song || this.isDJDeck) return;
    if (bpm === this._transportBpmSeen) return; // the replayer's own write, not the user's
    const startBpm = this.song.initialBPM;
    if (!(startBpm > 0) || !(bpm > 0)) return;
    const Mpt = getLibopenmptSync();
    if (!Mpt?.hasInstance()) return;
    Mpt.getInstance().setTempoFactor(bpm / startBpm);
    // Seen now: typing the start tempo again is an edit too, and Stop still keeps the typed one.
    this._editedStartBpm = this._transportBpmSeen = bpm;
  }

  // FT2 XM period mode: true = linear periods, false = amiga periods
  // Set from song.linearPeriods when loading. MOD always uses amiga.
  private linearPeriods = false;
  // Whether to use FT2's period system (true for XM, false for MOD)
  private useXMPeriods = false;
  /** Per-format F00 / Dxx / EEx rules, shared with orderWalk and timeToPosition. */
  private flow: FlowRules = flowRules({ format: 'MOD' });

  // Timing drift diagnostics
  private totalRowsProcessed = 0;    // Total rows processed since start
  private totalTicksProcessed = 0;   // Total ticks processed (tracks actual time regardless of speed changes)

  // Furnace speed alternation (speed1/speed2)
  private speed2: number | null = null;  // null = no alternation (XM/MOD mode)
  private speedAB = false;               // false = use speed1 next, true = use speed2 next

  // Furnace groove (variable tick count per row, replaces speed alternation when active)
  private activeGroove: number[] | null = null; // null = no groove active
  private groovePos = 0;                        // current position within groove table

  // Per-channel independent sequencing (MusicLine Editor and similar formats)
  // Each channel has its own tick counter and position, advancing at its own speed.
  private channelTickCounters: number[] = [];   // Per-channel tick counter (0 .. effectiveSpeed-1)
  private channelPattPos: number[] = [];         // Per-channel row within current pattern
  private channelSongPos: number[] = [];         // Per-channel index into its track table
  private channelGrooveToggle: boolean[] = [];   // Per-channel groove phase (alternates each row)

  // Pattern break/jump
  private pBreakPos = 0;
  private pBreakFlag = false;
  private posJumpFlag = false;
  private patternDelay = 0;      // EEx pattern delay (legacy, non-XM)
  // FT2 two-stage pattern delay
  private pattDelTime = 0;       // Set by EEx on tick 0, copied to pattDelTime2 at row boundary
  private pattDelTime2 = 0;      // Decremented each row; while > 0, row repeats (no new notes read)

  // E6x pattern loop state (per-channel; last channel wins when multiple channels set E60/E6N on same row)
  private e6xLoopStart: number[] = [];   // Per-channel loop start row
  private e6xLoopCount: number[] = [];   // Per-channel loop counter

  // Channels
  private channels: ChannelState[] = [];

  // Per-channel analysers for DJ oscilloscope display (created on demand)
  private channelAnalysers: AnalyserNode[] = [];

  // Master output
  private masterGain: Tone.Gain;
  private readonly separationNode: StereoSeparationNode;
  private stereoMode: 'pt2' | 'modplug' = 'pt2';
  private modplugSeparation = 0;

  // Audio-synced state ring buffer for smooth scrolling (BassoonTracker pattern).
  // States are queued with Web Audio timestamps during scheduling, then
  // dequeued in the render loop as audioContext.currentTime advances.
  // Owned by the PlaybackCoordinator — TrackerReplayer just delegates.
  private readonly coordinator = new PlaybackCoordinator();

  // Cache for ToneAudioBuffer wrappers (keyed by instrument ID)
  // Avoids re-wrapping the same decoded AudioBuffer on every note trigger
  private bufferCache: Map<number, Tone.ToneAudioBuffer> = new Map();
  // Cache for multi-sample decoded AudioBuffers (keyed by "instId:sampleIdx")
  private multiSampleBufferCache: Map<string, AudioBuffer> = new Map();

  // Instrument lookup map (keyed by instrument ID) — avoids linear scan per note
  private instrumentMap: Map<number, InstrumentConfig> = new Map();

  // Callbacks — owned by the PlaybackCoordinator. The fields below are
  // accessor pairs that delegate, so external callers (DJ deck, transport,
  // pattern editor, etc.) don't need to change.
  public get onRowChange() { return this.coordinator.onRowChange; }
  public set onRowChange(v) { this.coordinator.onRowChange = v; }
  public get onRowAudio() { return this.coordinator.onRowAudio; }
  public set onRowAudio(v) { this.coordinator.onRowAudio = v; }
  public get onRowStart() { return this.coordinator.onRowStart; }
  public set onRowStart(v) { this.coordinator.onRowStart = v; }
  public get onChannelRowChange() { return this.coordinator.onChannelRowChange; }
  public set onChannelRowChange(v) { this.coordinator.onChannelRowChange = v; }
  public get onSongEnd() { return this.coordinator.onSongEnd; }
  public set onSongEnd(v) { this.coordinator.onSongEnd = v; }
  public get onTickProcess() { return this.coordinator.onTickProcess; }
  public set onTickProcess(v) { this.coordinator.onTickProcess = v; }

  // DJ mode state
  private nudgeOffset = 0;            // Temporary BPM offset for DJ nudge
  private nudgeTicksRemaining = 0;    // Auto-reset counter for nudge
  private lineLoopStart = -1;         // Line loop start row (-1 = off)
  private lineLoopEnd = -1;           // Line loop end row
  private lineLoopActive = false;
  private patternLoopStartPos = -1;   // Pattern loop start song position
  private patternLoopEndPos = -1;     // Pattern loop end song position
  private patternLoopActive = false;
  private slipEnabled = false;
  private slipRestartCue: (() => number) | null = null; // armed: at pattern end go to the song position this returns (read then, so a later cue wins)
  private slipSongPos = 0;            // Ghost position (advances while looping)
  private slipPattPos = 0;

  // Per-deck pitch isolation (DJ mode only)
  private isDJDeck = false;           // True when created with outputNode
  /** Engine-reported rows fire the channel meters (driveMetersFromEngineRows); scheduler rows do not. */
  private _engineRowMeters = false;
  private _lastEngineMeterRow = -1;
  private _lastEngineMeterRows: number[] = [];
  private _lastEngineMeterPos = -1;
  private tempoMultiplier = 1.0;      // Scheduler BPM multiplier (from pitch slider)
  private pitchMultiplier = 1.0;      // Sample playback rate multiplier
  private deckDetuneCents = 0;        // Per-deck synth detune

  // Scratch note suppression: when true, the sequencer advances (position tracking)
  // but processRow/processEffectTick are skipped so no new notes trigger.
  // Used by DeckEngine during pattern scratches to prevent "extra notes" while
  // still allowing the pattern view to follow the scratch position.
  private _suppressNotes = false;

  // Instrument IDs replaced with synths during ANY WASM engine playback.
  // When _suppressNotes is true, notes for channels playing these instruments
  // are still fired via ToneEngine (hybrid WASM + ToneEngine playback).
  private _replacedInstruments = new Set<number>();

  // Reference to the active WASM engine that supports setMuteMask().
  // Set during startNativeEngines(), cleared on loadSong().
  // Used by updateWasmMuteMask() to mute channels playing replaced instruments.
  private _activeWasmEngine: { setMuteMask(mask: number): void } | null = null;

  // Tick-level effect processor for synth instruments in hybrid mode.
  // Created when libopenmpt starts and replaced instruments exist.
  /** Per-tick Furnace cell effects (arpeggio) of the chip channels of a hybrid song. */
  private furnaceTick = new FurnaceTickEffects();
  /** The SNES echo filter as the song has set it, so a 38xx blend starts from the real taps. */
  private snesFir = new SnesFirBlender(SNES_FIR_PRESETS[0].taps);
  /** Song channel -> instrument id for every channel routeRowToChip has seen. */
  private furnaceTickChannels = new Map<number, number>();
  private _synthEffectProcessor: import('./replayer/SynthEffectProcessor').SynthEffectProcessor | null = null;

  // SonicArranger dynamic track length (effect 0x9): overrides pattern length
  // Reset to 0 on each pattern advance; 0 = use normal pattern length
  private _saTrackLen = 0;

  // Generation counter for play() to detect stale async continuations.
  // Incremented at the start of every play() call; checked after each await.
  // If the value changed (another play/stop happened while awaiting), the stale
  // continuation aborts to prevent ghost schedulers or dead-engine playback.
  private _playGeneration = 0;

  // WASM sequencer bypass (Furnace formats): when true, the WASM sequencer in
  // the AudioWorklet drives all tick processing and chip dispatch directly.
  // The TS scheduler does NOT run; position updates come from worklet messages.
  private useWasmSequencer = false;
  private _seqPositionUnsub: (() => void) | null = null;
  /** Native data derived at Play for a composed Neo Geo song; set only while that play lasts. */
  private _derivedNeoGeo: DerivedFurnaceNative | null = null;
  /** Chip voices on the C++ sequencer beside a libopenmpt module: libopenmpt's rows are its clock. */
  private _extClockChip: {
    ids: ReadonlySet<number>;
    engine: import('@engine/furnace-dispatch/FurnaceDispatchEngine').FurnaceDispatchEngine;
    cleanup: () => void;
  } | null = null;
  /** What the running sequencer was loaded from (composedNeoGeoLiveSync.ts); null when no derived song plays. */
  private _derivedState: DerivedPlayState | null = null;
  private _derivedWatchUnsubs: Array<() => void> = [];
  private _derivedSyncChain: Promise<void> = Promise.resolve();

  // libopenmpt playback: when active, audio comes from the libopenmpt worklet
  // and TrackerReplayer only forwards position updates to the UI.
  private useLibopenmptPlayback = false;
  // Synchronous cleanup for libopenmpt engine — nulls callbacks and stops the
  // worklet without a deferred import. Set during play(), called during stop().
  private _libopenmptCleanup: (() => void) | null = null;
  /** The module bytes the registered libopenmpt isolation engine plays (registerLoadedSongEngine). */
  private _isolationTune: ArrayBuffer | null = null;

  // AdPlug streaming player: when active, audio comes from AdPlug WASM worklet.
  // Set when an OPL3-only song has extracted patterns + streaming player loaded.
  private useAdPlugStreaming = false;
  private _adplugPositionUnsub: (() => void) | null = null;

  // Per-deck channel mute mask (DJ mode only)
  // Bit N = 1 means channel N is ENABLED, 0 means MUTED.
  // Kept separate from ToneEngine's global mute states so each deck is independent.
  private channelMuteMask = 0xFFFF;   // All 16 channels enabled by default

  // External playback engines for formats that don't use standard tracker playback
  private c64SidEngine: C64SIDEngine | null = null;
  /** The SID seek still on its way: the rows wait for the sound. */
  private sidSeek: Promise<void> | null = null;
  private sf2Engine: SF2Engine | null = null;
  private hivelyEngine: import('./hively/HivelyEngine').HivelyEngine | null = null;
  private _hvlPositionUnsub: (() => void) | null = null;
  private _mlPositionUnsub: (() => void) | null = null;
  private _klysPositionUnsub: (() => void) | null = null;
  private _scPositionUnsub: (() => void) | null = null;
  /** Per channel, the synth notes a SunVox MultiSynth passed on and nothing has ended yet. */
  private _sunvoxRouted = new Map<number, { config: InstrumentConfig; note: string }[]>();
  /** SunVox plays the song and its reported line drives the playhead. */
  private _sunvoxClock: { engine: import('./sunvox/SunVoxEngine').SunVoxEngine; unsubscribe: () => void } | null = null;
  // Composite UADE cleanup returned by UADEEngine.subscribeToCoordinator;
  // unwinds position subscription + Paula log polling + deferred pattern
  // reconstruction + TFMX channel subscription in one call.
  private _uadePositionUnsub: (() => void) | null = null;
  // Furnace cmd log subscription rolled into _seqPositionUnsub (4.6)
  // Capture sync interval moved to coordinator.startCaptureSync/stopCaptureSync
  // TFMX channel subscription moved into UADEEngine composite cleanup (4.5)

  /** Get the active C64 SID engine (for subsong switching etc.) */
  public getC64SIDEngine(): C64SIDEngine | null {
    return this.c64SidEngine;
  }

  /** Get the active SF2 engine (for live editing with memory patching) */
  public getSF2Engine(): SF2Engine | null {
    return this.sf2Engine;
  }

  // Stereo separation (0-100): controls how wide the stereo image is.
  // 100 = full Amiga hard-pan (LRRL), 0 = mono, 20 = pt2-clone default for MOD.
  // Based on per-channel pan narrowing: actual_pan = basePan * (separation / 100)
  // Reference: pt2-clone (8bitbubsy), MilkyTracker, Schism Tracker
  private stereoSeparation = 100;

  // Track native engines (UADE/Hively) rerouted to separation chain (for cleanup on song change)
  private routedNativeEngines: Set<string> = new Set();

  // Whether the replayer is muted (DJ mode visuals-only)
  private _muted = false;

  /**
   * Optional callback set by DeckEngine to handle DJ scratch effect commands (Xnn).
   * High nibble 0: scratch pattern (0=stop, 1=Baby, 2=Trans, 3=Flare, 4=Hydro, 5=Crab, 6=Orbit)
   * High nibble 1: fader LFO (0=off, 1=¼, 2=⅛, 3=⅟₁₆, 4=⅟₃₂)
   */
  onScratchEffect?: (param: number) => void;

  constructor(outputNode?: Tone.ToneAudioNode) {
    // Connect to provided output node (for DJ decks) or default to
    // ToneEngine's nativeInput (tracker view): masterInput behind the delay
    // that keeps native engines in time with the pitch-shifted synth bus.
    this.masterGain = new Tone.Gain(1);
    this.separationNode = new StereoSeparationNode();
    // Chain: masterGain → separationNode → destination
    this.masterGain.connect(this.separationNode.inputTone);
    if (outputNode) {
      this.separationNode.outputTone.connect(outputNode);
      this.isDJDeck = true;
    } else {
      try {
        const engine = getToneEngine();
        this.separationNode.outputTone.connect(engine.nativeInput);
      } catch (err) {
        // AudioContext mismatch during view transitions — defer connection
        // until the shared context is ready
        console.warn('[TrackerReplayer] Deferred audio connection — context not ready:', (err as Error).message);
        setTimeout(() => {
          try {
            const engine = getToneEngine();
            this.separationNode.outputTone.connect(engine.nativeInput);
          } catch { /* will reconnect on next song load */ }
        }, 500);
      }
    }
  }

  // ==========================================================================
  // DJ MODE METHODS
  // ==========================================================================

  /** Get the master gain node for external routing (DJ mixer, etc.) */
  getMasterGain(): Tone.Gain {
    return this.masterGain;
  }

  /** Mute/unmute all audio from this replayer (including native engines). */
  setMuted(mute: boolean): void {
    this._muted = mute;
    this.masterGain.gain.value = mute ? 0 : 1;
  }

  /** Get the stereo separation node's input for routing external native audio sources.
   *  UADE/Hively outputs connect here so stereo separation applies to their pre-mixed output. */
  getSeparationInput(): Tone.Gain {
    return this.separationNode.inputTone;
  }

  /** Get the full merged output of the tracker (after stereo separation).
   *  ALL tracker audio — internal sequencer AND native WASM engines (libopenmpt, UADE, etc.)
   *  — converges here before reaching ToneEngine.masterInput.
   *  Use this to mute/unmute the entire tracker output without needing per-engine calls. */
  getFullOutput(): Tone.Gain {
    return this.separationNode.outputTone;
  }

  /** Get current song position */
  getSongPos(): number { return this.songPos; }

  /** Get current pattern row position */
  getPattPos(): number { return this.pattPos; }

  /** Guard flag: when true, usePatternPlayback should not stop/restart the replayer.
   *  Set by forcePosition, cleared after one React render cycle. */
  public skipNextReload = false;
  private static readonly SKIP_RELOAD_WINDOW_MS = 500;
  private _skipReloadTimer: ReturnType<typeof setTimeout> | null = null;

  /** One-shot request: force the next usePatternPlayback effect run to RELOAD the
   *  song even during natural playback. Used for live Play Song <-> Play Pattern
   *  mode switches, where the loop set must be rebuilt without stopping (no brake).
   *  Consumed (reset to false) by the effect on the next run. */
  public forceReloadOnce = false;

  /** Track whether play() has completed at least once (audio infra is set up). */
  private _hasPlayedOnce = false;

  /** Force position reset — sets internal replayer state and resyncs scheduler.
   *  If the replayer was previously playing (warm restart), restarts immediately
   *  bypassing the slow React effect → async play() chain.
   *  Cold start (first play) must go through the normal path for full audio init. */
  forcePosition(songPos: number, pattPos: number): void {
    // A playing SID may refuse: then the rows stay with it.
    const sidPlays = this.playing && !!this.c64SidEngine;
    if (!sidPlays) {
      this.songPos = songPos;
      this.pattPos = pattPos;
      this.currentTick = 0;
      this.resyncTimelineForJump();
    }
    // Tell usePatternPlayback to skip the stop/restart cycle THIS seek causes. The flag is
    // only meant for the effect run that follows within one render cycle; a seek while
    // playing may cause no run at all, and a leftover flag would swallow a later Stop or
    // skip a needed reload. Expire it so it cannot outlive that cycle.
    this.skipNextReload = true;
    if (this._skipReloadTimer) clearTimeout(this._skipReloadTimer);
    this._skipReloadTimer = setTimeout(() => {
      this._skipReloadTimer = null;
      this.skipNextReload = false;
    }, TrackerReplayer.SKIP_RELOAD_WINDOW_MS);

    // SunVox owns the clock: move the player itself, or start it. The scheduler below would run without it.
    // A SID plays its own tune too.
    if (sidPlays || (this._sunvoxClock && this.playing)) {
      this.seekTo(songPos, pattPos);
      return;
    }
    if (!this.playing && this._hasPlayedOnce && this.sunvoxLine() !== undefined) {
      void this.play();
      const store = useTransportStore.getState();
      if (!store.isPlaying) store.play();
      return;
    }

    // Forward to libopenmpt synchronously if active (zero-latency seek)
    if (this.useLibopenmptPlayback) {
      const Mpt = getLibopenmptSync();
      if (Mpt?.hasInstance()) {
        Mpt.getInstance().seekTo(songPos, pattPos);
      }
      this._synthEffectProcessor?.reset();
    }

    // Warm restart: audio infra already set up from a previous play().
    // Restart directly — no React effect cycle needed.
    if (!this.playing && this.song && this._hasPlayedOnce) {
      this.playing = true;
      // Restore _suppressNotes for WASM-backed formats so ToneEngine doesn't
      // play samples in parallel with the WASM engine (causes flanger/doubling).
      this._suppressNotes = this.useLibopenmptPlayback || this.coordinator.hasActiveDispatch;
      this.clearStateQueue();
      this.coordinator.stateRing.clearLastDequeued();
      // Restart libopenmpt if this is a libopenmpt-backed format
      if (this.useLibopenmptPlayback) {
        const Mpt2 = getLibopenmptSync();
        if (Mpt2?.hasInstance()) {
          const mptEngine = Mpt2.getInstance();
          if (!this._muted) {
            mptEngine.play();
            if (songPos > 0 || pattPos > 0) {
              mptEngine.seekTo(songPos, pattPos);
            }
          }
        }
      }
      this.startScheduler();
      // Ensure store reflects playing state
      const store = useTransportStore.getState();
      if (!store.isPlaying) store.play();
    } else if (!this.playing && this.song) {
      // Cold start — let the normal React effect → play() handle full init.
      // Don't skip the reload since we need the effect to run.
      this.skipNextReload = false;
      const store = useTransportStore.getState();
      if (!store.isPlaying) store.play();
    }
  }

  /** The SunVox line at the current position; undefined when SunVox does not play this song by line. */
  private sunvoxLine(): number | undefined {
    return this.song ? sunVoxPositionToLine(this.songPos, this.pattPos, this.song) : undefined;
  }

  /** Tell a playing SunVox the Play Pattern loop, in song lines (none = the whole song). */
  private sendSunvoxLoop(): void {
    if (!this._sunvoxClock || !this.song) return;
    const { songPositions, patterns } = this.song;
    const start = this.patternLoopActive ? sunVoxPositionToLine(this.patternLoopStartPos, 0, this.song) : undefined;
    const last = patterns[songPositions[this.patternLoopEndPos]];
    this._sunvoxClock.engine.setLineLoop(start === undefined || last?.sunvoxStartLine === undefined ? null
      : { start, end: last.sunvoxStartLine + last.length });
  }

  /** Get total song positions */
  getTotalPositions(): number { return this.song?.songLength ?? 0; }

  /** Get loaded song data */
  getSong(): TrackerSong | null { return this.song; }

  /**
   * Let go of the song after stop(), when the song leaves (songLifecycle.unloadSong).
   * The next song reaches the replayer only at play, so a song kept here routed
   * grid edits of the new song to the old song's engine.
   */
  releaseSong(): void {
    this.song = null;
    // An in-flight play() reads this.song after its awaits: the song leaving ends that play.
    this._playGeneration++;
  }

  /** Update a single instrument in the replayer's cached instrument map.
   *  Called when the user replaces/edits an instrument while a song is loaded. */
  updateInstrument(config: InstrumentConfig): void {
    this.instrumentMap.set(config.id, config);
    // The song's list too, as a new array: it may be the store's own, which is frozen.
    if (this.song) this.song.instruments = this.song.instruments.map(i => (i.id === config.id ? config : i));
  }

  /** Whether a WASM engine handles playback (forcePosition is meaningless) */
  get isSuppressNotes(): boolean { return this._suppressNotes; }

  /** Jump to a specific position while playing */
  /**
   * Seek to a time in the song, in milliseconds. The one time-seek of the tracker replayer: the time is
   * converted to (songPos, row) from the song's own speed/tempo timing, then seekTo moves there (libopenmpt
   * included, which has no seconds seek in its worklet bridge). Returns the position seeked to, null without a song.
   */
  seekToMs(ms: number): { songPos: number; pattPos: number } | null {
    if (!this.song) return null;
    const at = songStateAtMs(this.song, ms, this.flow);
    this.seekTo(at.songPos, at.pattPos);
    // The walk passed every Fxx before the target row: take the speed and tempo in force there, not the ones the
    // replayer held where it was (the start of the song for a link). The transport BPM is synced back each tick.
    this.speed = at.speed;
    this.bpm = at.bpm;
    this.putTransportSpeed(at.speed);
    this.putTransportBPM(at.bpm);
    return { songPos: at.songPos, pattPos: at.pattPos };
  }

  jumpToPosition(songPos: number, pattPos: number = 0): void {
    this.seekTo(songPos, pattPos);
  }

  /** Temporary BPM offset for DJ nudge — auto-resets after tickCount ticks */
  setNudge(offset: number, tickCount: number = 8): void {
    this.nudgeOffset = offset;
    this.nudgeTicksRemaining = tickCount;
  }

  /** Get length of the pattern at the current song position */
  getCurrentPatternLength(): number {
    if (!this.song) return 64;
    const patternNum = this.song.songPositions[this.songPos];
    if (this.accessor.getMode() !== 'classic') {
      return this.accessor.getPatternLength(this.songPos);
    }
    return this.song.patterns[patternNum]?.length ?? 64;
  }

  /** Get effective pattern length considering Dxx (pattern break) effects.
   *  Scans all channels for the earliest Dxx in the current pattern. */
  getEffectivePatternLength(): number {
    const nominal = this.getCurrentPatternLength();
    if (!this.song) return nominal;
    const patternNum = this.song.songPositions[this.songPos];
    const pattern = this.song.patterns[patternNum];
    if (!pattern) return nominal;

    const channels = pattern.channels;
    if (!channels || channels.length === 0) return nominal;

    let earliest = nominal;
    for (let row = 0; row < nominal && row < earliest; row++) {
      for (let ch = 0; ch < channels.length; ch++) {
        const cell = channels[ch]?.rows?.[row];
        if (!cell) continue;
        // The primary column (effTyp, or the legacy string) and the extra ones, read as the format's own numbers.
        const effects = [
          [cell.effTyp ?? (cell.effect ? parseInt(cell.effect[0], 16) : 0), cell.eff],
          [cell.effTyp2, cell.eff2], [cell.effTyp3, cell.eff3], [cell.effTyp4, cell.eff4], [cell.effTyp5, cell.eff5],
          [cell.effTyp6, cell.eff6], [cell.effTyp7, cell.eff7], [cell.effTyp8, cell.eff8],
        ];
        if (effects.some(([typ, param]) => flowEffect(this.flow, typ ?? 0, param ?? 0)[0] === 0xD)) {
          earliest = Math.min(earliest, row);
          break;
        }
      }
    }
    return earliest;
  }

  /** Set line-level loop (quantized to rows within current pattern) */
  setLineLoop(startRow: number, size: number): void {
    const patLen = this.getEffectivePatternLength();
    // Clamp start and end to valid pattern rows
    const clampedStart = Math.max(0, Math.min(startRow, patLen - 1));
    let clampedEnd = clampedStart + size - 1;
    if (clampedEnd >= patLen) {
      clampedEnd = patLen - 1;
    }
    // Ensure at least 1 row in the loop
    if (clampedEnd < clampedStart) clampedEnd = clampedStart;

    this.lineLoopStart = clampedStart;
    this.lineLoopEnd = clampedEnd;
    this.lineLoopActive = true;
    // Save ghost position for slip mode
    if (this.slipEnabled) {
      this.slipSongPos = this.songPos;
      this.slipPattPos = this.pattPos;
    }
  }

  /** Clear line loop */
  clearLineLoop(): void {
    this.lineLoopActive = false;
    this.lineLoopStart = -1;
    this.lineLoopEnd = -1;
    // If slip mode, jump to ghost position
    if (this.slipEnabled) {
      this.seekTo(this.slipSongPos, this.slipPattPos);
    }
  }

  /** Set pattern-level loop (loop between song positions) */
  setPatternLoop(startPos: number, endPos: number): void {
    this.patternLoopStartPos = startPos;
    this.patternLoopEndPos = endPos;
    this.patternLoopActive = true;
    if (this.song?.davidWhittakerClock && DavidWhittakerEngine.hasInstance()) {
      DavidWhittakerEngine.getInstance().setPatternLoop({ start: startPos, end: endPos });   // the worklet wraps on the render position (its reports never reach enforcePatternLoopOnEngine)
    }
    if (this.useLibopenmptPlayback) getLibopenmptSync()?.getInstance().setPatternLoop({ start: startPos, end: endPos });   // the worklet wraps on the sample; enforcePatternLoopOnEngine only catches what it missed
    this.sendSunvoxLoop();
    setNativePatternLoop({ start: startPos, end: endPos }, this.song ?? undefined);   // registry WASM replayers (FC, MusicLine, Nuade) loop inside the replayer
    if (this.slipEnabled) {
      this.slipSongPos = this.songPos;
      this.slipPattPos = this.pattPos;
    }
  }

  /**
   * Keep a self-sequencing engine inside the Play Pattern loop.
   *
   * The TS scheduler honours `patternLoopStartPos/EndPos` itself, but engines
   * that drive their own sequencer (libopenmpt and friends) do not — they walk
   * the module's real order and just report where they are. Seek them back
   * when they leave the range. The seek comes blocks late, so libopenmpt and
   * SunVox wrap in their worklets and this only catches a loop change the worklet missed.
   *
   * Only engines that can actually be seeked qualify. For the rest this returns
   * false and playback simply carries on through the song: the displayed
   * pattern then still matches what is audible, which is the lesser of the two
   * wrongs. Making Play Pattern loop for those needs per-engine work.
   *
   * @returns true when the engine was seeked and this position should be dropped.
   */
  private enforcePatternLoopOnEngine(position: number): boolean {
    if (!this.useLibopenmptPlayback && !this._sunvoxClock) return false;
    if (!shouldSeekBackToLoop(
      position, this.patternLoopActive, this.patternLoopStartPos, this.patternLoopEndPos,
    )) return false;
    this.seekTo(this.patternLoopStartPos, 0);
    return true;
  }

  /** Arm (cue getter) or disarm (null) "at pattern end go to the cue pattern". */
  setSlipRestart(getCuePos: (() => number) | null): void {
    this.slipRestartCue = getCuePos;
  }

  /** Play Pattern (or a DJ pattern loop) is holding playback inside a song-position range. */
  isPatternLoopActive(): boolean {
    return this.patternLoopActive;
  }

  /** Clear pattern loop */
  clearPatternLoop(): void {
    // No-op when no loop is set. Callers clear unconditionally on every
    // song-mode start; without this guard that would fire the slip-mode
    // seekTo below and yank playback back to the ghost position.
    if (!this.patternLoopActive) return;
    this.patternLoopActive = false;
    if (DavidWhittakerEngine.hasInstance()) DavidWhittakerEngine.getInstance().setPatternLoop(null);
    if (this.useLibopenmptPlayback) getLibopenmptSync()?.getInstance().setPatternLoop(null);
    this.sendSunvoxLoop();
    setNativePatternLoop(null);
    this.patternLoopStartPos = -1;
    this.patternLoopEndPos = -1;
    if (this.slipEnabled) {
      this.seekTo(this.slipSongPos, this.slipPattPos);
    }
  }

  /** Enable/disable slip mode */
  setSlipEnabled(enabled: boolean): void {
    this.slipEnabled = enabled;
    if (enabled) {
      this.slipSongPos = this.songPos;
      this.slipPattPos = this.pattPos;
    }
  }

  /** Get slip (ghost) position state */
  getSlipState(): { enabled: boolean; songPos: number; pattPos: number } {
    return {
      enabled: this.slipEnabled,
      songPos: this.slipSongPos,
      pattPos: this.slipPattPos,
    };
  }

  /**
   * Suppress note/effect processing while still advancing the sequencer.
   * Used during DJ scratch patterns so the pattern view follows the scratch
   * without triggering new note events.
   */
  setSuppressNotes(suppress: boolean): void {
    this._suppressNotes = suppress;
  }

  /** Mark an instrument as replaced — its notes will be fired via ToneEngine
   *  even when libopenmpt handles overall playback (_suppressNotes = true). */
  markInstrumentReplaced(instrumentId: number): void {
    this._replacedInstruments.add(instrumentId);
    this.silenceReplacedSamples();
  }

  /** Unmark an instrument as replaced (revert to libopenmpt playback). */
  unmarkInstrumentReplaced(instrumentId: number): void {
    this._replacedInstruments.delete(instrumentId);
    this.silenceReplacedSamples();
  }

  /** A type changed while libopenmpt plays: silence the sample a synth took over, bring back the one it gave up. */
  private silenceReplacedSamples(): void {
    if (this.useLibopenmptPlayback) getLibopenmptSync()?.getInstance().setSilentInstruments(this.silentSampleIds());
  }

  /** The replaced instruments, whose samples libopenmpt leaves silent. A deck's set comes from the tracker's instruments, so there only ids its own song replaced too count. */
  private silentSampleIds(): number[] {
    return this.replacedInstrumentIds.filter((id) => {
      const own = this.instrumentMap.get(id);
      return !this.isDJDeck || (!!own && isReplacedInstrument(own, false));
    });
  }

  /** Whether any instruments are replaced with synths. */
  get hasReplacedInstruments(): boolean {
    return this._replacedInstruments.size > 0;
  }

  /** Get the list of replaced instrument IDs (for DBX persistence). */
  get replacedInstrumentIds(): number[] {
    return Array.from(this._replacedInstruments);
  }

  /** Restore replaced instruments from saved state (DBX load). */
  restoreReplacedInstruments(ids: number[]): void {
    this._replacedInstruments.clear();
    for (const id of ids) this._replacedInstruments.add(id);
  }

  /** Set the active WASM engine for dynamic mute mask updates.
   *  Called from startNativeEngines() when a WASM engine starts. */
  setActiveWasmEngine(engine: { setMuteMask(mask: number): void } | null): void {
    this._activeWasmEngine = engine;
  }

  /**
   * The row's pan and send columns, when the row is heard. A clock that runs ahead waits for its row; once a registry
   * engine reports its own rows, those (publishEngineRow) are the clock and the scheduler's are not.
   */
  private followMixColumns(time?: number): void {
    if (this.isDJDeck || !this.song || !patternMixFollower.needed()) return;
    const { songPositions } = this.song;
    const { songPos, pattPos } = this;
    const gen = this._playGeneration;
    const follow = (): void => {
      if (gen !== this._playGeneration || !this.playing || (this._engineRowMeters && this._lastEngineMeterRow >= 0)) return;
      patternMixFollower.follow(songPositions, songPos, pattPos);
    };
    const ahead = time === undefined ? 0 : time - Tone.getContext().rawContext.currentTime;
    if (ahead > 0.005) setTimeout(follow, ahead * 1000);
    else follow();
  }

  /**
   * Drive the automation player for the current row. Called from
   * coordinator.dispatchEnginePosition for WASM-backed formats so curve
   * automation applies at row boundaries without the TS scheduler running.
   * Sub-row interpolation only happens via processTick (non-WASM path).
   */
  private applyAutomationForRow(timing?: { time: number; duration: number }): void {
    if (!this.song) return;
    this.followMixColumns(timing?.time);
    const ap = getAutomationPlayer();
    const curPattern = this.song.patterns[this.song.songPositions[this.songPos]];
    if (!curPattern) return;
    ap.setPattern(curPattern);
    ap.setAutomationData(useAutomationStore.getState().buildAutomationData());
    const { patternOrder, currentPositionIndex } = useTrackerStore.getState();
    const songRow = playingSongRow(
      { order: this.song.songPositions, position: this.songPos, row: this.pattPos },
      { order: patternOrder, loopPosition: currentPositionIndex, patterns: this.song.patterns },
    );
    ap.processPatternRow(this.pattPos, timing, songRow);
    if (!this.isDJDeck) {
      playPadLanes(curPattern.id, this.pattPos, songRow, timing ? timing.time - Tone.getContext().rawContext.currentTime : 0);
    }
  }

  /**
   * Read the current row's pattern data and fire per-channel VU meters.
   * Used by WASM-backed formats (libopenmpt, Hively, MusicLine, UADE,
   * JamCracker, FC, Klystrack, etc.) where the TS scheduler doesn't run
   * but the meters still need to animate. Wired into
   * coordinator.context.triggerVUMeters via syncCoordinatorContext().
   *
   * For non-suppressNotes formats the meters fire naturally from
   * triggerNote() inside processRow — this method is a no-op there.
   */
  /** The meter level a row's note shows when nothing plays it through triggerNote: the level it starts at. */
  private rowMeterLevel(row: TrackerCell): number {
    const instrumentVolume = this.instrumentMap.get(row.instrument)?.metadata?.modPlayback?.defaultVolume;
    return noteStartLevel(row, useFormatStore.getState().editorMode, instrumentVolume);
  }

  /** `channelRows`: each column's own row to fire (undefined: that column fires nothing); without it every column reads `pattPos`. */
  private triggerVUMetersForRow(time: number, songPos = this.songPos, pattPos = this.pattPos, channelRows?: readonly (number | undefined)[]): void {
    if (!this._suppressNotes || !this.song) return;
    // Read pattern data live from the tracker store so user edits are visible
    const storePatterns = useTrackerStore.getState().patterns;
    const patternNum = this.song.songPositions[songPos];
    const livePattern = storePatterns[patternNum];
    if (!livePattern) return;
    for (let ch = 0; ch < Math.min(this.channels.length, livePattern.channels.length); ch++) {
      const at = channelRows ? channelRows[ch] : pattPos;
      const row = at === undefined ? undefined : livePattern.channels[ch]?.rows[at];
      if (row && isPitchedNote(row.note)) this.scheduleChannelMeter(ch, this.rowMeterLevel(row), time);
    }
  }

  /**
   * A registry engine that reports its own position (reportEnginePosition: nuade, EaglePlayer, Ron Klaren, TFMX, ...)
   * plays while the TS scheduler runs on its own clock. The playhead follows the engine, so the meters do too: each
   * row the engine reports flashes its notes once, processTick's scheduler rows stay silent, and the engine's level
   * jumps feed the level only (VU-ON-ENGINE-ROWS: terramex.bds flashed scheduler rows and level jumps besides the notes).
   */
  private driveMetersFromEngineRows(on: boolean): void {
    this._engineRowMeters = on;
    this._lastEngineMeterPos = -1;
    this._lastEngineMeterRow = -1;
    this._lastEngineMeterRows = [];
    setRowsCarryNotes(on);
    setEngineRowListener(on ? (row, songPos, channelRows) => this.engineRowReported(row, songPos ?? this.songPos, channelRows) : null);
    setEngineTempoListener(on ? (speed, bpm) => this.engineTempoReported(speed, bpm) : null);
  }

  /** The engine's own tempo command: the transport shows it, and settleStartTempo puts the song's start tempo back on stop. */
  private engineTempoReported(speed: number, bpm: number): void {
    if (!this.playing || this.isDJDeck || (speed === this.speed && bpm === this.bpm)) return;
    this.speed = speed;
    this.bpm = bpm;
    this.putTransportSpeed(speed);
    this.putTransportBPM(bpm);
  }

  /** One engine position report: the row's notes flash when the engine reaches a row it was not on. */
  private engineRowReported(row: number, songPos: number, channelRows?: readonly number[]): void {
    if (!this.playing || this.coordinator.hasActiveDispatch) return;
    if (channelRows) {
      // Each column has its own rows (TFMX: a column's row n is not the playhead's row n): a column fires the note of
      // its own row, when it reaches that row. One shared row index read the wrong cell in every other column.
      const samePos = songPos === this._lastEngineMeterPos;
      const reached = channelRows.map((r, ch) => {
        const own = Math.floor(r);
        return samePos && own === this._lastEngineMeterRows[ch] ? undefined : own;
      });
      this.publishEngineRow(row, songPos);
      this._lastEngineMeterPos = songPos;
      this._lastEngineMeterRow = row;
      this._lastEngineMeterRows = channelRows.map((r) => Math.floor(r));
      if (reached.some((r) => r !== undefined)) this.triggerVUMetersForRow(Tone.getContext().rawContext.currentTime, songPos, row, reached);
      return;
    }
    if (row === this._lastEngineMeterRow && songPos === this._lastEngineMeterPos) return;
    this.publishEngineRow(row, songPos);
    this._lastEngineMeterRow = row;
    this._lastEngineMeterPos = songPos;
    // The report arrives as the engine plays the row, and the playhead shows it then: flash now (Tone.now() adds lookahead).
    this.triggerVUMetersForRow(Tone.getContext().rawContext.currentTime, songPos, row);
  }

  /** The row a registry engine reached goes to onRowChange (transport row, pattern, position), once per row. */
  private publishEngineRow(row: number, songPos: number): void {
    if (!this.song || (row === this._lastEngineMeterRow && songPos === this._lastEngineMeterPos)) return;
    // Play Pattern loads a one-entry order: an engine position past it keeps the scheduler's.
    const pos = songPos < this.song.songPositions.length ? songPos : this.songPos;
    this.onRowChange?.(row, this.song.songPositions[pos] ?? 0, pos);
    const audioTime = Tone.getContext().rawContext.currentTime;
    this.onRowAudio?.(row, audioTime);
    this.onRowStart?.({ row, position: pos, audioTime, durationSec: (2.5 / this.bpm) * this.speed, onAudioClock: false });
    if (!this.isDJDeck) patternMixFollower.follow(this.song.songPositions, pos, row);
  }

  /**
   * The TS scheduler's row goes to onRowChange unless a registry engine has reported its own since play(). The scheduler
   * runs ahead on the song's nominal tempo, so the transport row stood 1-2 rows before the sound (pacland.jb tune 3).
   */
  private publishSchedulerRow(row: number, pattern: number, songPos: number): void {
    if (this._engineRowMeters && this._lastEngineMeterRow >= 0) return;
    this.onRowChange?.(row, pattern, songPos);
  }

  /**
   * Replay the `Xnn` scratch effect (effTyp 0x21) of the row at `time` through onScratchEffect,
   * on every effect column. The DJ deck wires it to its pattern player, the tracker view to
   * TrackerScratchController (SCR-TRACKER P11.1). In an XM-period song X1x/X2x are FT2 extra fine
   * portamento, so only X0n scratches there.
   */
  private fireScratchEffectsForRow(time: number): void {
    const fire = this.onScratchEffect;
    if (!fire || !this.song) return;
    const patternNum = this.song.songPositions[this.songPos];
    // The tracker view plays live store edits; a DJ deck plays its own loaded song.
    const pattern = instance === this ? useTrackerStore.getState().patterns[patternNum] : this.song.patterns[patternNum];
    if (!pattern) return;
    for (const channel of pattern.channels) {
      const row = channel?.rows[this.pattPos];
      if (!row) continue;
      for (const [eTyp, eVal] of [
        [row.effTyp, row.eff], [row.effTyp2, row.eff2], [row.effTyp3, row.eff3], [row.effTyp4, row.eff4],
        [row.effTyp5, row.eff5], [row.effTyp6, row.eff6], [row.effTyp7, row.eff7], [row.effTyp8, row.eff8],
      ]) {
        if (eTyp !== 0x21 || eVal === undefined) continue;
        if (!isTrackerScratchCommand(eVal, this.useXMPeriods)) continue;
        // shortcut: fires on the draw frame nearest the row (~16 ms), schedule gestures at audio time if that is heard late.
        Tone.getDraw().schedule(() => fire(eVal), time);
      }
    }
  }

  /**
   * Flash channel `ch`'s VU meter at `level` when the audio clock reaches `time`. Each call carries its own level: the
   * replayer schedules rows ahead, so a shared per-channel slot would be overwritten by a later row (or by a second
   * writer for the same note) before the frame that reads it.
   */
  private scheduleChannelMeter(ch: number, level: number, time: number): void {
    const engine = getToneEngine();
    Tone.getDraw().schedule(() => engine.triggerChannelMeter(ch, level), time);
  }

  /** Compute and apply a mute mask to the active WASM engine.
   *  Channels playing replaced instruments are muted in the WASM engine
   *  so ToneEngine can play the synth replacements without doubling. */
  updateWasmMuteMask(): void {
    if (!this._activeWasmEngine || !this.song) return;
    let mask = 0xFFFFFFFF; // all channels active
    for (let ch = 0; ch < this.channels.length; ch++) {
      const raw = this.channels[ch].instrument;
      const chanInst = typeof raw === 'number' ? raw
        : raw != null && typeof raw === 'object' && 'id' in raw ? (raw as { id: number }).id
        : 0;
      if (chanInst && this._replacedInstruments.has(chanInst)) {
        mask &= ~(1 << ch); // mute this channel in WASM
      }
    }
    this._activeWasmEngine.setMuteMask(mask);
  }

  /**
   * Fire ToneEngine notes for replaced instruments on the current row.
   * Called from WASM engine position callbacks (libopenmpt, UADE, Hively, etc.)
   * so the WASM engine drives timing — no parallel TS scheduler needed.
   *
   * @param time  Audio-accurate timestamp for note scheduling
   */
  private fireHybridNotesForRow(time: number): void {
    if (!this.song || this._replacedInstruments.size === 0) return;

    // The chip sequencer has no clock of its own beside libopenmpt: name the row it plays at `time`.
    // shortcut: tick rate BPM*2/5 is the classic tempo mode, read the module's tick length when a
    // modern-tempo module carries chip voices.
    const extChip = this._extClockChip;
    extChip?.engine.seqExtRow(this.songPos, this.pattPos, this.speed, this.bpm * 2 / 5, time);

    // Read LIVE pattern data from the tracker store (user edits go here)
    const storePatterns = useTrackerStore.getState().patterns;
    const patternNum = this.song.songPositions[this.songPos];
    const livePattern = storePatterns[patternNum];
    if (!livePattern) return;

    for (let ch = 0; ch < Math.min(this.channels.length, livePattern.channels.length); ch++) {
      const channel = this.channels[ch];
      const row = livePattern.channels[ch]?.rows[this.pattPos];
      if (!row) continue;

      // Determine instrument ID: row's explicit instrument or channel's current
      const chanInst = typeof channel.instrument === 'number' ? channel.instrument
        : channel.instrument != null && typeof channel.instrument === 'object' && 'id' in channel.instrument
          ? (channel.instrument as { id: number }).id : 0;
      const rowInst = row.instrument || 0;

      const sounding = channel.lastPlayedNoteName ? this.soundingInstrumentOf(channel) : null;
      const wasPlayingSynth = this._replacedInstruments.has(sounding?.id ?? chanInst);

      // A SunVox track sounds one note at a time: the next note or note-off ends what the last one started.
      const isSunVox = !!livePattern.channels[ch].channelMeta?.sunvoxSource;
      if (isSunVox && (row.note === 97 || (isPitchedNote(row.note) && rowInst))) this.releaseSunVoxRouted(ch, time);

      // Case 1: Row triggers a NON-replaced instrument → cut the synth, let libopenmpt play
      if (isPitchedNote(row.note) && rowInst && !this._replacedInstruments.has(rowInst)) {
        if (wasPlayingSynth) {
          try {
            if (sounding && channel.lastPlayedNoteName) getToneEngine().triggerNoteCut(sounding.id, channel.lastPlayedNoteName, time, sounding, ch);
          } catch { /* ToneEngine not ready */ }
          channel.lastPlayedNoteName = null;
          channel.instrument = null;
          channel.previousTieFlag = false;
        }
        if (isSunVox) this.playSunVoxRoutedNotes(ch, row, rowInst - 1, time);
        continue;
      }

      // Case 2: Note-off: release the note this channel played. A synth that releases by note name
      // (WobbleBass, PolySynth-based, Sampler) ignores a release of any other note.
      // A row held by a 303 tie goes to processHybridRow whatever it contains: only that row pass ends the hold.
      const held = channel.previousTieFlag === true;
      if (row.note === 97 && wasPlayingSynth && !held) {
        try {
          if (sounding && channel.lastPlayedNoteName) getToneEngine().triggerNoteRelease(sounding.id, channel.lastPlayedNoteName, time, sounding, ch);
        } catch { /* ToneEngine not ready */ }
        channel.lastPlayedNoteName = null;
        continue;
      }

      // Case 3: Replaced instrument note → fire via ToneEngine
      const instId = held ? chanInst : rowInst || chanInst;
      if (!instId || !this._replacedInstruments.has(instId)) continue;
      if (extChip?.ids.has(instId)) continue; // the C++ sequencer plays this voice

      // Effects and volume reach the chip on rows without a note too.
      this.routeRowToChip(ch, channel, row, instId, time);

      // Only fire on rows with actual notes — empty rows sustain current note
      if (!held && (row.note <= 0 || row.note >= 97)) continue;

      // Update channel instrument config from the instrumentMap
      const updatedInst = this.instrumentMap.get(instId);
      if (updatedInst) {
        channel.instrument = updatedInst;
      }

      // EDx Note Delay: suppress tick-0 trigger — SynthEffectProcessor fires at tick N
      if (hasEdNoteDelay(row)) { channel.keyPitch = tingRowPitch(row); continue; }

      // Fire the note — it sustains until the next note, note-off, or instrument switch.
      // No scheduled release. This matches tracker behavior: notes ring until explicitly stopped.
      this.processHybridRow(ch, channel, row, time);
    }

    // The TS tick handler does not step Furnace cell effects while an external engine drives the
    // rows (_suppressNotes), so the row's ticks are scheduled here, on the engine's own row time.
    this.stepFurnaceTicksForRow(time);
    for (let tick = 0; tick < this.speed; tick++) this.stepChipMacros(time + tick * 2.5 / this.bpm);

    // NOTE: We intentionally do NOT call updateWasmMuteMask() here.
    // Muting channels in libopenmpt prevents subsequent non-replaced instrument
    // notes from playing (the unmute arrives too late — the row already rendered
    // as silence). libopenmpt silences the sample of a replaced instrument by
    // instrument instead: LibopenmptEngine.setSilentInstruments.
  }

  /**
   * SunVox song: a note on a MultiSynth sounds on the modules behind it, so on every swapped synth among them. The
   * SunVox engine plays the modules that are not swapped.
   */
  private playSunVoxRoutedNotes(ch: number, row: TrackerCell, moduleId: number, time: number): void {
    if (this.isChannelMuted(ch)) return;
    const engine = getToneEngine();
    const voices: { config: InstrumentConfig; note: string }[] = [];
    for (const { moduleId: target, note, velocity } of sunVoxNotesThroughMultiSynth(moduleId, row.note, row.volume ?? 0)) {
      const config = [...this.instrumentMap.values()].find((i) =>
        i.sunvox?.isSong && i.sunvox.noteTargetModuleId === target && this._replacedInstruments.has(i.id));
      if (!config) continue;
      const midi = note + 11;
      const name = `${NOTE_NAMES_CLEAN[((midi % 12) + 12) % 12]}${Math.floor(midi / 12) - 1}`;
      // Past the first voice: note action 1 (continue), or this note would cut the voices of the same cell.
      engine.triggerNote(config.id, name, this.synthGateSeconds(config, false), time, velocity, config,
        false, false, ch, undefined, undefined, voices.length > 0 ? 1 : 0);
      if (voices.length === 0) this.scheduleChannelMeter(ch, velocity, time + 0.03);
      voices.push({ config, note: name });
    }
    if (voices.length > 0) this._sunvoxRouted.set(ch, voices);
  }

  private releaseSunVoxRouted(ch: number, time: number): void {
    for (const { config, note } of this._sunvoxRouted.get(ch) ?? []) {
      getToneEngine().triggerNoteRelease(config.id, note, time, config, ch);
    }
    this._sunvoxRouted.delete(ch);
  }

  /**
   * Send a row's effect columns and volume to the Furnace chip of a user-made song.
   *
   * ONE call point for both ways a row reaches a synth: processRowForSynths (the TS scheduler,
   * _suppressNotes false) and fireHybridNotesForRow (an external engine drives position,
   * _suppressNotes or hasActiveDispatch true). Those two never run for the same song at once, so
   * a row is routed once. A row without a note must reach the chip too, so both callers call this
   * before their note gate.
   *
   * An imported .fur song (song.furnaceNative) plays through its own WASM sequencer command
   * path, which already carries these effects; it never goes through here.
   * Note rows take Cxx and the volume column as the note velocity (processHybridRow), so only a
   * row without a note sends the level as a volume command.
   */
  private routeRowToChip(chIndex: number, ch: ChannelState, row: TrackerCell, instId: number, time?: number): void {
    if (this.song?.furnaceNative) return;
    const config = this.instrumentMap.get(instId);
    if (!config?.synthType?.startsWith('Furnace')) return;
    if (this.isChannelMuted(chIndex)) return;
    const engine = getToneEngine();
    // Arpeggio (0xy) is stepped per tick by furnaceTick (stepFurnaceTicks), as Furnace does it;
    // the router's HINT command for it is only an annotation a chip ignores.
    let arp: number | null = null;
    // Slides, portamento, vibrato, volume slide and tremolo are stepped per tick too (furnaceTick).
    const stepped: { effect: number; param: number }[] = [];
    const cellEffects = furnaceCellChipEffects(row);
    // 30xx-37xx with 38xx: the echo filter steps toward the written taps one row at a time (snesFirBlend.ts).
    const firSteps = isSnesInstrument(config)
      ? this.snesFir.row(String(time), cellEffects.map((e) => ({ cmd: e.effect, val: e.param })))
      : null;
    for (const e of cellEffects) {
      if (firSteps && (e.effect === SNES_FIR_BLEND_EFFECT || (e.effect >= SNES_FIR_TAP_EFFECT && e.effect < SNES_FIR_TAP_EFFECT + SNES_FIR_TAP_COUNT))) continue;
      if (e.effect === 0x00) { arp = e.param; continue; }
      if (TICK_STEPPED_EFFECTS.has(e.effect)) { stepped.push(e); continue; }
      if (e.effect === 0xE0) this.furnaceTick.setArpSpeed(e.param);
      engine.applyFurnaceCellEffect(config.id, chIndex, config, e.effect, e.param);
    }
    for (const [tap, v] of firSteps ?? []) engine.applyFurnaceChipCommand(config.id, chIndex, config, DivCmd.SNES_ECHO_FIR, tap, v & 255, time);
    // Furnace chip note: MIDI note - 12, as FurnaceDispatchSynth.triggerAttack sends it.
    const chipNote = isPitchedNote(row.note) ? dispatchNoteOfMidi(noteToMidi(xmNoteToNoteName(row.note))) : null;
    this.furnaceTickChannels.set(chIndex, config.id);
    const rowLevel = cellSetVolumeLevel(row) ?? decodeVolumeColumn(row.volume, useFormatStore.getState().editorMode);
    const chipVolMax = engine.furnaceChipVolumeMax(config.id, chIndex, config);
    const rowVolume = rowLevel === null ? null : engine.furnaceChipVolumeOfLevel(config.id, chIndex, config, rowLevel);
    for (const c of this.furnaceTick.beginRow(chIndex, chipNote, arp, stepped, chipVolMax, rowVolume)) {
      engine.applyFurnaceChipCommand(config.id, chIndex, config, c.cmd, c.val1, c.val2, time);
    }
    if (isPitchedNote(row.note)) return;
    if (rowLevel === null) return;
    ch.volume = Math.round(rowLevel * 64);
    engine.applyFurnaceCellVolume(config.id, chIndex, config, rowLevel);
  }

  /**
   * Lightweight row processor for hybrid synth note triggering.
   *
   * Called ONLY from fireHybridNotesForRow() for replaced-instrument channels.
   * Handles: note triggers, note-off, CXX volume, TB-303 slide/accent/mute/hammer,
   * SonicArranger WASM effects. Skips all tick-level effect initialization
   * (portamento targets, vibrato params, etc.) — those will be handled by
   * SynthEffectProcessor once it exists.
   */
  /** The instrument that plays the channel's last note, with its present settings. */
  private soundingInstrumentOf(ch: ChannelState): InstrumentConfig | null {
    const inst = ch.soundingInstrument ?? ch.instrument;
    return inst ? this.instrumentMap?.get(inst.id) ?? inst : null;
  }

  /**
   * A channel sounds one note: end the old one on the instrument that plays it, before `next` starts.
   * A raw note is a hard retrigger, as in FT2: the old note is cut so the new one starts from zero. A slide keeps
   * the old note and a hammer or tone portamento only releases it, but only on the same instrument: another
   * instrument cannot carry the note on, so the old one is always cut.
   * A synth whose attack restarts the channel voice (Furnace chips) gets the new attack alone: a note-off in the
   * same chip tick as the note-on cancels it on chips that latch keyOn/keyOff. Two instruments of one such type
   * share the chip voice of the channel.
   */
  private endPreviousNote(ch: ChannelState, chIndex: number, time: number, next: InstrumentConfig | null, legato: 'slide' | 'release' | null): void {
    const old = this.soundingInstrumentOf(ch);
    if (!ch.lastPlayedNoteName || !old?.synthType || old.synthType === 'Sampler') return;
    if (old.synthType === next?.synthType && SynthRegistry.get(old.synthType)?.attackRestartsVoice) return;
    const keeps = old.id === next?.id ? legato : null;
    if (keeps === 'slide') return;
    try {
      if (keeps === 'release') getToneEngine().triggerNoteRelease(old.id, ch.lastPlayedNoteName, time, old, chIndex);
      else getToneEngine().triggerNoteCut(old.id, ch.lastPlayedNoteName, time, old, chIndex);
    } catch { /* ToneEngine not ready */ }
  }

  /** EDx: the SynthEffectProcessor plays the note of a delayed row at its tick. */
  private playDelayedNote(channelIndex: number, xmNote: number, instrumentId: number, volume: number, time: number): void {
    const ch = this.channels[channelIndex];
    if (!ch) return;
    const inst = this.instrumentMap.get(instrumentId);
    if (!inst?.synthType || inst.synthType === 'Sampler') return;
    this.endPreviousNote(ch, channelIndex, time, inst, null);
    ch.instrument = inst;
    ch.lastPlayedNoteName = null;
    if (this.isChannelMuted(channelIndex)) return;
    try {
      const noteName = xmNoteToNoteName(xmNote);
      if (volume > 0 && volume <= 64) {
        ch.volume = volume;
        ch.gainNode?.gain.setValueAtTime(volume / 64, time);
      }
      ch.lastPlayedNoteName = noteName;
      ch.soundingInstrument = inst;
      const velocity = noteVolumeIsVelocity(inst.synthType) ? Math.min(1, volume / 64) : 1;
      getToneEngine().triggerNote(inst.id, noteName, 0, time, velocity, inst, false, false, channelIndex, undefined, undefined, 0, false, ch.keyPitch);
    } catch { /* ignored */ }
  }

  private processHybridRow(chIndex: number, ch: ChannelState, row: TrackerCell, time: number): void {
    if (!this.song) return;

    // TB-303 flag columns: 0=none, 1=accent, 2=slide, 3=mute, 4=hammer, 5=tie
    const { accent, slide, mute, hammer, tie } = td3StepFlags(row.flag1, row.flag2, row.flag3, row.flag4);
    // Tie reads the PREVIOUS row's flag, as slide does: the held note goes on through this row.
    const tiedFromPrevious = ch.previousTieFlag === true;
    ch.previousTieFlag = tie;
    // The tied note started without a gate end (triggerNote). The last held row ends it, where a plain step's gate ends.
    // Here, before a mute returns and before an instrument on this row replaces the one that sounds.
    if (tiedFromPrevious && !tie && ch.lastPlayedNoteName && ch.instrument) {
      const slidesOn = ch.previousSlideFlag || ((slide || hammer) && (row.note ?? 0) > 0);
      const gateEnd = mute ? time : time + this.synthGateSeconds(ch.instrument, slidesOn);
      getToneEngine().triggerNoteRelease(ch.instrument.id, ch.lastPlayedNoteName, gateEnd, ch.instrument, chIndex);
    }

    // Mute: silence this channel (TT-303 extension)
    if (mute) {
      ch.gainNode.gain.setValueAtTime(0, time);
      if (ch.player) {
        try { ch.player.stop(time); } catch { /* ignored */ }
        ch.player = null;
      }
      return;
    }

    // Parse effect for CXX volume detection
    const effect = row.effTyp ?? (row.effect ? parseInt(row.effect[0], 16) : 0);
    const param = row.eff ?? (row.effect ? parseInt(row.effect.substring(1), 16) : 0);
    const sampleOffset = this.rowSampleOffset(ch, row, effect, param);
    ch.keyPitch = tingRowPitch(row);

    // Instrument lookup
    const instNum = row.instrument ?? 0;
    if (instNum > 0) {
      const instrument = this.instrumentMap.get(instNum);
      if (instrument) {
        ch.instrument = instrument;
        ch.sampleNum = instNum;
      }
    }

    // SonicArranger synth: route per-row WASM effects
    if (ch.instrument?.synthType === 'SonicArrangerSynth') {
      const engine = getToneEngine();
      const saInst = engine.getInstrument(ch.instrument.id, ch.instrument, chIndex);
      if (saInst && typeof (saInst as any).set === 'function') {
        if (isPitchedNote(row.note)) {
          (saInst as any).set('speedCounter', 0);
        }
        if (row.saArpTable !== undefined) {
          (saInst as any).set('arpeggioTable', row.saArpTable);
        }
        const arpEffArg = (effect === 0 && param !== 0) ? param : 0;
        (saInst as any).set('effectArpArg', arpEffArg);

        const saEff = row.saEffect ?? 0;
        const saArg = row.saEffectArg ?? 0;
        (saInst as any).set('setSlideSpeed', 0);
        (saInst as any).set('volumeSlide', 0);
        switch (saEff) {
          case 0x1: (saInst as any).set('setSlideSpeed', saArg); break;
          case 0x2: (saInst as any).set('restartAdsr', saArg); break;
          case 0x4: (saInst as any).set('setVibrato', saArg); break;
          case 0x7: (saInst as any).set('setPortamento', saArg); break;
          case 0x8: (saInst as any).set('skipPortamento', 0); break;
          case 0xA: (saInst as any).set('volumeSlide', saArg); break;
          case 0x9:
            if (saArg > 0 && saArg <= 128) this._saTrackLen = saArg;
            break;
        }
      }
    }

    const noteValue = row.note;
    const rawPeriod = row.period;
    const prob = row.probability;
    const probabilitySkip = prob !== undefined && prob > 0 && prob < 100 && Math.random() * 100 >= prob;

    // A tied row holds the previous note: no note-off, no new note, no pitch change. Its effects
    // (Cxx, volume column) still run. The held note's own slide stays armed until the hold ends,
    // so it glides into the next real note.
    const held = tiedFromPrevious && (noteValue === 97 || isPitchedNote(noteValue));
    if (held && (slide || hammer)) ch.previousSlideFlag = true;

    // Note-off
    if (noteValue === 97 && !held) {
      ch.previousSlideFlag = false;
      this.releaseMacros(ch);
      this.stopChannel(ch, chIndex, time);
      return;
    }

    // FT2: when instrument+note both present, reset channel volume to instrument's default.
    // This matches FT2 behavior: instrument switch resets volume unless Cxx overrides it.
    const hasNote = isPitchedNote(noteValue) && !held;
    if (hasNote && instNum > 0 && ch.instrument) {
      const defaultVol = ch.instrument.metadata?.modPlayback?.defaultVolume ?? 64;
      ch.volume = defaultVol;
      ch.gainNode.gain.setValueAtTime(defaultVol / 64, time);
    }

    // Cxx (set volume): applies regardless of whether there is a note on this row.
    // FT2: Cxx always fires at tick 0 and overrides instrument default volume.
    if (effect === 0xC) {
      ch.volume = Math.min(64, param);
      ch.gainNode.gain.setValueAtTime(ch.volume / 64, time);
    }
    for (const [eTyp, eVal] of [
      [row.effTyp2, row.eff2], [row.effTyp3, row.eff3], [row.effTyp4, row.eff4],
      [row.effTyp5, row.eff5], [row.effTyp6, row.eff6], [row.effTyp7, row.eff7],
      [row.effTyp8, row.eff8],
    ]) {
      if (eTyp === 0xC && eVal !== undefined) {
        ch.volume = Math.min(64, eVal);
        ch.gainNode.gain.setValueAtTime(ch.volume / 64, time);
      }
    }

    // A volume-column level sets the channel volume at tick 0, as Cxx does. A SoundFont or SFZ
    // note carries that volume in its velocity, so it must be in ch.volume before the trigger;
    // every other synth gets the volume column on its lane from the SynthEffectProcessor.
    if (noteVolumeIsVelocity(ch.instrument?.synthType) || (ch.instrument?.synthType?.startsWith('Furnace') && !this.song.furnaceNative)) {
      const level = decodeVolumeColumn(row.volume, useFormatStore.getState().editorMode);
      if (level !== null) ch.volume = Math.round(level * 64);
    }

    // Normal note trigger
    // A Furnace tone portamento (3xx / 6xy) slides to the note instead of retriggering it.
    const holdForPorta = this.furnaceTick.holdsNote(chIndex) && !!ch.instrument?.synthType?.startsWith('Furnace');
    if (hasNote && !probabilitySkip && !holdForPorta) {
      ch.xmNote = noteValue;

      // Determine playback period/pitch
      const usePeriod = this.noteToPlaybackPeriod(noteValue, rawPeriod, ch);
      ch.note = usePeriod;
      ch.period = ch.note;

      // TB-303 slide semantics
      const effectiveSlide = slide || hammer;
      const slideActive = ch.previousSlideFlag && noteValue !== null && !hammer;

      // Resolve note name (synths use XM note numbers directly)
      const isSynthInstrument = ch.instrument?.synthType && ch.instrument.synthType !== 'Sampler';
      const newNoteName = (this.useXMPeriods || isSynthInstrument)
        ? xmNoteToNoteName(noteValue)
        : periodToNoteName(usePeriod);

      this.endPreviousNote(ch, chIndex, time, ch.instrument,
        slideActive ? 'slide' : hammer || isTonePortamentoEffect(effect) ? 'release' : null);
      ch.lastPlayedNoteName = newNoteName;
      ch.soundingInstrument = ch.instrument;

      // Trigger the synth note. A per-channel native synth gets its channel volume from the
      // SynthEffectProcessor on its lane level, and a Tone-built synth from the same processor on its
      // voice gain, so the velocity leaves it out; a SoundFont or SFZ player keeps it in the velocity.
      const synthType = ch.instrument?.synthType;
      const volumeOnLane = isPerChannelNativeSynthType(synthType)
        || (!!this._synthEffectProcessor && !!ch.instrument && getToneEngine().voiceGainCarriesVolume(ch.instrument, chIndex));
      this.triggerNote(ch, time, sampleOffset, chIndex, accent, slideActive, effectiveSlide, hammer,
        volumeOnLane && !noteVolumeIsVelocity(synthType), tie);

      // Update slide flag for next row
      ch.previousSlideFlag = (slide || hammer) ?? false;
    }
  }

  /**
   * Process row-level notes and effects for pure synth songs (no WASM engine).
   * Called from processTick on tick 0 when _suppressNotes is false.
   * Handles: note triggers (via processHybridRow), Fxx speed/tempo, Bxx position
   * jump, Dxx pattern break, F00 stop, CXX volume.
   */
  private processRowForSynths(time: number): void {
    if (!this.song) return;

    const storePatterns = useTrackerStore.getState().patterns;
    const patternNum = this.song.songPositions[this.songPos];
    const livePattern = storePatterns[patternNum];
    if (!livePattern) return;
    // Clip launcher: a column that plays a clip takes its cell from the clip's pattern (lib/launcher/clipLauncher.ts).
    const launch = this.isDJDeck ? null : stepLauncherRow(this.pattPos);

    for (let ch = 0; ch < Math.min(this.channels.length, livePattern.channels.length); ch++) {
      const channel = this.channels[ch];
      const clipCell = launch?.cells[ch];
      const row = clipCell !== undefined ? clipCell : launch?.songSilent ? null : livePattern.channels[ch]?.rows[this.pattPos];
      if (!row) continue;

      // Process row-level effects (Fxx, Bxx, Dxx) for all channels
      const [effect, param] = flowEffect(this.flow,
        row.effTyp ?? (row.effect ? parseInt(row.effect[0], 16) : 0),
        row.eff ?? (row.effect ? parseInt(row.effect.substring(1), 16) : 0));

      if (effect === 0xF && param > 0) {
        // Fxx: Set speed (1-31) or tempo (32+)
        if (param < 32) {
          this.speed = param;
          this.putTransportSpeed(param);
        } else {
          this.bpm = param;
        }
      } else if (effect === PSA_FX.speed && param > 0) {
        // A speed command of its own: 32 ticks and more stay a speed
        this.speed = param;
        this.putTransportSpeed(param);
      } else if (effect === 0xB) {
        // Bxx: Position jump
        this.songPos = param - 1; // advanceRow will increment
        this.posJumpFlag = true;
      } else if (effect === 0xD) {
        // Dxx: Pattern break (BCD or hex per format: flowRules)
        this.pBreakPos = breakRow(this.flow, param);
        this.posJumpFlag = true;
      } else if (effect === 0xF && param === 0 && this.flow.f00Stops) {
        // F00: Stop song (formats whose player stops on it: flowRules)
        this.stop();
        return;
      } else if (effect === 0xE) {
        // Extended effects — handle E6x and EEx at tick 0
        const subCmd = (param >> 4) & 0xF;
        const subVal = param & 0xF;
        if (subCmd === 0x6) {
          // E6x Pattern loop (FT2-accurate, per-channel)
          if (subVal === 0) {
            this.e6xLoopStart[ch] = this.pattPos;
          } else if (!this.flow.loopNeedsStart || this.e6xLoopStart[ch] !== undefined) {
            if (!this.e6xLoopCount[ch]) {
              this.e6xLoopCount[ch] = subVal;
              this.pBreakPos = this.e6xLoopStart[ch] ?? 0;
              this.pBreakFlag = true;
            } else {
              this.e6xLoopCount[ch]--;
              if (this.e6xLoopCount[ch] > 0) {
                this.pBreakPos = this.e6xLoopStart[ch] ?? 0;
                this.pBreakFlag = true;
              } else {
                this.e6xLoopCount[ch] = 0; // Loop exhausted — don't jump
                if (this.flow.loopNeedsStart) delete this.e6xLoopStart[ch];
              }
            }
          }
        } else if (subCmd === 0xE && this.flow.patternDelay) {
          // EEx Pattern delay (XM only: repeat current row N extra times)
          if (subVal > 0) this.pattDelTime = subVal + 1; // FT2 / PT: the row plays x more times
        }
      }

      // Also scan extra effect columns for Fxx/Bxx/Dxx/E6x/EEx
      for (const [eTyp, eVal] of [
        [row.effTyp2, row.eff2], [row.effTyp3, row.eff3], [row.effTyp4, row.eff4],
        [row.effTyp5, row.eff5], [row.effTyp6, row.eff6], [row.effTyp7, row.eff7],
        [row.effTyp8, row.eff8],
      ]) {
        if (eTyp === 0xF && eVal !== undefined && eVal > 0) {
          if (eVal < 32) { this.speed = eVal; this.putTransportSpeed(eVal); } else this.bpm = eVal;
        } else if (eTyp === PSA_FX.speed && eVal !== undefined && eVal > 0) {
          this.speed = eVal; this.putTransportSpeed(eVal);
        } else if (eTyp === 0xF && eVal === 0 && this.flow.f00Stops) {
          // F00 in any effect column stops the song, as in orderWalk / timeToPosition
          this.stop();
          return;
        } else if (eTyp === 0xB && eVal !== undefined) {
          this.songPos = eVal - 1;
          this.posJumpFlag = true;
        } else if (eTyp === 0xD && eVal !== undefined) {
          this.pBreakPos = breakRow(this.flow, eVal);
          this.posJumpFlag = true;
        } else if (eTyp === 0xE && eVal !== undefined) {
          const sc = (eVal >> 4) & 0xF;
          const sv = eVal & 0xF;
          if (sc === 0x6) {
            if (sv === 0) { this.e6xLoopStart[ch] = this.pattPos; }
            else if (!this.e6xLoopCount[ch]) {
              this.e6xLoopCount[ch] = sv;
              this.pBreakPos = this.e6xLoopStart[ch] ?? 0; this.pBreakFlag = true;
            } else if (--this.e6xLoopCount[ch] > 0) {
              this.pBreakPos = this.e6xLoopStart[ch] ?? 0; this.pBreakFlag = true;
            } else { this.e6xLoopCount[ch] = 0; }
          } else if (sc === 0xE && this.flow.patternDelay && sv > 0) {
            this.pattDelTime = sv + 1; // FT2 / PT: the row plays x more times
          }
        }
      }

      // Determine instrument ID
      // A row held by a 303 tie goes to processHybridRow whatever it contains: only that row pass ends the hold,
      // and it needs the instrument that sounds.
      const held = channel.previousTieFlag === true;
      const instNum = row.instrument ?? 0;
      if (instNum > 0 && !held) {
        const instrument = this.instrumentMap.get(instNum);
        if (instrument) {
          channel.instrument = instrument;
          channel.sampleNum = instNum;
        }
      }

      // Get the effective instrument
      const chanInst = typeof channel.instrument === 'number' ? channel.instrument
        : channel.instrument != null && typeof channel.instrument === 'object' && 'id' in channel.instrument
          ? (channel.instrument as { id: number }).id : 0;
      const inst = chanInst ? this.instrumentMap.get(chanInst) : null;
      const isSynth = inst?.synthType && inst.synthType !== 'Sampler';

      if (isSynth && inst) this.routeRowToChip(ch, channel, row, inst.id, time);

      // Note-off
      if (row.note === 97 && !held) {
        const sounding = channel.lastPlayedNoteName ? this.soundingInstrumentOf(channel) : inst;
        if (sounding?.synthType && sounding.synthType !== 'Sampler') {
          try {
            const noteName = channel.lastPlayedNoteName || 'C4';
            getToneEngine().triggerNoteRelease(sounding.id, noteName, time, sounding, ch);
          } catch { /* ignored */ }
        }
        this.stopChannel(channel, ch, time);
        continue;
      }

      // Trigger synth notes via processHybridRow. Sampler instruments are normally
      // played by a WASM replayer, but nativeSamplePlayback songs (MaxTrax) drive
      // their samplers from here too.
      if ((held || isPitchedNote(row.note)) && (isSynth || this.song?.nativeSamplePlayback)) {
        this.processHybridRow(ch, channel, row, time);
      }
    }

    // VU meters: triggerNote (via processHybridRow) flashes the meter of every note it plays.
  }

  // ==========================================================================
  // WASM SEQUENCER CELL SYNC
  // ==========================================================================

  /** Whether the WASM sequencer is actively driving playback */
  get isWasmSequencerActive(): boolean {
    return this.useWasmSequencer;
  }

  /**
   * Apply a pattern-cell edit to a Furnace song (fire-and-forget).
   *
   * The edit goes into `song.furnaceNative` — the data the WASM sequencer is
   * uploaded from on every Play — in Furnace's own units and in the channel's
   * own Furnace pattern (see lib/import/furnaceEditorCells.ts), and, while the
   * sequencer runs, to the sequencer as well. It used to go to the sequencer
   * only, raw: editor note numbers where Furnace's belong (an A-4 typed in
   * played as C-4), 1-based instruments, XM-scale volumes, the editor's
   * composite pattern index as if it were the channel's Furnace pattern — and
   * was gone at the next Play, which re-uploaded the untouched native data.
   */
  syncCellToWasmSequencer(ch: number, patIdx: number, row: number, cell: Partial<import('@/types/tracker').TrackerCell>): void {
    // A composed Neo Geo song plays from a derived native: its cell is converted by the .fur
    // exporter's own conversion, not by the import-side applyEditorCellEdit.
    if (this._derivedNeoGeo) { this.syncDerivedCell(ch, patIdx, row); return; }
    useFormatStore.getState().applyFurnaceCellEdit(useTrackerStore.getState().patternOrder, patIdx, ch, row, cell);
    // Keep the song this replayer holds on the edited native (the store replaced its frozen copy).
    const native = useFormatStore.getState().furnaceNative;
    if (this.song?.furnaceNative && native) this.song.furnaceNative = native;
  }

  /** (a) One store cell of a derived song to the sequencer: all columns, exporter conversion. */
  private syncDerivedCell(ch: number, patIdx: number, row: number): void {
    const derived = this._derivedNeoGeo;
    if (!derived || !this.useWasmSequencer) return;
    const chip = this.song ? composedFurnaceChip(this.song.instruments) : null; // null: the Neo Geo layout
    if (ch >= (chip?.channels ?? NEO_GEO_CHANNELS)) return;
    const tracker = useTrackerStore.getState();
    const patternOrder = tracker.patternOrder;
    if (!tracker.patterns[patIdx]?.channels[ch]?.rows[row]) return;
    // shortcut: a mixed song clears its hybrid-synth cells over the whole song per edit, clear one channel when a long song makes typing slow.
    const patterns = chipPatterns(tracker.patterns, patternOrder, this.song?.instruments ?? []);
    // The cell plus the rows whose arp stop (Furnace 0000) depends on it, as the exporter writes them.
    const sync = derivedCellSyncInSong(patterns, patternOrder, derived.instrumentIds, ch, patIdx, row, chip?.volMax);
    if (sync.problems.length > 0) console.warn('[TrackerReplayer] live edit:', sync.problems.join('; '));
    const chan = derived.native.subsongs[derived.native.activeSubsong ?? 0]?.channels[ch];
    const openCols = chan && sync.effectCols > chan.effectCols ? sync.effectCols : 0;
    if (chan && openCols) chan.effectCols = openCols;
    import('@engine/furnace-dispatch/FurnaceDispatchEngine').then(({ FurnaceDispatchEngine }) => {
      const engine = FurnaceDispatchEngine.getInstance();
      if (openCols) engine.seqSetEffectCols(ch, openCols);
      for (const w of sync.writes) engine.seqSetCell(w.ch, w.pat, w.row, w.col, w.val);
    }).catch(() => {});
  }

  /** The state a derived song's sequencer would be loaded from right now. */
  private async currentDerivedState(): Promise<DerivedPlayState> {
    const { useInstrumentStore } = await import('@stores/useInstrumentStore');
    const instruments = chipVoices(useInstrumentStore.getState().instruments);
    const tracker = useTrackerStore.getState();
    return derivedPlayState(
      { patterns: tracker.patterns, songPositions: tracker.patternOrder, instruments },
      neoGeoInstrumentIds(instruments, composedFurnaceChip(instruments)?.synthType),
    );
  }

  /** Watch the stores for structural edits (order, pattern length, instruments) while a derived song plays. */
  private async startDerivedWatch(): Promise<void> {
    this.stopDerivedWatch();
    const { useInstrumentStore } = await import('@stores/useInstrumentStore');
    this._derivedState = await this.currentDerivedState();
    const trigger = () => { this._derivedSyncChain = this._derivedSyncChain.then(() => this.applyDerivedStructuralEdit()).catch(() => {}); };
    this._derivedWatchUnsubs.push(
      useTrackerStore.subscribe((s, prev) => { if (s.patternOrder !== prev.patternOrder || s.patterns !== prev.patterns) trigger(); }),
      useInstrumentStore.subscribe((s, prev) => { if (s.instruments !== prev.instruments) trigger(); }),
    );
  }

  private stopDerivedWatch(): void {
    for (const u of this._derivedWatchUnsubs) u();
    this._derivedWatchUnsubs = [];
    this._derivedState = null;
  }

  /**
   * (b)(c)(d): order changes go through seqSetOrder, instrument parameters through loadIns2 plus
   * forceIns, anything the sequencer fixes at load (order length, pattern length, instrument set)
   * re-derives the native and reloads it at the current position.
   */
  private async applyDerivedStructuralEdit(): Promise<void> {
    const before = this._derivedState;
    const derived = this._derivedNeoGeo;
    if (!before || !derived || !this.song || !this.useWasmSequencer) return;
    const now = await this.currentDerivedState();
    const plan = planStructuralEdit(before, now);
    if (isStructuralNoop(plan)) { this._derivedState = now; return; }
    const { FurnaceDispatchEngine } = await import('@engine/furnace-dispatch/FurnaceDispatchEngine');
    const engine = FurnaceDispatchEngine.getInstance();
    try {
      if (plan.rederive || plan.changedInstrumentIds.length > 0) {
        const fresh = await deriveComposedNeoGeo({ ...this.song, patterns: useTrackerStore.getState().patterns, songPositions: useTrackerStore.getState().patternOrder, instruments: (await import('@stores/useInstrumentStore')).useInstrumentStore.getState().instruments });
        if (!this.playing || this._derivedNeoGeo !== derived) return;
        // A new or changed ADPCM sample: the instruments below name samples by index.
        if (!sameDerivedSamples(derived.samples, fresh.samples)) {
          this.song.furnaceSamples = fresh.samples.length > 0 ? fresh.samples : undefined;
          engine.replaceModuleSamples(fresh.samples.length > 0 ? fresh.samples : null);
          derived.samples = fresh.samples;
        }
        if (plan.rederive) {
          this.song.furnaceNative = fresh.native;
          this._derivedNeoGeo = fresh;
          for (const { slot, data } of fresh.ins2) engine.loadIns2(slot, data);
          const { uploadFurnaceToSequencer } = await import('@/lib/export/FurnaceSequencerSerializer');
          await uploadFurnaceToSequencer(fresh.native, 0);
          engine.seqPlay(this.songPos, this.pattPos);
        } else {
          const slots = new Set(plan.changedInstrumentIds.map((id) => now.instrumentIds.indexOf(id)));
          for (const u of fresh.ins2) if (slots.has(u.slot)) engine.loadIns2(u.slot, u.data);
          derived.ins2 = fresh.ins2;
          engine.forceIns();
        }
      }
      if (!plan.rederive && plan.orderWrites.length > 0) {
        const sub = derived.native.subsongs[derived.native.activeSubsong ?? 0];
        for (const { pos, pat } of plan.orderWrites) {
          for (let ch = 0; ch < 14; ch++) {
            engine.seqSetOrder(ch, pos, pat);
            if (sub?.orders[ch]) sub.orders[ch][pos] = pat;
          }
        }
        // A new order neighbour changes which row 0 must stop a tracker arp (0000): rewrite row 0 of
        // the patterns at and after each changed position.
        const order = now.order;
        const rowZero = new Set<number>();
        for (const { pos } of plan.orderWrites) {
          rowZero.add(order[pos]);
          rowZero.add(order[(pos + 1) % order.length]);
        }
        for (const pat of rowZero) for (let ch = 0; ch < 14; ch++) this.syncDerivedCell(ch, pat, 0);
      }
      this._derivedState = now;
    } catch (err) {
      notify.error(`Neo Geo live edit could not reach the sequencer: ${err instanceof Error ? err.message : String(err)}`);
    }
  }

  // ==========================================================================
  // PER-DECK PITCH/TEMPO (DJ mode isolation)
  // ==========================================================================

  /** Set the tempo multiplier (changes scheduler speed without touching ToneEngine globals) */
  setTempoMultiplier(m: number): void {
    this.tempoMultiplier = m;
  }

  /** Get the current tempo multiplier */
  getTempoMultiplier(): number {
    return this.tempoMultiplier;
  }

  /** Set the sample playback rate multiplier + update all currently playing samples */
  setPitchMultiplier(m: number): void {
    this.pitchMultiplier = m;
    this.updateAllPlaybackRates();
  }

  /** Place the timeline for a user jump (Shift restart, seek) while playing.
   *  Ticks up to scheduleAheadTime ahead were already handed to the synths and
   *  cannot be recalled. Rewinding to now made the jump's first notes land on
   *  top of them: ToneEngine.getSafeTime clamps every trigger after the last
   *  queued one, so a restarted row-00 snare sounded 0.5 ms after the old
   *  queued snare and the two phased into half a snare. So the new position
   *  starts where the queue ends. When libopenmpt or a WASM dispatch owns the
   *  clock it seeks instantly, and the timeline has to follow it to now. */
  private resyncTimelineForJump(): void {
    const externalClock = this.useLibopenmptPlayback || this.coordinator.hasActiveDispatch;
    this.nextScheduleTime = externalClock
      ? Tone.now()
      : Math.max(this.nextScheduleTime, Tone.now());
  }

  /** Re-sync the scheduler timeline to now so the next tick fires immediately.
   *  Call after restoring tempoMultiplier from a very low scratch value,
   *  otherwise nextScheduleTime may be seconds/minutes in the future. */
  resyncSchedulerToNow(): void {
    this.nextScheduleTime = Tone.now();
    // The rows queued for the display were timed on the old timeline. After a
    // scratch (tempo x0.001) that timeline ran minutes ahead, and the display
    // queue drains in order - so the first far-future row blocked every new
    // one and the pattern stopped scrolling while the song played on
    // ("the pattern stops after the scratches", 2026-09-30). The last shown
    // row is kept; the stale future goes.
    this.coordinator.stateRing.clear();
  }

  /** LibOpenMPT was paused by the scratch and is owed a resume. */
  private scratchPausedLibopenmpt = false;
  private scratchPausedUade = false;

  /** Pause all active WASM engines (for scratch mode) */
  pauseNativeEnginesForScratch(): void {
    pauseNativeEngines(this.routedNativeEngines, true);
    // Classic UADE has no descriptor and no resume: a stop tears the song down for good. Its worklet pause is a
    // toggle, so the flag keeps it to one pause and one resume per scratch.
    if (this.routedNativeEngines.has('UADESynth') && !this.scratchPausedUade) {
      this.scratchPausedUade = true;
      void import('@engine/uade/UADEEngine').then(({ UADEEngine }) => {
        if (UADEEngine.hasInstance()) UADEEngine.getInstance().pause();
      }).catch(() => { this.scratchPausedUade = false; });
    }
    // LibOpenMPT is not a routed native engine. Held only by tempo/pitch factor
    // 0.001 it rendered on at a crawl, and after the hand-over the live song was
    // low rumble until its stretched tick ran out (measured ~230 ms, 2026-12-09:
    // the noise when a backward scratch settles). A real pause holds it at the needle.
    if (this.useLibopenmptPlayback && !this.scratchPausedLibopenmpt) {
      this.scratchPausedLibopenmpt = true;
      void import('@engine/libopenmpt/LibopenmptEngine').then(({ LibopenmptEngine }) => {
        if (this.scratchPausedLibopenmpt && LibopenmptEngine.hasInstance()) LibopenmptEngine.getInstance().pause();
      }).catch(() => { /* engine not loadable here */ });
    }
  }

  /** Resume all active WASM engines (after scratch mode) */
  resumeNativeEnginesAfterScratch(): void {
    resumeNativeEngines(this.routedNativeEngines, this._muted);
    if (this.scratchPausedUade) {
      this.scratchPausedUade = false;
      void import('@engine/uade/UADEEngine').then(({ UADEEngine }) => {
        if (UADEEngine.hasInstance()) UADEEngine.getInstance().pause();
      }).catch(() => { /* engine not loadable here */ });
    }
    if (this.scratchPausedLibopenmpt) {
      this.scratchPausedLibopenmpt = false;
      const muted = this._muted;
      void import('@engine/libopenmpt/LibopenmptEngine').then(({ LibopenmptEngine }) => {
        if (!muted && !this.scratchPausedLibopenmpt && LibopenmptEngine.hasInstance()) LibopenmptEngine.getInstance().resume();
      }).catch(() => { /* engine not loadable here */ });
    }
  }

  /** Set per-deck synth detune in cents */
  setDetuneCents(cents: number): void {
    this.deckDetuneCents = cents;
  }

  /** Get per-deck detune cents */
  getDetuneCents(): number {
    return this.deckDetuneCents;
  }

  /**
   * Set per-deck channel mute mask (DJ mode only).
   * Bit N = 1 → channel N is audible; bit N = 0 → channel N is muted.
   * Kept isolated per-replayer so Deck A and Deck B don't interfere.
   */
  setChannelMuteMask(mask: number): void {
    this.channelMuteMask = mask;
    // Furnace chip instruments sound on the synth bus, past the channel strips: mute their chip channels so a
    // note already sounding goes silent. Not for a DJ deck (ToneEngine's chips are the tracker's), and not in
    // the Furnace editor, where the mixer already mutes the song's chip channels song-wide.
    if (!this.isDJDeck && this.song && useFormatStore.getState().editorMode !== 'furnace') {
      const songChannelMutes = Array.from({ length: this.song.numChannels }, (_, ch) => ch < 32 && (mask & (1 << ch)) === 0);
      getToneEngine().applySongChannelMutesToChipSynths(songChannelMutes);
    }
    // Forward to the active WASM engine for actual channel muting.
    if (this._activeWasmEngine) {
      this._activeWasmEngine.setMuteMask(mask);
    }
    // Also forward to LibopenmptEngine if it's the active audio renderer.
    import('@engine/libopenmpt/LibopenmptEngine').then(({ LibopenmptEngine }) => {
      if (LibopenmptEngine.hasInstance()) {
        LibopenmptEngine.getInstance().setMuteMask(mask);
      }
    }).catch(() => {});
  }

  /** Current channel-mute mask. Bit N = 1 → channel N audible; 0 → muted. */
  getChannelMuteMask(): number {
    return this.channelMuteMask;
  }

  // ==========================================================================
  // STEREO SEPARATION
  // ==========================================================================

  /**
   * Set stereo separation percentage (0-100).
   * 0 = mono (all channels center), 100 = full Amiga hard-pan.
   * Default: 20 for MOD (matching pt2-clone), 100 for XM/IT/S3M.
   *
   * Applies per-channel pan narrowing: actual_pan = basePan * (separation / 100)
   * This matches MilkyTracker and Schism Tracker's approach.
   */
  setStereoSeparation(percent: number): void {
    this.stereoSeparation = Math.max(0, Math.min(100, percent));
    if (this.stereoMode === 'pt2') {
      for (const ch of this.channels) {
        this.applyChannelPan(ch);
      }
      // Pre-mixed native output — libopenmpt AND direct-routed native engines
      // (UADE / Hively / SunTronic / …) whose finished stereo flows through
      // separationNode.inputTone — never passes the per-channel Tone panners, so
      // the PT2 pan-scaling loop above can't separate it. The policy drives the
      // post-mix StereoSeparationNode for those and leaves it at identity for
      // pure-Tone songs (so pan scaling isn't double-applied).
      this.refreshSeparationNode();
    }
  }

  /**
   * Re-resolve the post-mix StereoSeparationNode from the current mode and values.
   * The single place every engine's separation is applied: the PT2 value depends on
   * how many native engines are routed, so this also runs once they are routed.
   */
  private refreshSeparationNode(): number {
    const nodeSep = resolveTrackerNodeSeparation(this.stereoMode, this.stereoSeparation,
      this.modplugSeparation, this.useLibopenmptPlayback, this.routedNativeEngines.size,
      !this.isDJDeck && !!this.song?.amigaHybridFileData); // a DJ deck keeps the setting
    this.applyNodeSeparation(nodeSep);
    return nodeSep;
  }

  /**
   * A DJ deck's mix is all in its own node. The tracker's is not: channel strips, the synth
   * bus and per-channel native lanes go to ToneEngine's master without passing this node, so
   * the tracker applies the value at ToneEngine's master stage (which everything passes) and
   * keeps its own node at identity, so nothing is separated twice.
   */
  private applyNodeSeparation(nodeSep: number): void {
    if (this.isDJDeck) {
      this.separationNode.setSeparation(nodeSep);
      return;
    }
    this.separationNode.setSeparation(100);
    try {
      getToneEngine().setMasterStereoSeparation(nodeSep);
    } catch { /* no ToneEngine yet (same guard as the constructor's connect) */ }
  }

  getStereoSeparation(): number {
    return this.stereoSeparation;
  }

  /**
   * Switch between PT2-clone and ModPlug stereo separation algorithms.
   * PT2:    per-channel pan positions are scaled toward center.
   * ModPlug: mid-side decomposition applied post-mix (OpenMPT algorithm).
   */
  setStereoSeparationMode(mode: 'pt2' | 'modplug'): void {
    this.stereoMode = mode;
    if (mode === 'pt2') {
      // When mixing is pre-mixed native (libopenmpt or a direct-routed native
      // engine), the policy drives the StereoSeparationNode (0-100 → 0-200); for
      // pure-Tone songs it returns identity and per-channel pan scaling handles it.
      const nodeSep = this.refreshSeparationNode();
      if (nodeSep === 100) {
        for (const ch of this.channels) {
          this.applyChannelPan(ch);
        }
      }
    } else {
      // Activate post-mix node; set all channels to full (unscaled) basePan
      this.refreshSeparationNode();
      for (const ch of this.channels) {
        ch.panNode.pan.rampTo(ch.basePan, 0.02);
      }
    }
  }

  /**
   * Set ModPlug separation percentage (0–200).
   * Only has effect when stereoMode === 'modplug'.
   */
  setModplugSeparation(percent: number): void {
    this.modplugSeparation = Math.max(0, Math.min(200, percent));
    if (this.stereoMode === 'modplug') {
      this.refreshSeparationNode();
    }
  }

  getModplugSeparation(): number {
    return this.modplugSeparation;
  }

  getStereoSeparationMode(): 'pt2' | 'modplug' {
    return this.stereoMode;
  }

  /**
   * Apply stereo separation to a channel's pan node.
   * Uses the channel's basePan (original LRRL position) scaled by separation.
   */
  private applyChannelPan(ch: ChannelState): void {
    const actualPan = this.stereoMode === 'pt2'
      ? ch.basePan * (this.stereoSeparation / 100)
      : ch.basePan;
    ch.panNode.pan.rampTo(actualPan, 0.02);
  }

  /** Get effective playback rate for sample pitch (per-deck in DJ mode, global otherwise) */
  getEffectivePlaybackRate(): number {
    if (this.isDJDeck) {
      return this.pitchMultiplier;
    }
    const engine = getToneEngine();
    return engine.getGlobalPlaybackRate();
  }

  /** Get elapsed time in milliseconds based on rows processed */
  getElapsedMs(): number {
    if (!this.song) return 0;
    // Approximate: each row takes (speed * 2.5 / BPM) seconds
    // In DJ mode, tempo multiplier affects tick duration
    const effectiveBPM = this.bpm * this.tempoMultiplier * (this.c64SidEngine?.getSongSpeed() ?? 1);
    const tickDuration = 2.5 / effectiveBPM;
    return this.totalRowsProcessed * this.speed * tickDuration * 1000;
  }

  // ==========================================================================
  // SONG LOADING
  // ==========================================================================

  loadSong(song: TrackerSong): void {
    // Stop without saving position — loadSong is a preparation step, not a
    // user-initiated stop. The user's stop already saved the correct position
    // via stop(true). Without this, the effect's loadSong → stop → setCurrentRow(0)
    // overwrites the saved position for WASM singleton engines (JamCracker etc.).
    // A reload of the same tune (play rebuilds the song from the stores, same module
    // bytes) skips the native stop: startNativeEngines handles the reload and a stop
    // here destroys WASM state the following play() needs. A different tune stops
    // them: SID / HVL / UADE etc. play on their own engines and would sound under it.
    const oldBytes = this.song ? heldModuleBytes(this.song) : null;
    this.stop(false, oldBytes === null || oldBytes === heldModuleBytes(song));
    // A different tune: the module engine stops answering for its channels
    // (a reload of the same tune keeps it, the module is the same).
    if (!this.isDJDeck && (song !== this.song && (!song.libopenmptFileData || song.libopenmptFileData !== this._isolationTune))) {
      releaseLoadedSongEngine();
      this._isolationTune = null;
    }
    this.loadedInstruments = song.instruments;
    this._hasPlayedOnce = false;
    this._replacedInstruments.clear();
    this._activeWasmEngine = null;
    /* Restore channel mute mask to "all audible" for the new content so
     * stale mute bits from a previous song (DJ view drumpad channel-mute
     * pads, manual mutes) don't leave channels silent in the new song. */
    this.channelMuteMask = 0xFFFF;
    // Reset format compat flag so the warning fires again for the new song
    import('@/lib/formatCompatibility').then(({ resetFormatViolations }) => {
      resetFormatViolations();
    }).catch(() => {});

    // Restore any native engines rerouted to separation chain (UADE/Hively)
    restoreNativeRouting(this.routedNativeEngines);

    // Release the OpenMPT edit bridge unless its module holds this song. A
    // reload of the same song (a structural edit during playback reloads it)
    // must keep the bridge and the edits in its module; a reset here made the
    // next play load the original import bytes. A new song is re-activated by
    // parseWithOpenMPT or by the fresh-song module build below. The bridge is
    // the tracker song's: a DJ deck loading its song leaves it alone.
    const songData = song.libopenmptFileData;
    if (!this.isDJDeck) {
      import('@engine/libopenmpt/OpenMPTEditBridge').then(b => b.releaseUnlessOwns(songData)).catch(() => {});
    }

    this.song = song;

    // Configure format-dispatching pattern accessor
    if (song.furnaceNative) {
      this.accessor.setFurnace(song.furnaceNative, song.patterns, song.songPositions);
    } else if (song.hivelyNative) {
      this.accessor.setHively(song.hivelyNative, song.patterns, song.songPositions);
    } else {
      this.accessor.setClassic(song.patterns, song.songPositions);
    }

    this.bufferCache.clear();
    this.multiSampleBufferCache.clear(); // New song = new samples, invalidate cache
    this.instrumentMap = new Map(song.instruments.map(i => [i.id, i]));

    // NOTE: We do NOT call disposeAllInstruments() here.
    // Instrument disposal is handled by loadInstruments() in useInstrumentStore
    // which runs BEFORE the playback effect calls loadSong().
    // Disposing here would kill freshly-created instruments, causing silence
    // when loading a second song while the first was playing.

    // Pre-load any embedded-buffer Sampler instruments so ToneEngine begins decoding
    // immediately on song load rather than lazily on first note trigger.
    // Without this, the first note fired per instrument is always dropped while
    // decodeAudioData() runs asynchronously.
    // Skip when libopenmpt will handle playback — no need for ToneEngine samples.
    if (!song.libopenmptFileData) {
      const engine = getToneEngine();
      for (const inst of song.instruments) {
        if (inst.synthType === 'Sampler' && inst.sample?.audioBuffer && !engine.getDecodedBuffer(inst.id)) {
          engine.getInstrument(inst.id, inst);
        }
      }
    }

    // Pre-initialize MusicLine WASM when an ML song is loaded so instrument preview
    // works immediately (before the user presses play).
    if (song.musiclineFileData) {
      preInitMusicLine(song.musiclineFileData);
    }

    // Reset scratch buffer — new song means old captured audio is stale.
    // Lazy import to avoid circular dependency.
    import('@/engine/TrackerScratchController').then(({ getTrackerScratchController }) => {
      getTrackerScratchController().resetScratchBuffer();
    }).catch(() => { /* scratch not available */ });

    // Dispose old channels before creating new ones (prevent Web Audio node leaks)
    for (const a of this.channelAnalysers) {
      try { a.disconnect(); } catch { /* ignored */ }
    }
    this.channelAnalysers = [];
    for (const ch of this.channels) {
      for (const p of ch.playerPool) {
        try { p.dispose(); } catch { /* ignored */ }
      }
      try { ch.gainNode.dispose(); } catch { /* ignored */ }
      try { ch.panNode.dispose(); } catch { /* ignored */ }
      try { ch.muteGain.dispose(); } catch { /* ignored */ }
      try { ch.fxRouteGain.dispose(); } catch { /* ignored */ }
    }

    // Recreate master routing chain if AudioContext changed (e.g. iOS audio unlock,
    // Furnace WASM init creates a new context). Without this, new Tone nodes on the
    // current context can't connect to masterGain on the old context → InvalidAccessError.
    try {
      const testNode = new Tone.Gain(0);
      testNode.connect(this.masterGain);
      testNode.dispose();
    } catch {
      // Context mismatch — rebuild the routing chain.
      // IMPORTANT: call getToneEngine() FIRST so ToneEngine (re)creates its AudioContext
      // and calls Tone.setContext() before we create any new Tone.js nodes. Otherwise
      // the new nodes end up on a stale Tone context and can't connect to masterInput.
      const engine = this.isDJDeck ? null : getToneEngine();
      // Sync Tone.js to the engine's context before creating new nodes.
      // getToneEngine() may return an existing engine whose masterInput is on context C1
      // while Tone.js was left on a different context C2 (e.g. by offline rendering in
      // SynthBaker/previewGenerator). Creating newSep on C2 then connecting to masterInput
      // on C1 would throw another InvalidAccessError.
      if (engine) {
        Tone.setContext(engine.toneContext ?? engine.nativeContext);
      }
      try { this.masterGain.dispose(); } catch { /* ignored */ }
      this.separationNode.dispose();
      this.masterGain = new Tone.Gain(1);
      const newSep = new StereoSeparationNode();
      this.masterGain.connect(newSep.inputTone);
      if (engine) {
        newSep.outputTone.connect(engine.nativeInput);
      }
      // Replace the readonly separation node
      (this as unknown as { separationNode: StereoSeparationNode }).separationNode = newSep;
    }

    // Initialize channels
    this.channels = [];
    for (let i = 0; i < song.numChannels; i++) {
      this.channels.push(this.createChannel(i, song.numChannels));
    }

    // Set stereo separation default based on format:
    // MOD/AHX (Amiga) = 20% (matching pt2-clone default — the Amiga's hard LRRL
    // sounds harsh on headphones; 20% gives pleasant width without hard panning)
    // HVL = derived from stereo mode in file header (0=center, 1-4=increasing separation)
    // XM/IT/S3M = 100% (these formats have their own per-channel panning)
    if (song.format === 'MOD' || song.format === 'AHX' || song.format === 'FC') {
      this.stereoSeparation = 20; // Amiga LRRL with pt2-clone-style narrowing
    } else if (song.format === 'HVL') {
      // HVL stereo mode 0=center, 1-4 = increasing separation
      this.stereoSeparation = song.hivelyMeta?.stereoMode
        ? (song.hivelyMeta.stereoMode * 25) : 50;
    } else {
      this.stereoSeparation = 100;
    }

    // FT2 XM period system: use for XM/IT/S3M files, not for MOD/HVL/AHX
    // XM, IT, S3M and AdPlug all use note numbers (1-96/120) instead of Amiga periods
    this.useXMPeriods = !songUsesAmigaPeriods(song.format);
    this.flow = flowRules(song);
    this.linearPeriods = song.linearPeriods ?? (song.format === 'XM' || song.format === 'AdPlug');
    getToneEngine().amigaPeriodSong = !this.useXMPeriods;
    getToneEngine().linearPeriodSong = this.linearPeriods;

    // Set initial playback state
    this.songPos = 0;
    this.pattPos = 0;
    this.currentTick = 0;
    this.speed = song.initialSpeed;
    this.bpm = song.initialBPM;
    this._transportSpeedSeen = useTransportStore.getState().speed;
    this._transportBpmSeen = useTransportStore.getState().bpm;
    this._editedStartSpeed = this._editedStartBpm = null;
    this.pBreakFlag = false;
    this.pBreakPos = 0;
    this.posJumpFlag = false;
    this.patternDelay = 0;
    this.pattDelTime = 0;
    this.pattDelTime2 = 0;
    this.e6xLoopStart = [];
    this.e6xLoopCount = [];

    // Reset per-deck pitch/tempo state (prevents carry-over between songs & views)
    this.tempoMultiplier = 1.0;
    this.pitchMultiplier = 1.0;
    this.deckDetuneCents = 0;

    // For the global tracker replayer: the song's BPM, and no Wxx residue.
    // The pitch slider is the performer's, not the song's: it survives a load,
    // and above all the reload every Play does (usePatternPlayback). Writing 0
    // to it here put every song back at its own speed on play after a stop.
    // The scheduler clears the Wxx shift and re-applies the slider, which also
    // resets the ToneEngine globals and this replayer's multipliers set above.
    if (!this.isDJDeck) {
      Tone.getTransport().bpm.value = song.initialBPM;
      this.putTransportBPM(song.initialBPM);
      void import('./PatternScheduler').then(({ getPatternScheduler }) => {
        getPatternScheduler().clearPatternPitchShift();
      }).catch(() => { /* scheduler not loadable here */ });
    }

    // Clear stale callbacks from previous song
    this.coordinator.clearCallbacks();

    // Furnace speed alternation: if speed2 differs from speed1, enable alternation
    if (song.speed2 !== undefined && song.speed2 !== song.initialSpeed) {
      this.speed2 = song.speed2;
      this.speedAB = false; // false = row 0 uses speed1; after advance, alternates to speed2
    } else {
      this.speed2 = null;
      this.speedAB = false;
    }

    // Furnace groove: initialized to null, activated at runtime via effect 09xx.
    // Grooves replace speed alternation — each row uses a different tick count from the groove table.
    this.activeGroove = null;
    this.groovePos = 0;

    // Per-channel sequencing state (MusicLine Editor and similar formats)
    if (song.channelTrackTables) {
      const n = song.numChannels;
      this.channelTickCounters  = Array.from({ length: n }, () => 0);
      this.channelPattPos       = Array.from({ length: n }, () => 0);
      this.channelSongPos       = Array.from({ length: n }, () => 0);
      this.channelGrooveToggle  = Array.from({ length: n }, () => false);
    } else {
      this.channelTickCounters  = [];
      this.channelPattPos       = [];
      this.channelSongPos       = [];
      this.channelGrooveToggle  = [];
    }

  }

  private createChannel(index: number, totalChannels: number): ChannelState {
    // Amiga LRRL panning: channels 0,3 = hard left, 1,2 = hard right
    // Uses the Schism Tracker formula: (((n+1)>>1) & 1) gives 0,1,1,0 pattern
    // basePan stores the original position; stereoSeparation scales it for output.
    let basePan: number;
    if (totalChannels <= 4) {
      // Classic 4-channel Amiga: LRRL at full ±1.0
      basePan = (((index + 1) >> 1) & 1) ? 1.0 : -1.0;
    } else {
      // >4 channels: LRRL repeating pattern at full ±1.0
      basePan = (((index + 1) >> 1) & 1) ? 1.0 : -1.0;
    }

    const panValue = this.stereoMode === 'pt2'
      ? basePan * (this.stereoSeparation / 100)
      : basePan;

    const panNode = new Tone.Panner(panValue);
    const gainNode = new Tone.Gain(1);
    const muteGain = new Tone.Gain(1); // Dedicated mute/solo gain
    // fxRouteGain: independent of muteGain. Stays at 1 for the main
    // mix; DeckEngine ramps to 0 when routing the channel through a
    // per-channel FX chain (enableChannelFX).
    const fxRouteGain = new Tone.Gain(1);
    gainNode.connect(panNode);
    panNode.connect(muteGain);
    muteGain.connect(fxRouteGain);
    fxRouteGain.connect(this.masterGain);

    // Pre-allocate player pool and connect to gain node
    const playerPool: Tone.Player[] = [];
    for (let p = 0; p < PLAYERS_PER_CHANNEL; p++) {
      const player = new Tone.Player();
      player.connect(gainNode);
      playerPool.push(player);
    }

    return {
      note: 0,
      period: 0,
      volume: 64,
      panning: 128,
      basePan,
      sampleNum: 0,
      finetune: 0,
      relativeNote: 0,
      portaSpeed: 0,
      portaTarget: 0,
      tonePortaSpeed: 0,
      vibratoPos: 0,
      vibratoCmd: 0,
      tremoloPos: 0,
      tremoloCmd: 0,
      tremoloSpeed: 0,
      tremoloDepth: 0,
      waveControl: 0,
      glissandoMode: false,
      tremorPos: 0,
      tremorParam: 0,
      noteRetrigSpeed: 0,
      noteRetrigVol: 0,
      noteRetrigCounter: 0,
      volColumnVol: 0,
      volSlideSpeed: 0,
      panSlide: 0,
      macroPos: 0,
      macroReleased: false,
      macroPitchOffset: 0,
      macroArpNote: 0,
      keyOff: false,
      outVol: 64,
      outPan: 128,
      previousSlideFlag: false,
      lastPlayedNoteName: null,
      xmNote: 0,
      player: null,
      playerPool,
      gainNode,
      panNode,
      muteGain,
      fxRouteGain,
      instrument: null,
      _muteState: false,
    };
  }

  // ==========================================================================
  // PLAYBACK CONTROL
  // ==========================================================================

  // Lookahead scheduling state (BassoonTracker pattern)
  // BassoonTracker uses: 200ms initial buffer, 1 SECOND during playback, scheduler every 10ms
  // 250ms lookahead gives resilience against main-thread stalls (React re-renders at
  // pattern boundaries can block setInterval for 50-150ms). Groove/swing offsets are
  // applied per-tick relative to their own time, so larger lookahead is safe.
  private scheduleAheadTime = 0.25;
  private schedulerInterval = 0.010; // Check every 10ms (fills more frequently)
  private nextScheduleTime = 0;
  
  private lastGrooveTemplateId = 'straight';
  private lastSwingAmount = 100;
  private lastGrooveSteps = 2;

  // Raw interval timer ID (more reliable than Tone.Loop for scheduling)
  private schedulerTimerId: ReturnType<typeof setInterval> | null = null;

  async play(): Promise<void> {
    if (!this.song) return;

    const _debug = (window as any).REPLAYER_DEBUG;
    const _playT0 = _debug ? performance.now() : 0;
    const _playLog = _debug
      ? (label: string) => console.log(`[TrackerReplayer.play] ${label}: ${(performance.now() - _playT0).toFixed(0)}ms`)
      : () => {};
    // Gate all play-path logging behind debug flag to avoid latency from console I/O
    const _log = _debug ? console.log.bind(console) : () => {};
    const _warn = _debug ? console.warn.bind(console) : () => {};

    // If already playing (e.g. reload path), stop first so we don't orphan schedulers
    if (this.playing) {
      this.stop();
    }

    // Bump generation so any in-flight async play() from a previous call aborts
    const gen = ++this._playGeneration;

    // Reset note suppression — startNativeEngines will re-enable if needed for this song
    this._suppressNotes = false;
    // NOTE: _replacedInstruments is NOT cleared here — it persists across play/stop.
    // It's only cleared in loadSong() when a genuinely new song is loaded.

    // Refresh the coordinator's playback context (songPositions / bpm / speed /
    // hybrid hook / audio context). Engines that subscribe to position updates
    // dispatch through the coordinator and read from this on every callback.
    this.syncCoordinatorContext();
    // Reset the dispatch-active flag — each engine that wires a position
    // subscription this play() will set it back to true via markDispatchActive.
    // The end-of-play() guard reads it to decide whether to skip the scheduler.
    this.coordinator.hasActiveDispatch = false;

    await unlockIOSAudio(); // Play silent MP3 + pump AudioContext for iOS
    _playLog('unlockIOSAudio');
    if (gen !== this._playGeneration) return; // stale — another play/stop happened
    await Tone.start();
    _playLog('Tone.start');
    if (gen !== this._playGeneration) return;

    // CRITICAL: Wait for AudioContext to actually be running
    // Tone.start() may return before context state changes
    // Use raw AudioContext for state check (Tone.context.state has narrower TS types)
    const rawCtx = Tone.getContext().rawContext;
    const getState = () => rawCtx.state as string;
    if (getState() !== 'running') {
      await Tone.getContext().resume();
      if (gen !== this._playGeneration) return;
      // Poll for running state with timeout
      const maxWait = 2000;
      const startTime = Date.now();
      while (getState() !== 'running' && Date.now() - startTime < maxWait) {
        await new Promise(resolve => setTimeout(resolve, 50));
        if (gen !== this._playGeneration) return;
      }
      if (getState() !== 'running') {
        console.error(`[TrackerReplayer] AudioContext failed to start: ${getState()}`);
        return;
      }
    }
    _playLog('AudioContext running');

    // Eagerly initialize the scratch buffer so it starts capturing audio from
    // the moment playback begins. Without this, the first scratch attempt would
    // lazily init the buffer and immediately freeze it — resulting in silence
    // because no audio has accumulated yet. Fire-and-forget (non-blocking).
    // The init promise is returned so the catch also covers a failed worklet load.
    // Here, before any engine branch: the LibOpenMPT and WASM-sequencer paths
    // return early, and below them this never ran for those songs - no tape on
    // the first scratch, and no history behind any later one (2026-12-09).
    import('@/engine/TrackerScratchController')
      .then(({ getTrackerScratchController }) => getTrackerScratchController().initScratchBuffer())
      .catch(() => { /* scratch not available */ });

    // Ensure WASM synths (Open303, etc.) are initialized before starting playback.
    const engine = getToneEngine();
    // With the song's channel usage: a per-channel synth's instances are the preloaded per-channel ones
    await engine.ensureWASMSynthsReady(this.song.instruments, instrumentChannelUsage(this.song.patterns));
    _playLog('ensureWASMSynthsReady');
    if (gen !== this._playGeneration) return;
    // A Master FX chain still being built (a page load builds it at the first gesture, often this Play) lands first.
    await masterChainSettled();
    _playLog('masterChainSettled');
    if (gen !== this._playGeneration) return;

    // Start all native WASM engines (HVL, JamCracker, SID, MusicLine, UADE routing)
    {
      // SID engines are made per start, not singletons that the next stop reaches:
      // loadSong skips the native stop, so a SID still held from the last start
      // would play on under the new song.
      this.releaseSidEngines();
      const result = await startNativeEngines(
        this.song,
        this.separationNode.inputTone,
        this.isDJDeck,
        this._muted,
        this.routedNativeEngines,
        { songPos: this.songPos, row: this.pattPos },
        () => gen === this._playGeneration,
      );
      _playLog('startNativeEngines');
      // Natives are routed now: the PT2 node value depends on that count.
      this.refreshSeparationNode();
      if (gen !== this._playGeneration) {
        // A stale start's SID is held by nobody else: stop it here.
        if (result.c64SidEngine) stopC64SidEngine(result.c64SidEngine);
        result.sf2Engine?.dispose();
        return;
      }
      if (result.suppressNotes) this._suppressNotes = true;
      if (result.c64SidEngine) this.c64SidEngine = result.c64SidEngine;
      if (result.sf2Engine) this.sf2Engine = result.sf2Engine;
      // A SID always starts at its beginning: send it to the position the song starts from.
      if (this.sidPlaysItsFile() && !this._muted && (this.songPos > 0 || this.pattPos > 0)) {
        const at = this.seekSid(this.songPos, this.pattPos);
        this.songPos = at?.songPos ?? 0;
        this.pattPos = at?.pattPos ?? 0;
      }
      // Wire the active WASM engine for hybrid playback mute mask updates.
      // Try engines returned in the result first, then probe singletons.
      if (result.uadeEngine && 'setMuteMask' in result.uadeEngine) {
        this._activeWasmEngine = result.uadeEngine;
      } else if (result.musicLineEngine && 'setMuteMask' in result.musicLineEngine) {
        this._activeWasmEngine = result.musicLineEngine as unknown as { setMuteMask(mask: number): void };
      } else if (result.hivelyEngine && 'setMuteMask' in result.hivelyEngine) {
        this._activeWasmEngine = result.hivelyEngine as unknown as { setMuteMask(mask: number): void };
      } else if (result.suppressNotes) {
        // A WASM engine started but wasn't in the result — probe singletons
        // This covers JamCracker, FC, Klystrack, PxTone, Organya, etc.
        void import('@stores/useMixerStore').then(({ getActiveGainEngine }) => {
          const engine = getActiveGainEngine();
          if (engine && 'setMuteMask' in engine) {
            this._activeWasmEngine = engine as { setMuteMask(mask: number): void };
          }
        }).catch(() => {});
      }

      // Subscribe to HivelyEngine position updates (~15fps from WASM).
      // The engine's subscribeToCoordinator() handles throttling + dispatch.
      if (result.hivelyEngine) {
        this.hivelyEngine = result.hivelyEngine;
        this._hvlPositionUnsub = this.hivelyEngine.subscribeToCoordinator(this.coordinator);
        this.coordinator.markDispatchActive();
        _playLog('HVL position subscription active');
      }

      // Subscribe to MusicLineEngine position updates.
      if (result.musicLineEngine) {
        this._mlPositionUnsub = result.musicLineEngine.subscribeToCoordinator(this.coordinator);
        this.coordinator.markDispatchActive();
      }

      // Klystrack reports its own row and song position: dispatch them, and
      // keep the TS scheduler off (it would tick the parser's stub song at the
      // estimated BPM and write the transport row ~3.7x too fast).
      if (result.klysEngine) {
        this._klysPositionUnsub = result.klysEngine.subscribeToCoordinator(this.coordinator);
        this.coordinator.markDispatchActive();
      }

      // Sound Control: the playhead follows the frames its worklet played, not the TS scheduler's own start.
      if (this.song.soundControlFileData) {
        const { SoundControlEngine } = await import('@engine/soundcontrol/SoundControlEngine');
        if (gen !== this._playGeneration) return;
        if (SoundControlEngine.hasInstance()) {
          this._scPositionUnsub = SoundControlEngine.getInstance().subscribeToCoordinator(this.coordinator, this.song);
          this.coordinator.markDispatchActive();
        }
      }

      // SunVox: the playhead follows the line its player reports.
      if (this.sunvoxLine() !== undefined) {
        const { SunVoxEngine } = await import('@engine/sunvox/SunVoxEngine');
        if (gen !== this._playGeneration) return;
        if (SunVoxEngine.hasInstance()) {
          const engine = SunVoxEngine.getInstance();
          this._sunvoxClock = { engine, unsubscribe: engine.subscribeToCoordinator(this.coordinator, this.song) };
          this.sendSunvoxLoop();
          this.coordinator.markDispatchActive();
        }
      }

      // UADE setup — position subscription with CIA-tick→row math, Paula log
      // polling for automation capture, optional deferred pattern reconstruction
      // for SKIP_SCAN formats, and optional TFMX timing-table position sync.
      // All ~110 lines of glue now live in UADEEngine.subscribeToCoordinator.
      // Only mark dispatch active if a position subscription was actually wired
      // (uadeFirstTick != null OR tfmxTimingTable populated). UADE songs without
      // a known firstTick (some FC/JAM/etc. variants) still need the TS scheduler
      // for VU/automation/display state updates.
      if (result.uadeEngine && typeof result.uadeEngine.subscribeToCoordinator === 'function') {
        this._uadePositionUnsub = result.uadeEngine.subscribeToCoordinator(
          this.coordinator,
          this.song,
          () => this.playing && this.song != null,
        );
        const uadeHasPositionDispatch = this.song.uadeFirstTick != null
          || this.song.uadePlayerTickGrid === true
          || (this.song.tfmxTimingTable != null && this.song.tfmxTimingTable.length > 0);
        if (uadeHasPositionDispatch) {
          this.coordinator.markDispatchActive();
        }
        if (this.song.uadeFirstTick != null) _playLog('UADE position subscription active');
        if (this.song.tfmxTimingTable) _playLog('TFMX timing-table position subscription active');
      }
    }

    // A song composed on the Neo Geo chip: derive its native data now, so the sequencer gate
    // below takes it and the XM / hybrid route does not also run (no double playback).
    if (this._derivedNeoGeo) { delete this.song.furnaceNative; delete this.song.furnaceSamples; } // left by an aborted earlier play
    this._derivedNeoGeo = null;
    if (composedNeoGeoSequencerRoute(this.song)) {
      try {
        const derived = await deriveComposedNeoGeo(this.song);
        if (gen !== this._playGeneration) return;
        this.song.furnaceNative = derived.native;
        this.song.furnaceSamples = derived.samples.length > 0 ? derived.samples : undefined;
        this._derivedNeoGeo = derived;
        if (derived.warnings.length > 0) {
          notify.warning(`Composed Furnace song playback: ${derived.warnings.join('; ')}`);
        }
      } catch (err) {
        console.error('[TrackerReplayer] Neo Geo native derivation failed:', err);
        notify.error(`Composed Furnace song cannot be played: ${err instanceof Error ? err.message : String(err)}`);
        return;
      }
    }

    // Chip voices beside a module libopenmpt plays (Samplers next to the chip, a Furnace synth
    // swapped into an XM/MOD): the C++ sequencer plays them on libopenmpt's rows. A failed
    // derivation leaves them on the hybrid route.
    // shortcut: the chip data is derived once per Play, add the derived watch when a chip cell
    // edited during such a play must be heard before the next Play.
    let extDerived: DerivedFurnaceNative | null = null;
    if (!this._derivedNeoGeo && externalClockChipRoute(this.song)) {
      try {
        extDerived = await deriveComposedNeoGeo(this.song);
      } catch (err) {
        _warn('[TrackerReplayer] external-clock chip derivation failed, hybrid route plays the chip:', err);
      }
      if (gen !== this._playGeneration) return;
    }

    this.playing = true;
    if (!this.isDJDeck) patternMixFollower.begin(() => this._suppressNotes);

    // ── Universal hybrid playback setup (ALL formats) ──────────────────────
    // Rebuild _replacedInstruments from current instrument store state: every
    // instrument the song's own engine does not play gets ToneEngine notes
    // from the hybrid block. The rule lives in replayer/hybridInstruments.ts.
    // Instruments the rule excludes are taken OUT as well: the set persists
    // across play/stop and is saved with the project, so one saved while the
    // rule still counted a Furnace song's own instruments would bring them
    // straight back.
    {
      const { useInstrumentStore } = await import('@stores/useInstrumentStore');
      const instruments = useInstrumentStore.getState().instruments;
      const furnaceSequencer = !!this.song.furnaceNative;
      const ownModuleVoices = ownModuleKeyVoices(this.song);
      for (const inst of instruments) {
        const replaced = this._derivedNeoGeo
          ? isReplacedForDerivedSong(inst, new Set(this._derivedNeoGeo.instrumentIds))
          : isReplacedInstrument(inst, furnaceSequencer, ownModuleVoices);
        if (replaced) {
          this._replacedInstruments.add(inst.id);
        } else {
          this._replacedInstruments.delete(inst.id);
        }
      }
      if (this._replacedInstruments.size > 0) {
        console.log('[HybridPlayback] Replaced instruments:', Array.from(this._replacedInstruments));
      }
    }

    // Start automation capture → store sync (converts register writes to automation curves).
    // The coordinator owns the timer; we hand it a closure that knows our song context.
    resetCaptureSync();
    this.coordinator.startCaptureSync(() => {
      if (!this.playing || !this.song) return;
      const pat = this.song.patterns[this.song.songPositions?.[this.songPos] ?? 0];
      if (!pat) return;
      const speed = this.speed || this.song.initialSpeed || 6;
      const firstTick = (this.song as any).uadeFirstTick ?? 0;
      syncCaptureToStore(pat.id, speed, firstTick, pat.length);
    });

    const transportState = useTransportStore.getState();
    this.lastGrooveTemplateId = transportState.grooveTemplateId;
    this.lastSwingAmount = transportState.swing;
    this.lastGrooveSteps = transportState.grooveSteps;

    // Wait for any pending Sampler/Player buffer decodes before starting the tick loop.
    // Without this, the first note on each sample-based instrument is dropped because
    // decodeAudioData() hasn't completed by the time the first tick fires.
    await engine.awaitPendingLoads();
    _playLog('awaitPendingLoads');
    if (gen !== this._playGeneration) return;

    // WASM sequencer path: if Furnace native data exists, upload it to the WASM sequencer
    // (which lives in the AudioWorklet) and delegate all tick processing there.
    // Must happen AFTER ensureWASMSynthsReady() so the dispatch engine worklet exists.
    // Furnace WASM sequencer: delegate the entire ~150-line boot sequence to
    // FurnaceDispatchEngine.startWithCoordinator. Owns chip lifecycle, sample
    // upload, INS2 instrument upload, sequencer serialization, position
    // subscription, command-log capture, and seqPlay. Returns a composite
    // cleanup we store as _seqPositionUnsub for stop().
    if (this.song.furnaceNative) {
      console.log(`[TrackerReplayer] furnaceNative present: chipIds=${JSON.stringify(this.song.furnaceNative.chipIds)}`);
      try {
        const { FurnaceDispatchEngine } = await import('@engine/furnace-dispatch/FurnaceDispatchEngine');
        if (gen !== this._playGeneration) return;
        const dispatchEngine = FurnaceDispatchEngine.getInstance();

        // Resolve the synth bus AudioNode the engine should route to.
        const { getNativeAudioNode } = await import('@/utils/audio-context');
        const synthBus = getNativeAudioNode(engine.synthBus as any);

        const result = await dispatchEngine.startWithCoordinator(this.coordinator, {
          song: this.song,
          synthBus,
          isStillCurrent: () => gen === this._playGeneration,
          initialSongPos: this.songPos,
          initialPattPos: this.pattPos,
          onEnded: () => { if (gen === this._playGeneration) useTransportStore.getState().stop(); },
          ins2Uploads: this._derivedNeoGeo?.ins2,
        });
        if (gen !== this._playGeneration) return;

        if (!result.started && this._derivedNeoGeo) {
          // No fallback to the hybrid route for a composed song: that would be a different sound.
          notify.error('Neo Geo song cannot be played: the sequencer did not start');
          this.stop();
          return;
        }
        if (result.started) {
          this.useWasmSequencer = true;
          this._seqPositionUnsub = result.cleanup;
          this.coordinator.markDispatchActive();
          if (this._derivedNeoGeo) void this.startDerivedWatch();
          _log('[TrackerReplayer] Using WASM sequencer for Furnace playback');
          return;
        }
        _warn('[TrackerReplayer] WASM sequencer unavailable, falling back to TS replayer');
        this.useWasmSequencer = false;
      } catch (err) {
        _warn('[TrackerReplayer] WASM sequencer failed, falling back to TS replayer:', err);
        this.useWasmSequencer = false;
        this._seqPositionUnsub = null;
      }
    }

    if (extDerived) {
      try {
        const { FurnaceDispatchEngine } = await import('@engine/furnace-dispatch/FurnaceDispatchEngine');
        const { getNativeAudioNode } = await import('@/utils/audio-context');
        if (gen !== this._playGeneration) return;
        const dispatchEngine = FurnaceDispatchEngine.getInstance();
        const result = await dispatchEngine.startWithCoordinator(this.coordinator, {
          song: { ...this.song, furnaceNative: extDerived.native, furnaceSamples: extDerived.samples.length > 0 ? extDerived.samples : undefined },
          synthBus: getNativeAudioNode(engine.synthBus as any),
          isStillCurrent: () => gen === this._playGeneration,
          initialSongPos: this.songPos,
          initialPattPos: this.pattPos,
          ins2Uploads: extDerived.ins2,
          externalClock: true,
        });
        if (gen !== this._playGeneration) return;
        if (result.started) {
          this._extClockChip = { ids: new Set(extDerived.instrumentIds), engine: dispatchEngine, cleanup: result.cleanup };
        } else {
          _warn('[TrackerReplayer] external-clock sequencer did not start, hybrid route plays the chip');
        }
      } catch (err) {
        _warn('[TrackerReplayer] external-clock sequencer failed, hybrid route plays the chip:', err);
      }
    }

    // Phase 5.4: If no libopenmptFileData exists (fresh song, never imported),
    // build an XM module from the song on demand so it routes through libopenmpt.
    // Done HERE instead of in useTrackerStore.reset() to avoid the race condition
    // where async init clobbers a concurrently-imported real module.
    //
    // Skip this only if a native WASM engine already started (suppressNotes or
    // coordinator.hasActiveDispatch) or a WASM sequencer / Furnace native path
    // is active. All instrument-level synths (TB303, TR909, DubSiren, FM, etc.)
    // need the libopenmpt sequencer to drive note triggering and looping — they
    // are NOT whole-player synths.
    if (!this.song.libopenmptFileData && !this.useWasmSequencer && !this.song.furnaceNative
        && !this._suppressNotes && !this.coordinator.hasActiveDispatch
        && !this.song.nativeSamplePlayback
        // AdPlug streaming starts below and only when libopenmpt did not; a
        // built XM of OPL3 notes takes the song and plays it silent.
        && !this.song.adplugFileData) {
      try {
        const bridge = await import('@engine/libopenmpt/OpenMPTEditBridge');
        if (gen !== this._playGeneration) return;
        // A deck's build gives the tracker song its module and bridge back.
        const data = await bridge.createModuleForSong(this.song, () => gen !== this._playGeneration, this.isDJDeck);
        if (data && gen === this._playGeneration) {
          this.song.libopenmptFileData = data;
        }
      } catch (err) {
        console.warn('[TrackerReplayer] Phase 5.4: soundlib creation failed:', err);
      }
    }

    // The song can be cleared (failed load, new song) during the awaits above.
    if (!this.song || gen !== this._playGeneration) return;

    // libopenmpt playback: if we have raw module data, delegate startup to
    // LibopenmptEngine.startWithCoordinator. The engine handles bridge
    // serialization, loadTune, audio routing, stereo separation, and the
    // onPosition / onEnded subscriptions; we only have to mark this format
    // as the active hybrid host so the universal mute/solo path knows.
    if (this.song.libopenmptFileData && !this.useWasmSequencer) {
      _log('[TrackerReplayer] libopenmpt path: fileData size =', this.song.libopenmptFileData.byteLength);
      try {
        const { LibopenmptEngine } = await import('@engine/libopenmpt/LibopenmptEngine');
        if (gen !== this._playGeneration) return;

        const mptEngine = LibopenmptEngine.getInstance();

        // Resolve the destination node (stereo separation input). Always
        // pass it so the engine reconnects if TrackerReplayer was recreated
        // by HMR with a new separationNode (the singleton engine persists).
        const { getNativeAudioNode } = await import('@/utils/audio-context');
        const destination: AudioNode | null = getNativeAudioNode(this.separationNode.inputTone as any);
        if (!this.isDJDeck) {
          this.routedNativeEngines.add('LibopenmptSynth');
        }
        this.refreshSeparationNode();

        // The isolation engine of this song, as a native engine is, and it
        // belongs to the loaded song: Stop keeps it, loading another tune
        // releases it (loadSong). Registered BEFORE the module renders: the
        // engine's play() awaits the master chain and slot build, then starts.
        if (!this.isDJDeck) registerLoadedSongEngine(mptEngine);
        const result = await mptEngine.startWithCoordinator(this.coordinator, {
          song: this.song,
          destination,
          initialSongPos: this.songPos,
          initialPattPos: this.pattPos,
          startMuted: this._muted,
          positionLeadSec: this._replacedInstruments.size === 0 ? 0 : this.isDJDeck ? DJ_HYBRID_LOOKAHEAD_SEC : HYBRID_LOOKAHEAD_SEC,
          silentInstruments: this.silentSampleIds(),
          editBridge: !this.isDJDeck,
          // An order-list subsong loops to its own start at song end, inside libopenmpt.
          loopStartOrder: this.isDJDeck ? undefined
            : orderSubsongLoopStart(useFormatStore.getState().orderSubsongs, this.song.songLength),
          patternLoop: this.patternLoopActive ? { start: this.patternLoopStartPos, end: this.patternLoopEndPos } : null,
        });
        if (!result.started && !this.isDJDeck) releaseLoadedSongEngine();
        if (gen !== this._playGeneration) return;

        if (result.started) {
          if (!this.isDJDeck) this._isolationTune = this.song.libopenmptFileData ?? null;
          this.useLibopenmptPlayback = true;
          this._suppressNotes = true;
          this._activeWasmEngine = mptEngine; // for updateWasmMuteMask()
          this.coordinator.markDispatchActive();
          // Synchronous cleanup closure — avoids the deferred import().then() race
          // that could null callbacks AFTER the next play() sets new ones.
          // Stop leaves the isolation registration alone: it is the loaded song's.
          this._libopenmptCleanup = () => {
            mptEngine.onPosition = null;
            mptEngine.onPositionTick = null;
            mptEngine.onEnded = null;
            mptEngine.stop();
          };
          // Warm the cached reference for zero-latency forcePosition seeks
          getLibopenmptSync();

          // A freshly loaded module starts at tempo/pitch factor 1: give it the
          // tracker pitch slider (and its Key Lock) as the store holds them.
          if (!this.isDJDeck) {
            void import('./PatternScheduler').then(({ getPatternScheduler }) => {
              if (gen === this._playGeneration) getPatternScheduler().reapplyGlobalPitch();
            }).catch(() => { /* scheduler not loadable here */ });
          }

          // Wire SynthEffectProcessor for tick-level effects on replaced instruments.
          // Always created (even if no instruments replaced yet) so mid-playback
          // replacements get tick-level effects immediately.
          try {
            const { SynthEffectProcessor } = await import('./replayer/SynthEffectProcessor');
            if (gen !== this._playGeneration) return;
            const replayer = this;
            this._synthEffectProcessor = new SynthEffectProcessor({
              getReplacedInstruments: () => replayer._replacedInstruments,
              getPatternCell: (channel: number, row: number) => {
                const storePatterns = useTrackerStore.getState().patterns;
                const patternNum = replayer.song?.songPositions[replayer.songPos];
                if (patternNum == null) return null;
                const pat = storePatterns[patternNum];
                return pat?.channels[channel]?.rows[row] ?? null;
              },
              getChannelCount: () => replayer.channels.length,
              getEditorMode: () => useFormatStore.getState().editorMode ?? null,
              applySynthFrequency: (instrumentId, frequency, channelIndex, rampTime, time) => {
                try { getToneEngine().applySynthFrequency(instrumentId, frequency, channelIndex, rampTime, time); }
                catch { /* ToneEngine not ready */ }
              },
              noteVolumeIsVelocity: (instrumentId) =>
                noteVolumeIsVelocity(replayer.instrumentMap.get(instrumentId)?.synthType),
              getInstrumentDefaultVolume: (instrumentId) =>
                replayer.instrumentMap.get(instrumentId)?.metadata?.modPlayback?.defaultVolume ?? 64,
              setChannelGain: (channelIndex, gain, time) => {
                const ch = replayer.channels[channelIndex];
                if (ch?.gainNode) {
                  try { ch.gainNode.gain.setValueAtTime(gain, time); }
                  catch { /* ignored */ }
                }
                // The channel's own volume for its live voices and its per-channel synth lane:
                // never the instrument's output level, which other channels share.
                try { getToneEngine().setChannelVolume(channelIndex, gain <= 0 ? -Infinity : Tone.gainToDb(gain), time); }
                catch { /* ToneEngine not ready */ }
              },
              getChannelBaseFrequency: (channelIndex) => {
                try { return getToneEngine().getChannelLastNoteFrequency(channelIndex); }
                catch { return 0; }
              },
              getChannelInstrumentId: (channelIndex) => {
                const ch = replayer.channels[channelIndex];
                if (!ch) return 0;
                return typeof ch.instrument === 'number' ? ch.instrument
                  : ch.instrument != null && typeof ch.instrument === 'object' && 'id' in ch.instrument
                    ? (ch.instrument as { id: number }).id : 0;
              },
              setChannelPan: (channelIndex, pan) => {
                const ch = replayer.channels[channelIndex];
                if (!ch?.panNode) return;
                try { ch.panNode.pan.setValueAtTime((pan - 128) / 128, Tone.now()); }
                catch { /* ignored */ }
              },
              retriggerNote: (channelIndex, time) => {
                const ch = replayer.channels[channelIndex];
                if (!ch) return;
                const inst = typeof ch.instrument === 'object' && ch.instrument !== null
                  ? (ch.instrument as InstrumentConfig) : null;
                if (!inst?.synthType || inst.synthType === 'Sampler') return;
                if (replayer.isChannelMuted(channelIndex)) return;
                try {
                  const velocity = noteVolumeIsVelocity(inst.synthType) ? ch.currentVelocity ?? 1 : 1;
                  getToneEngine().triggerNote(inst.id, ch.lastPlayedNoteName ?? 'C4', 0, time, velocity, inst, false, false, channelIndex);
                } catch { /* ignored */ }
              },
              triggerDelayedNote: (channelIndex, xmNote, instrumentId, volume, time) =>
                replayer.playDelayedNote(channelIndex, xmNote, instrumentId, volume, time),
            });
            mptEngine.onPositionTick = (audioTime, row, order, speed, tempo) => {
              replayer._synthEffectProcessor?.process(audioTime, row, order, speed, tempo);
            };
            _log('[TrackerReplayer] SynthEffectProcessor wired');
          } catch (err) {
            _warn('[TrackerReplayer] SynthEffectProcessor init failed:', err);
          }

          _log('[TrackerReplayer] Using libopenmpt for playback, suppressNotes =', this._suppressNotes,
            'replacedInstruments =', this._replacedInstruments.size);
          return;
        }
        _warn('[TrackerReplayer] libopenmpt unavailable, falling back to ToneEngine');
      } catch (err) {
        _warn('[TrackerReplayer] libopenmpt failed, falling back to ToneEngine:', err);
        this.useLibopenmptPlayback = false;
      }
    }

    // ── AdPlug streaming: use AdPlug WASM for audio, replayer for display ────
    // Same approach as UADE editable: AdPlug renders perfect audio via OPL
    // emulation, the replayer ticks forward for pattern cursor display.
    if (this.song.adplugFileData && !this.useWasmSequencer && !this.useLibopenmptPlayback) {
      try {
        const { getAdPlugPlayer } = await import('@/lib/import/AdPlugPlayer');
        if (gen !== this._playGeneration) return;
        const adplugPlayer = getAdPlugPlayer();
        const { adplugLoadArgs } = await import('@/lib/export/CmfExporter');
        if (gen !== this._playGeneration) return;
        const { radPositionOf } = await import('@/lib/import/formats/radFormat');
        if (gen !== this._playGeneration) return;
        const [adplugFile, adplugName, adplugCompanions, adplugTicksPerRow] = await adplugLoadArgs(this.song, this.song.adplugFileData);
        if (gen !== this._playGeneration) return;
        const positionOf = radPositionOf(new Uint8Array(adplugFile));
        const ok = await adplugPlayer.load(adplugFile, adplugName, adplugCompanions, true, adplugTicksPerRow);
        if (gen !== this._playGeneration) return;

        if (ok) {
          // The worklet loads the file's default tune; play the one the grid was built for (live subsong switch).
          const tune = this.song.fileSubsongs?.current;
          if (tune !== undefined) adplugPlayer.rewind(tune);
          this.useAdPlugStreaming = true;
          this._suppressNotes = true;

          // Register AdPlug as the active WASM engine for mute/solo support.
          this._activeWasmEngine = adplugPlayer;

          // Mark dispatch active so the TS scheduler is skipped
          this.coordinator.markDispatchActive();

          // Subscribe to position updates from the streaming player.
          // Use dispatchEnginePosition() — same path as libopenmpt/Furnace —
          // which computes stable, theoretical row duration from BPM/speed
          // and handles latency compensation, hybrid notes, VU, automation.
          adplugPlayer.onPosition = (fileOrder: number, row: number, audioTime?: number) => {
            if (!this.playing || !this.song) return;
            const order = positionOf(fileOrder);
            if (order >= 0 && order < (this.song.songPositions?.length ?? 0)) {
              this.coordinator.dispatchEnginePosition(row, order, audioTime, true);
            }
          };

          // Subscribe to per-channel levels for VU meters
          // Note starts are the OPL key-ons the replayer counts, held until heard like the other worklet engines.
          adplugMeterFeed.clearHeld();
          adplugPlayer.onChannelLevels = (report, ctx) => adplugMeterFeed.reportFromWorklet(report, ctx);

          // Subscribe to live channel notes — fill pattern grid during playback.
          // This enriches the statically-extracted pattern data with real-time
          // note/instrument/effect data from the player's internal state.
          adplugPlayer.onChannelNotes = (notes, order, row) => {
            // A grid read from the file itself is complete: an empty cell is empty.
            if (!this.playing || !this.song || this.song.uadePatternLayout || this.song.radFileData) return;
            const patIdx = this.song.songPositions?.[order];
            if (patIdx == null || patIdx < 0) return;
            const isEmpty = (c: { note: number; instrument: number } | undefined) => !c || (c.note === 0 && c.instrument === 0);
            const live = useTrackerStore.getState().patterns[patIdx];
            if (!live || row < 0 || row >= live.length) return;
            const fills = notes.filter((n) => n.trigger && n.note > 0 && n.ch < live.channels.length && isEmpty(live.channels[n.ch].rows[row]));
            if (fills.length === 0) return;
            // Store patterns are frozen immer state: write through a draft, never in place.
            useTrackerStore.setState((state) => {
              const pattern = state.patterns[patIdx];
              if (!pattern) return;
              for (const n of fills) {
                if (!isEmpty(pattern.channels[n.ch]?.rows[row])) continue;
                setCellInPattern(pattern, n.ch, row, {
                  note: n.note as any,
                  instrument: n.inst as any,
                  volume: n.vol > 0 ? (0x10 + Math.min(n.vol, 63)) as any : 0 as any,
                  effTyp: n.effTyp as any,
                  eff: n.eff as any,
                });
              }
            });
          };

          // Wire onEnded so we stop when the song finishes — prevents
          // the pattern from continuing to scroll after playback ends.
          adplugPlayer.onEnded = () => {
            _log('[TrackerReplayer] AdPlug song ended');
            this.stop();
          };

          _log('[TrackerReplayer] Using AdPlug streaming for audio, suppressNotes = true');
        } else {
          _warn('[TrackerReplayer] AdPlug streaming failed to load');
        }
      } catch (err) {
        _warn('[TrackerReplayer] AdPlug streaming failed:', err);
        this.useAdPlugStreaming = false;
      }
    }

    // Phase 5.3: WASM-backed formats no longer need the TS scheduler.
    // Display state, hybrid notes, VU meters, and automation curves all
    // flow through coordinator.dispatchEnginePosition (driven by the
    // engine's own position callback). Skip startScheduler entirely when
    // an engine actually wired a position-update subscription.
    //
    // Gating on hasActiveDispatch (not _suppressNotes) is critical: some
    // UADE-backed formats (FC, JAM variants, etc.) play through UADE but
    // don't have uadeFirstTick set, so no position subscription gets wired.
    // Those songs need the TS scheduler to drive VU/automation/display
    // state even though _suppressNotes is true.
    // A registry engine reporting its own position, under the TS scheduler: its rows fire the meters.
    if (!this.isDJDeck) this.driveMetersFromEngineRows(this._suppressNotes && !this.coordinator.hasActiveDispatch && engineSubscriptionCount() > 0);
    if (this.coordinator.hasActiveDispatch) {
      _playLog('skipping TS scheduler (engine driving position dispatch)');
      this._hasPlayedOnce = true;
      return;
    }

    _playLog('startScheduler (total)');
    this.startScheduler();
    this._hasPlayedOnce = true;
  }

  /**
   * Stopped, the transport holds the start speed/BPM the next Play reads (usePatternPlayback): Fxx moved it
   * while playing, so it goes back to the song's start, except a speed / BPM the user typed while playing,
   * which is that start from now on.
   */
  private settleStartTempo(): void {
    if (!this.song) return;
    this.noteTransportEdits();
    if (this._editedStartSpeed !== null) this.song.initialSpeed = this._editedStartSpeed;
    if (this._editedStartBpm !== null) this.song.initialBPM = this._editedStartBpm;
    this._editedStartSpeed = this._editedStartBpm = null;
    const transport = useTransportStore.getState();
    if (transport.speed !== this.song.initialSpeed) transport.setSpeed(this.song.initialSpeed);
    if (transport.bpm !== this.song.initialBPM) transport.setBPM(this.song.initialBPM);
    this._transportSpeedSeen = this.song.initialSpeed;
    this._transportBpmSeen = this.song.initialBPM;
  }

  /** Stop and drop the SID / SID Factory II engines this replayer holds. */
  private releaseSidEngines(): void {
    this.sidSeek = null;
    if (this.c64SidEngine) stopC64SidEngine(this.c64SidEngine);
    this.c64SidEngine = null;
    this.sf2Engine?.dispose();
    this.sf2Engine = null;
  }

  stop(preservePosition = true, skipNativeStop = false): void {
    // Add and multiply lanes give their knobs back first, so the flush below stores the knob, not the lane's result.
    getAutomationPlayer().releaseLanes();
    if (!this.isDJDeck) releasePadLanes();
    // Lane playback moved master effect nodes without store writes; settle the store on them.
    flushMasterFxLaneValues();
    // Sync transport store to the last visually-displayed row before stopping.
    // The pattern editor reads currentRow from the store when stopped (line 1134
    // of the pattern editor). Use lastDequeuedState (what was on screen) rather
    // than pattPos (which is ahead due to look-ahead scheduling).
    // preservePosition=false skips this (used by loadSong — a preparation stop
    // that should not overwrite the position saved by the user's stop action).
    if (this.playing && preservePosition) {
      // Drain the ring buffer up to NOW to get the most current audible position,
      // not the stale lastDequeuedState from the previous rAF frame.
      this.getStateAtTime(Tone.now());
      // For WASM engines (JamCracker etc.), prefer the WASM position store
      // which tracks the engine's actual position. The replayer's lastDequeuedState
      // is stale (row 0) because no notes were scheduled.
      const wasmPos = useWasmPositionStore.getState();
      const lastVisual = this.coordinator.stateRing.getLastDequeued();
      const stopRow = wasmPos.active ? wasmPos.row : (lastVisual ? lastVisual.row : this.pattPos);
      useTransportStore.getState().setCurrentRow(stopRow);
      // Move the editing cursor to the stop position so the pattern editor
      // doesn't jump back to the pre-play cursor position on stop.
      // Set cursor directly (not moveCursorToRow which would trigger a seek).
      const cursorState = useCursorStore.getState();
      if (playheadOwnsCursor()) useCursorStore.setState({ cursor: { ...cursorState.cursor, rowIndex: stopRow } });
      if (!this.isDJDeck) this.settleStartTempo();
    }

    this.playing = false;
    if (!this.isDJDeck) patternMixFollower.reset();
    this._playGeneration++; // Invalidate any in-flight async play()
    if (!this.isDJDeck && this._engineRowMeters) this.driveMetersFromEngineRows(false);

    // The native data of a composed Neo Geo song lives for one play only (re-derived at the next).
    this.stopDerivedWatch();
    if (this._derivedNeoGeo) {
      if (this.song) { delete this.song.furnaceNative; delete this.song.furnaceSamples; }
      this._derivedNeoGeo = null;
    }

    if (this._extClockChip) {
      const ext = this._extClockChip;
      this._extClockChip = null;
      ext.cleanup();
      ext.engine.seqStop();
      ext.engine.reset(); // silence all chip voices immediately
    }

    // Stop WASM sequencer if active
    if (this.useWasmSequencer) {
      this.useWasmSequencer = false;
      if (this._seqPositionUnsub) {
        this._seqPositionUnsub();
        this._seqPositionUnsub = null;
      }
      try {
        // Use cached import — post seqStop directly to the worklet
        import('@engine/furnace-dispatch/FurnaceDispatchEngine').then(({ FurnaceDispatchEngine }) => {
          const eng = FurnaceDispatchEngine.getInstance();
          eng.seqStop();
          eng.reset(); // silence all chip voices immediately
        });
      } catch { /* ignored */ }
    }

    // Channel volumes the synth effects set live on the engine's per-channel lanes; clear them
    // so nothing from this song carries into the next.
    try { getToneEngine().resetChannelVolumes(); } catch { /* engine not built */ }

    // Stop libopenmpt playback if active — synchronous to avoid race with next play()
    if (this.useLibopenmptPlayback) {
      this.useLibopenmptPlayback = false;
      // Reset SynthEffectProcessor
      if (this._synthEffectProcessor) {
        this._synthEffectProcessor.reset();
        this._synthEffectProcessor = null;
      }
      if (this._libopenmptCleanup) {
        this._libopenmptCleanup();
        this._libopenmptCleanup = null;
      }
    }

    // Stop AdPlug streaming player if active
    if (this.useAdPlugStreaming) {
      this.useAdPlugStreaming = false;
      this._suppressNotes = false;
      if (this._adplugPositionUnsub) {
        this._adplugPositionUnsub();
        this._adplugPositionUnsub = null;
      }
      try {
        import('@/lib/import/AdPlugPlayer').then(({ getAdPlugPlayer }) => {
          const p = getAdPlugPlayer();
          p.onPosition = null;
          p.onChannelLevels = null;
          adplugMeterFeed.clearHeld();
          p.onChannelNotes = null;
          p.onEnded = null;
          p.stop();
        });
      } catch { /* ignored */ }
    }

    // Clear the scheduler interval
    if (this.schedulerTimerId !== null) {
      clearInterval(this.schedulerTimerId);
      this.schedulerTimerId = null;
    }
    this.sidSeek = null;

    // Stop routed native engines (UADE/Hively/SID/MusicLine/JamCracker)
    if (!skipNativeStop) {
      this.c64SidEngine = stopNativeEngines(this.song, this.routedNativeEngines, this.c64SidEngine);
      if (this.sf2Engine) {
        this.sf2Engine.dispose();
        this.sf2Engine = null;
      }
    }

    // Clean up HVL position subscription
    if (this._hvlPositionUnsub) {
      this._hvlPositionUnsub();
      this._hvlPositionUnsub = null;
    }
    this.hivelyEngine = null;

    // Clean up MusicLine position subscription
    if (this._mlPositionUnsub) {
      this._mlPositionUnsub();
      this._mlPositionUnsub = null;
    }
    if (this._klysPositionUnsub) {
      this._klysPositionUnsub();
      this._klysPositionUnsub = null;
    }
    if (this._scPositionUnsub) {
      this._scPositionUnsub();
      this._scPositionUnsub = null;
    }
    this._sunvoxClock?.unsubscribe();
    this._sunvoxClock = null;

    // Clean up UADE composite cleanup (position, Paula log, deferred capture,
    // TFMX channel — all rolled into the unsubscribe returned from
    // UADEEngine.subscribeToCoordinator).
    if (this._uadePositionUnsub) {
      this._uadePositionUnsub();
      this._uadePositionUnsub = null;
      // TFMX path drives FormatPlaybackPlaying — clear it on stop in case it
      // was set. Cheap no-op for non-TFMX UADE songs.
      setFormatPlaybackPlaying(false);
    }
    // Furnace WASM seq cleanup is now part of _seqPositionUnsub (composite
    // returned by FurnaceDispatchEngine.startWithCoordinator).
    // Clean up automation capture sync
    this.coordinator.stopCaptureSync();
    resetCaptureSync();

    this.furnaceTick.reset();
    this.snesFir = new SnesFirBlender(SNES_FIR_PRESETS[0].taps);
    this.furnaceTickChannels.clear();

    // Stop all channels (release synth notes + stop sample players)
    for (let i = 0; i < this.channels.length; i++) {
      this.stopChannel(this.channels[i], i);
      this.releaseSunVoxRouted(i, 0);
    }

    // Hybrid notes wait up to HYBRID_LOOKAHEAD_SEC in the synth's own queue (DB-303 worklet
    // eventQueue). The note-off above cannot cancel a note-on queued after it, so drop the queues.
    if (this._replacedInstruments.size > 0) {
      const engine = getToneEngine();
      for (const id of this._replacedInstruments) {
        for (const inst of engine.instancesOf(id)) {
          const releaseAll = (inst as { releaseAll?: () => void }).releaseAll;
          if (typeof releaseAll === 'function') {
            try { releaseAll.call(inst); } catch { /* ignored */ }
          }
        }
      }
    }

    // Cancel any scheduled VU meter triggers (look-ahead scheduling enqueues callbacks
    // into Tone.Draw that would otherwise fire after stop, causing lingering VU bouncing)
    try {
      Tone.getDraw().cancel(0);
    } catch { /* ignored */ }

    // Clear all pending channel trigger levels so VU meters read zero immediately
    try {
      const engine = getToneEngine();
      engine.clearChannelTriggerLevels();
    } catch { /* ignored */ }

    // Flush the per-channel oscilloscope store so stale ring-buffer samples
    // stop redrawing in the visualizer after stop. ~60 engines write to this
    // store via updateChannelData; only 4 call .clear() themselves (UADE,
    // Hively, libopenmpt, Furnace-dispatch). Centralising here covers the
    // rest.
    try {
      useOscilloscopeStore.getState().clear();
    } catch { /* ignored */ }

    // Keep position — don't reset songPos/pattPos so playback resumes where it stopped
    this.currentTick = 0;
    this.lastGrooveTemplateId = 'straight';
    this.lastSwingAmount = 100;
    this.lastGrooveSteps = 2;

    // Clear audio-synced state queue
    this.clearStateQueue();

    // Cancel any pending throttled row updates
    cancelPendingRowUpdate();
  }

  pause(): void {
    // SunVox starts at any line: stop it here, resume() plays on from the row it reached.
    if (this._sunvoxClock) {
      this.stop(false);
      return;
    }
    // Clear the scheduler interval
    if (this.schedulerTimerId !== null) {
      clearInterval(this.schedulerTimerId);
      this.schedulerTimerId = null;
    }
    this.playing = false;
    if (!this.isDJDeck) releasePadLanes();
    // A tied note has no gate end of its own (triggerNote), so it would sound through the pause.
    this.channels.forEach((ch, i) => { if (ch.previousTieFlag) this.stopChannel(ch, i); });

    // Pause WASM sequencer
    if (this.useWasmSequencer) {
      import('@engine/furnace-dispatch/FurnaceDispatchEngine').then(({ FurnaceDispatchEngine }) => {
        FurnaceDispatchEngine.getInstance().seqStop();
      }).catch(() => {});
    }

    // Pause libopenmpt
    if (this.useLibopenmptPlayback) {
      import('@engine/libopenmpt/LibopenmptEngine').then(({ LibopenmptEngine }) => {
        if (LibopenmptEngine.hasInstance()) LibopenmptEngine.getInstance().pause();
      }).catch(() => {});
    }

    // Pause routed native engines (UADE/Hively) on pause
    pauseNativeEngines(this.routedNativeEngines);
  }

  resume(): void {
    if (this.song && !this.playing) {
      if (this.sunvoxLine() !== undefined) {
        void this.play();
        return;
      }
      this.playing = true;

      // Resume WASM sequencer from current position
      if (this.useWasmSequencer) {
        import('@engine/furnace-dispatch/FurnaceDispatchEngine').then(({ FurnaceDispatchEngine }) => {
          FurnaceDispatchEngine.getInstance().seqPlay(this.songPos, this.pattPos);
        }).catch(() => {});
        return;
      }

      // Resume libopenmpt playback
      if (this.useLibopenmptPlayback) {
        import('@engine/libopenmpt/LibopenmptEngine').then(({ LibopenmptEngine }) => {
          if (LibopenmptEngine.hasInstance()) LibopenmptEngine.getInstance().resume();
        }).catch(() => {});
        return;
      }

      // Restart WASM playback for HVL/AHX
      resumeNativeEngines(this.routedNativeEngines, this._muted);

      this.startScheduler();
    }
  }

  private startScheduler(): void {
    // BassoonTracker architecture: initialize a continuous timeline that NEVER
    // references Tone.now() again. The `time` variable only ever advances via
    // `+= tickInterval`. Pattern boundaries, breaks, jumps — none of them
    // touch the timeline. This makes cumulative drift impossible.
    this.nextScheduleTime = Tone.now() + 0.02;
    this.totalRowsProcessed = 0;
    this.totalTicksProcessed = 0;

    const schedulerTick = () => {
      if (!this.playing || this.sidSeek) return;
      this._songEndFiredThisBatch = false;

      const scheduleUntil = Tone.now() + this.scheduleAheadTime;
      const transportState = useTransportStore.getState();
      // PERF: Cache for reuse in processTick/triggerNote (avoids 3-4 extra getState calls)
      this._cachedTransportState = transportState;

      // Sync groove/swing parameters (never touches timeline)
      if (transportState.grooveTemplateId !== this.lastGrooveTemplateId ||
          transportState.swing !== this.lastSwingAmount ||
          transportState.grooveSteps !== this.lastGrooveSteps) {
        if (typeof window !== 'undefined' && (window as unknown as { GROOVE_DEBUG?: boolean }).GROOVE_DEBUG) {
          console.log(`[Groove] template changed: "${this.lastGrooveTemplateId}" → "${transportState.grooveTemplateId}" swing=${transportState.swing} steps=${transportState.grooveSteps}`);
        }
        this.lastGrooveTemplateId = transportState.grooveTemplateId;
        this.lastSwingAmount = transportState.swing;
        this.lastGrooveSteps = transportState.grooveSteps;
      }

      // Sync BPM from UI (takes effect on next tick naturally)
      if (Math.abs(transportState.bpm - this.bpm) > 0.1) {
        this.bpm = transportState.bpm;
      }
      // Note: speed is NOT synced from UI — it's controlled by Fxx effects
      // and speed2 alternation within the replayer itself.

      // Fill the lookahead buffer — BassoonTracker pattern:
      // Schedule all ticks whose time falls within the look-ahead window.
      // `nextScheduleTime` is a continuous accumulator that never resets.
      while (this.nextScheduleTime < scheduleUntil && this.playing) {
        this.processTick(this.nextScheduleTime);

        // Advance timeline by one tick interval.
        // If BPM changed during processTick (Fxx effect), the new interval
        // takes effect immediately for the next tick — no reset needed.
        // DJ nudge: apply temporary BPM offset for beat matching
        // Tempo multiplier: per-deck pitch slider scales BPM (DJ mode)
        // C64 SID: the instrument's Speed knob plays the tune faster, the rows go with it.
        const effectiveBPM = (this.bpm + this.nudgeOffset) * this.tempoMultiplier * (this.c64SidEngine?.getSongSpeed() ?? 1);
        const tickInterval = 2.5 / effectiveBPM;
        this.nextScheduleTime += tickInterval;
      }
    };

    // Initial fill, then keep filling every 15ms
    schedulerTick();
    this.schedulerTimerId = setInterval(schedulerTick, this.schedulerInterval * 1000);
  }

  private calculateGrooveOffset(row: number, rowDuration: number, state: { grooveTemplateId: string; swing: number; grooveSteps: number }): number {
    const grooveTemplate = GROOVE_MAP.get(state.grooveTemplateId);

    if (grooveTemplate && grooveTemplate.id !== 'straight') {
      // For TEMPLATES: swing is 0-200 where 100 = full template effect
      // This allows scaling the template groove up or down
      const templateIntensity = state.swing / 100;
      // grooveSteps = total cycle length in rows. stride = grooveSteps / template.values.length.
      // e.g. grooveSteps=2, boom-bap(4 vals): stride=1 (natural 16th speed, cycle=4 rows)
      //      grooveSteps=8, boom-bap(4 vals): stride=2 (8th note, cycle=8 rows)
      //      grooveSteps=32, boom-bap(4 vals): stride=8 (cycle=32 rows)
      const stride = Math.max(1, Math.round(state.grooveSteps / grooveTemplate.values.length));
      const stretchedRow = Math.floor(row / stride);
      const offset = getGrooveOffset(grooveTemplate, stretchedRow, rowDuration) * templateIntensity;
      if (typeof window !== 'undefined' && (window as unknown as { GROOVE_DEBUG?: boolean }).GROOVE_DEBUG) {
        console.log(`[Groove] row=${String(row).padStart(2)} template="${state.grooveTemplateId}" stride=${stride} intensity=${templateIntensity.toFixed(2)} offset=${(offset * 1000).toFixed(2)}ms rowDur=${(rowDuration * 1000).toFixed(1)}ms`);
      }
      return offset;
    }
    // Straight template or no template = no timing offset.
    // The legacy manual-swing path that was here applied offsets whenever swing ≠ 100,
    // which caused every other row to be shifted even when the user selected "straight".
    return 0;
  }

  // ==========================================================================
  // TICK PROCESSING - THE HEART OF THE REPLAYER
  // ==========================================================================

  private processTick(time: number): void {
    if (!this.song || !this.playing) return;

    this.totalTicksProcessed++;

    // Per-channel path: each channel advances at its own speed (MusicLine Editor)
    if (this.song.channelTrackTables && this.accessor.getMode() === 'classic') {
      this.processTickPerChannel(time);
      return;
    }

    // Handle pattern delay (legacy MOD behavior — skips entire tick)
    if (!this.useXMPeriods && this.patternDelay > 0) {
      this.patternDelay--;
      return;
    }

    // --- Groove & Swing Support ---
    // PERF: Use cached state from scheduler tick (avoids redundant getState())
    const transportState = this._cachedTransportState ?? useTransportStore.getState();

    // BPM sync from UI is handled by the grooveChanged detector in schedulerTick
    // (checks every 15ms with >0.1 threshold). We do NOT sync here because
    // any mismatch triggers bpmBefore !== this.bpm in the while loop, causing
    // a baseline reset that can accumulate timing errors over long playback.
    // Speed is controlled by Fxx effects during playback, don't override from UI

    const tickInterval = 2.5 / this.bpm;
    let safeTime = time;

    // Apply groove/swing to Tick 0 only
    if (this.currentTick === 0) {
      const rowDuration = tickInterval * this.speed;
      safeTime += this.calculateGrooveOffset(this.pattPos, rowDuration, transportState);
    }

    // Apply micro-timing jitter (Humanization)
    if (transportState.jitter > 0) {
      const jitterMs = (transportState.jitter / 100) * 0.01;
      const jitterOffset = (Math.random() * 2 - 1) * jitterMs;
      safeTime += jitterOffset;
    }

    // Get current pattern (classic path) or use accessor for native formats
    const useNativeAccessor = this.accessor.getMode() !== 'classic';
    const patternNum = this.song.songPositions[this.songPos];
    const pattern = useNativeAccessor ? null : this.song.patterns[patternNum];
    if (!useNativeAccessor && !pattern) return;

    // Queue display state for audio-synced UI (tick 0 = start of row)
    // Use swung time (safeTime) so visual follows the same timing as audio
    // The ring holds HEARD times (audioLatency.ts): the scheduled time plus the output latency, as the
    // engine-driven path queues through PlaybackCoordinator.dispatchEnginePosition.
    if (this.currentTick === 0) {
      // A whole-song SID plays through a script-processor buffer: its rows are heard one buffer later.
      const renderLatency = this.c64SidEngine?.getRenderLatencySec() ?? 0;
      const heardTime = safeTime + renderLatency + outputLatencySec(this.coordinator.context.audioContext);
      this.queueDisplayState(heardTime, this.pattPos, patternNum, this.songPos, 0, tickInterval * this.speed);
      // A WASM engine with no position callback (Ron Klaren, ...) plays under this scheduler: no triggerNote and no
      // dispatchEnginePosition fire its meters, so the row's notes do (engine-driven songs never reach processTick).
      if (!this._engineRowMeters) this.triggerVUMetersForRow(heardTime);
    }

    // Note processing: when no WASM engine is active (_suppressNotes = false),
    // the TS scheduler drives note triggering for synth instruments. WASM-backed
    // formats handle notes via fireHybridNotesForRow() from engine callbacks.
    if (!this._suppressNotes && this.currentTick === 0) {
      // The TS scheduler is the only row clock here (no engine dispatches
      // positions), so curve automation runs from it too.
      this.applyAutomationForRow({ time: safeTime, duration: tickInterval * this.speed });
      this.processRowForSynths(safeTime);
      this.fireScratchEffectsForRow(safeTime);
    }
    if (!this._suppressNotes) {
      this.stepFurnaceTicks(safeTime);
      this.stepChipMacros(safeTime);
    }

    // Notify tick processing
    if (this.onTickProcess) {
      this.onTickProcess(this.currentTick, this.pattPos);
    }

    // Advance tick counter
    this.currentTick++;
    if (this.currentTick >= this.speed) {
      this.currentTick = 0;

      // Furnace groove: cycle through groove table tick counts per row
      if (this.activeGroove !== null) {
        this.groovePos = (this.groovePos + 1) % this.activeGroove.length;
        this.speed = this.activeGroove[this.groovePos];
      }
      // Furnace speed alternation: alternate between speed1 and speed2 each row
      else if (this.speed2 !== null) {
        if (this.speedAB) {
          this.speed = this.speed2;
          this.speedAB = false;
        } else {
          this.speed = this.song!.initialSpeed;
          this.speedAB = true;
        }
      }

      this.advanceRow();
    }
  }

  /**
   * Every tick of one row of the Furnace cell effects, scheduled from the row's start time.
   * For the engine-driven path, which gets one callback per row and no per-tick callback: without
   * this an arpeggio (0xy) never leaves its base note.
   */
  private stepFurnaceTicksForRow(time: number): void {
    if (this.furnaceTickChannels.size === 0) return;
    const tickInterval = 2.5 / this.bpm;
    for (let tick = 0; tick < this.speed; tick++) this.stepFurnaceTicks(time + tick * tickInterval);
  }

  /** One tick of the macros stored with this song's MAME chip instruments. */
  private stepChipMacros(time: number): void {
    for (const config of this.instrumentMap.values()) {
      if (!config.parameters?.macros) continue;
      getToneEngine().processInstrumentTicks(time, this.instrumentMap);
      return;
    }
  }

  /** One tick of the Furnace cell effects on every chip channel routeRowToChip has seen. */
  private stepFurnaceTicks(time: number): void {
    if (this.furnaceTickChannels.size === 0) return;
    const engine = getToneEngine();
    for (const [chIndex, instId] of this.furnaceTickChannels) {
      const config = this.instrumentMap.get(instId);
      if (!config || this.isChannelMuted(chIndex)) continue;
      for (const c of this.furnaceTick.tick(chIndex)) {
        engine.applyFurnaceChipCommand(config.id, chIndex, config, c.cmd, c.val1, c.val2, time);
      }
    }
  }

  /**
   * Queue a display state for audio-synced UI updates.
   * Delegates to the PlaybackCoordinator's ring buffer.
   */
  private queueDisplayState(time: number, row: number, pattern: number, position: number, tick: number, duration: number = 0): void {
    this.coordinator.queueDisplayState(time, row, pattern, position, tick, duration);
    // As publishSchedulerRow: once a registry engine reports its own rows, the scheduler's nominal ones are not heard.
    if (this._engineRowMeters && this._lastEngineMeterRow >= 0) return;
    const audioTime = time - outputLatencySec(this.coordinator.context.audioContext);
    this.onRowAudio?.(row, audioTime);
    this.onRowStart?.({ row, position, audioTime, durationSec: duration, onAudioClock: true });
  }

  /**
   * Get display state for audio-synced UI rendering (BassoonTracker pattern).
   * Call this in the render loop with audioContext.currentTime + lookahead.
   * Returns the most recent state that should be displayed at the given time.
   * @param time Web Audio time
   * @param peek If true, just look at the state at that time without dequeuing older states
   */
  public getStateAtTime(time: number, peek: boolean = false): DisplayState | null {
    return this.coordinator.getStateAtTime(time, peek);
  }

  /** Clear the state queue (called on stop/reset). Keeps lastDequeuedState. */
  private clearStateQueue(): void {
    this.coordinator.stateRing.clear();
  }

  /**
   * Refresh the coordinator's playback context with the replayer's current
   * songPositions / bpm / speed / hybrid hook. Called from play() right before
   * any engine subscription is wired up. The coordinator reads from this on
   * every dispatchEnginePosition() call.
   */
  private syncCoordinatorContext(): void {
    if (!this.song) return;
    this.coordinator.context.songPositions = this.song.songPositions;
    this.coordinator.context.bpm = this.bpm;
    this.coordinator.context.speed = this.speed;
    this.coordinator.context.fireHybridNotes = (time) => this.fireHybridNotesForRow(time);
    this.coordinator.context.triggerVUMeters = (time) => {
      this.triggerVUMetersForRow(time);
      // processTick replays Xnn for the TS scheduler; this is the engine-driven row.
      if (this._suppressNotes) this.fireScratchEffectsForRow(time);
    };
    this.coordinator.context.applyAutomation = (timing) => this.applyAutomationForRow(timing);
    this.coordinator.context.audioContext = Tone.getContext().rawContext as AudioContext;
    this.coordinator.context.enforceLoop = (position) => this.enforcePatternLoopOnEngine(position);
    // songPos / pattPos already live on coordinator (mirrored via accessor)
  }

  /**
   * Handle note release for macros
   */
  private releaseMacros(ch: ChannelState): void {
    ch.macroReleased = true;
  }

  // ==========================================================================
  // VOICE CONTROL
  // ==========================================================================

  /**
   * Whether notes for a tracker channel are silenced right now. DJ decks keep a
   * per-replayer bitmask (bit N set = channel N audible) so each deck is
   * independent; the tracker view asks ToneEngine's global mute/solo state.
   * Every path that fires a note for a channel (row trigger, E9x/Rxy retrigger,
   * EDx note delay) has to ask this, or a muted channel keeps sounding.
   */
  isChannelMuted(channelIndex: number): boolean {
    if (this.isDJDeck) return (this.channelMuteMask & (1 << channelIndex)) === 0;
    return getToneEngine().isChannelMuted(channelIndex);
  }

  /**
   * Seconds a synth note's gate stays open within its (last) row.
   * A real 303 lowers the gate at 50-80% of the step: 80% keeps the gate low before the next row, so notes do not
   * slide by accident. A row that slides into the next note overlaps it by 5%, which guarantees the legato.
   */
  private synthGateSeconds(instrument: InstrumentConfig, slidesIntoNext: boolean): number {
    const rowDuration = (2.5 / this.bpm) * this.speed;
    const is303Synth = instrument.synthType === 'TB303' || instrument.synthType === 'Buzz3o3';
    return rowDuration * (is303Synth && !slidesIntoNext ? 0.8 : 1.05);
  }

  /** Where 9xx starts the note of this row, in samples. 900 repeats the last parameter of the channel. */
  private rowSampleOffset(ch: ChannelState, row: TrackerCell, effect: number, param: number): number {
    // Furnace and native formats number their effects differently: 9 is not a sample offset there
    if (this.song?.furnaceNative || this.flow.native) return 0;
    const columns = [[effect, param], [row.effTyp2, row.eff2], [row.effTyp3, row.eff3], [row.effTyp4, row.eff4],
      [row.effTyp5, row.eff5], [row.effTyp6, row.eff6], [row.effTyp7, row.eff7], [row.effTyp8, row.eff8]];
    const cell = columns.find(([typ]) => typ === 0x09);
    if (!cell) return 0;
    if (cell[1]) ch.sampleOffsetMemory = cell[1];
    return (ch.sampleOffsetMemory ?? 0) * 256;
  }

  private triggerNote(ch: ChannelState, time: number, sampleOffset: number, channelIndex?: number, accent?: boolean, slideActive?: boolean, currentRowSlide?: boolean, hammer?: boolean, volumeOnLane = false, tie = false): void {
    // Skip note trigger if channel is muted.
    // slideActive = from PREVIOUS row's slide flag, determines pitch glide behavior
    // currentRowSlide = CURRENT row's slide flag, determines gate timing (sustain into next note)
    if (channelIndex !== undefined && this.isChannelMuted(channelIndex)) return;

    const safeTime = time ?? Tone.now();

    // Stop the current active player at the new note's start time
    // Uses pool: old player stops, we switch to the next pooled player
    if (ch.player) {
      try {
        ch.player.stop(safeTime);
      } catch {
        // Player might already be stopped
      }
    }

    // Reset macro state on note trigger
    ch.macroPos = 0;
    ch.macroReleased = false;
    ch.macroPitchOffset = 0;
    ch.macroArpNote = 0;

    // Reset synth pitch offset on new note
    ch._synthDetuneOffset = 0;

    if (!ch.instrument) {
      // No instrument assigned - try to use the first available instrument
      if (this.song && this.song.instruments.length > 0) {
        // No instrument assigned - assign default instrument silently
        ch.instrument = this.song.instruments[0];
        ch.sampleNum = this.song.instruments[0].id;
        ch.volume = 64;
        ch.finetune = ch.instrument.metadata?.modPlayback?.finetune ?? 0;
      } else {
        console.warn('[TrackerReplayer] No instrument assigned to channel and no instruments available');
        return;
      }
    }

    const engine = getToneEngine();
    
    // For XM files or synth instruments, use XM note directly (avoids period table issues)
    // For MOD sample-based, use period-to-note conversion
    const isSynthInstrument = ch.instrument.synthType && ch.instrument.synthType !== 'Sampler';
    const useXMNote = (this.useXMPeriods || isSynthInstrument) && ch.xmNote > 0 && ch.xmNote < 97;
    const noteName = useXMNote
      ? xmNoteToNoteName(ch.xmNote)
      : periodToNoteName(ch.period);
    
    // Store base note state for pitch effect retriggering
    ch.baseNote = noteName;
    ch.currentPitchOffset = 0;
    ch.currentPlayingNote = noteName;
    
    // --- Groove Velocity/Dynamics ---
    // PERF: Use cached state from scheduler tick (avoids redundant getState())
    const transportState = this._cachedTransportState ?? useTransportStore.getState();
    const grooveTemplateId = transportState.grooveTemplateId;
    const grooveTemplate = GROOVE_MAP.get(grooveTemplateId);
    const intensity = transportState.swing / 100;
    
    let velocityOffset = 0;
    if (grooveTemplate) {
      const stride = Math.max(1, Math.round(transportState.grooveSteps / grooveTemplate.values.length));
      const stretchedRow = Math.floor(this.pattPos / stride);
      velocityOffset = getGrooveVelocity(grooveTemplate, stretchedRow) * intensity;
    }

    const velocity = synthNoteVelocity(ch.volume, velocityOffset, volumeOnLane);
    
    // Store velocity for retriggering
    ch.currentVelocity = velocity;

    if (typeof window !== 'undefined' && (window as unknown as { GROOVE_DEBUG?: boolean }).GROOVE_DEBUG && grooveTemplate && grooveTemplate.id !== 'straight') {
      console.log(`[Groove] row=${String(this.pattPos).padStart(2)} ch=${channelIndex} velOffset=${velocityOffset >= 0 ? '+' : ''}${velocityOffset.toFixed(3)} velocity=${velocity.toFixed(3)}`);
    }

    // Schedule VU meter trigger at audio playback time.
    // Uses Tone.Draw.schedule to defer the visual trigger to the nearest
    // animation frame matching the audio time. This is the meter of every
    // note the TS scheduler plays.
    // Add a small offset (+30ms) so the VU flash lands ON or just AFTER the
    // audible note rather than one rAF ahead of it.
    if (channelIndex !== undefined) this.scheduleChannelMeter(channelIndex, velocity, safeTime + 0.03);

    // Check if this is a synth instrument (has synthType) or sample-based
    if (ch.instrument.synthType && ch.instrument.synthType !== 'Sampler') {
      
      // Use ToneEngine for synth instruments (TB303, drums, etc.)
      // A tied note sounds past this row: no gate end here, the last held row releases it (processHybridRow).
      if (tie) {
        engine.triggerNoteAttack(ch.instrument.id, noteName, safeTime, velocity, ch.instrument, ch.period,
          accent, slideActive, channelIndex, hammer, sampleOffset, ch.keyPitch);
        return;
      }
      const noteDuration = this.synthGateSeconds(ch.instrument, currentRowSlide ?? false);

      engine.triggerNote(
        ch.instrument.id,
        noteName,
        noteDuration,
        safeTime,
        velocity,
        ch.instrument,
        accent,      // accent: applies to current note
        slideActive, // slide: from PREVIOUS row's slide flag - controls pitch glide!
        channelIndex,   // channelIndex: pass tracker channel to chip engine
        ch.period,   // period for MOD playback
        sampleOffset, // 9xx
        0,           // nnaAction
        hammer,      // TT-303 hammer: legato without pitch glide (synth sets slideTime=0)
        ch.keyPitch  // Up Rough Ting effect K
      );
      return;
    }

    // Non-synth sample-based playback is normally handled entirely by libopenmpt
    // (which sets _suppressNotes=true, so this method is never reached). For
    // nativeSamplePlayback songs (MaxTrax) there is no WASM replayer, so drive the
    // ToneEngine sampler directly. period carries the Amiga-style pitch.
    if (this.song?.nativeSamplePlayback) {
      const rowDuration = (2.5 / this.bpm) * this.speed;
      engine.triggerNote(
        ch.instrument.id,
        noteName,
        rowDuration,
        safeTime,
        velocity,
        ch.instrument,
        false,          // accent
        false,          // slide
        channelIndex,
        ch.period,      // Amiga period for MOD-style pitch
      );
    }
  }

  private stopChannel(ch: ChannelState, channelIndex?: number, time?: number): void {
    ch.previousTieFlag = false;
    // Quick volume ramp down before stop (click prevention, ~2ms)
    if (time !== undefined && time > 0) {
      try {
        ch.gainNode.gain.setValueAtTime(ch.gainNode.gain.value, time);
        ch.gainNode.gain.linearRampToValueAtTime(0, time + 0.002);
      } catch { /* ignored */ }
    }

    // Stop all pooled players (no disposal - they're reused)
    // Break loop FIRST to prevent looped samples from continuing after stop.
    // Then call stop(). Always call without checking player.state first —
    // Source.stop() internally handles future-scheduled starts via getNextState().
    const stopTime = time !== undefined ? time + 0.003 : undefined; // Stop slightly after ramp
    for (const player of ch.playerPool) {
      try {
        player.loop = false;
        if (stopTime !== undefined) {
          player.stop(stopTime);
        } else {
          player.stop();
        }
      } catch { /* ignored */ }
    }
    ch.player = null;

    // Zero the gain node (after ramp or immediately if no time)
    try {
      if (time === undefined || time <= 0) {
        ch.gainNode.gain.cancelScheduledValues(0);
        ch.gainNode.gain.setValueAtTime(0, 0);
      }
    } catch { /* ignored */ }

    // Release any active synth notes on this channel
    // Use the scheduled time so NOTE_OFF arrives at the correct moment
    // (time=0 means "immediately", which fails if NOTE_ON is still queued for a future time)
    const sounding = this.soundingInstrumentOf(ch);
    if (sounding?.synthType && sounding.synthType !== 'Sampler' && ch.lastPlayedNoteName) {
      try {
        const engine = getToneEngine();
        engine.triggerNoteRelease(sounding.id, ch.lastPlayedNoteName, time ?? 0, sounding, channelIndex);
      } catch { /* ignored */ }
    }
    ch.lastPlayedNoteName = null; // Clear for next note sequence
  }

  /**
   * Update all active players' playback rates when global playback rate changes
   * Called by DJ pitch slider to apply pitch shift to already-playing samples
   */
  public updateAllPlaybackRates(): void {
    const rate = this.getEffectivePlaybackRate();

    for (const ch of this.channels) {
      if (ch.player && ch.period > 0) {
        if (this.useXMPeriods) {
          const hz = ft2Period2Hz(ch.period, this.linearPeriods);
          if (hz <= 0) continue;
          const c4Rate = ft2GetSampleC4Rate(ch.relativeNote, ch.finetune, this.linearPeriods);
          ch.player.playbackRate = (hz / c4Rate) * rate;
        } else {
          const clampedPeriod = ch.period < 113 ? 113 : ch.period;
          const sampleRate = ch.instrument?.sample?.sampleRate || 8363;
          const frequency = AMIGA_PAL_FREQUENCY / clampedPeriod;
          ch.player.playbackRate = (frequency / sampleRate) * rate;
        }
      }
    }
  }

  // ==========================================================================
  // HELPERS
  // ==========================================================================

  /**
   * Unified note-to-period conversion that handles both MOD and XM formats.
   *
   * For XM files: Uses FT2's 1936-entry period LUTs with relativeNote support.
   * For MOD files: Uses ProTracker's 3-octave period table with rawPeriod priority.
   */
  private noteToPlaybackPeriod(noteValue: number, rawPeriod: number | undefined, ch: ChannelState): number {
    if (this.useXMPeriods && isLowOctaveNote(noteValue)) {
      // A note of the octave below C-0, which FT2 has no note for: the FT2 period of the note an
      // octave up, one octave lower (linear periods: +768 = 12 x 64; Amiga periods: doubled).
      const note = noteValueToPitch(noteValue)! + 12 + ch.relativeNote;
      if (note < 1 || note >= 10 * 12) return 0;
      const up = ft2NoteToPeriod(note, ch.finetune, this.linearPeriods);
      return this.linearPeriods ? up + 768 : up * 2;
    }
    if (this.useXMPeriods && noteValue > 0 && noteValue < 97) {
      // XM mode: Use FT2 period system
      // Add relativeNote to note BEFORE period lookup (FT2 triggerNote behavior)
      let note = noteValue + ch.relativeNote;

      // FT2: if note >= 10*12 (120), it's out of range — return 0
      if (note < 1 || note >= 10 * 12) return 0;

      return ft2NoteToPeriod(note, ch.finetune, this.linearPeriods);
    }

    // MOD mode: the cell's stored period while it still names the note (an
    // off-table or Cinter period plays exactly), else the note's period.
    // Notes are ProTracker-named everywhere (src/lib/amiga/periodNotes.ts:
    // 25 = C-2 = 428). A period left over from before an edit names another
    // note and no longer counts - the edited note plays.
    //
    // PT2's setPeriod: MOD pattern data stores finetune-0 periods. Convert to
    // the finetune-specific period so that ALL downstream code (triggerNote,
    // updatePeriodDirect, arpeggio tick-0, vibrato centre) uses the right pitch.
    if (rawPeriod && cellPeriod({ note: noteValue, period: rawPeriod }) === rawPeriod) {
      return this.rawPeriodToFinetuned(rawPeriod, ch.finetune);
    }
    return this.noteToPeriod(noteValue, ch.finetune) || 0;
  }

  /**
   * PT2's setPeriod equivalent: convert a raw pattern period (finetune-0) to
   * the correct period from the finetune-specific table.
   *
   * MOD pattern data always stores periods from the finetune-0 table.
   * The replayer must re-lookup the note index in finetune-0 and then pull
   * the period from the sample's finetune table.
   */
  private rawPeriodToFinetuned(rawPeriod: number, finetune: number): number {
    if (finetune === 0 || rawPeriod <= 0) return rawPeriod;

    // Search finetune-0 table (first 36 entries) for the note index
    let noteIndex = 0;
    for (let i = 0; i < 36; i++) {
      if (rawPeriod >= PERIOD_TABLE[i]) {
        noteIndex = i;
        break;
      }
    }

    // Look up the period from the finetune-specific table section
    const ftIndex = finetune >= 0 ? finetune : finetune + 16;
    return PERIOD_TABLE[ftIndex * 36 + noteIndex];
  }

  private noteToPeriod(note: number | string, finetune: number): number {
    if (typeof note === 'number' && note !== 0) {
      // MOD files use period values directly (113-856), XM uses note numbers (1-96)
      if (note >= 113 && note <= 856) {
        // Already a period value (MOD format)
        return note;
      } else if (isPitchedNote(note)) {
        // Note number (1-96, or -12..-1 for the octave below C-0): convert its pitch to period
        // Note 1 = C-0, Note 13 = C-1, Note 25 = C-2, etc.; the octave shift below reaches under C-0
        // Period table covers C-1 to B-3 (notes 13-48 in 1-based, or 12-47 in 0-based)

        const noteIndex = noteValueToPitch(note)! - 1; // Convert to 0-based

        // Find which note within the period table's 3-octave range
        // Period table: 0-11 = C-1 to B-1, 12-23 = C-2 to B-2, 24-35 = C-3 to B-3
        let tableIndex = noteIndex;
        let octaveShift = 0;

        // If note is below C-1 (index 12), shift up
        while (tableIndex < 12) {
          tableIndex += 12;
          octaveShift--;
        }

        // If note is above B-3 (index 47), shift down to table range
        while (tableIndex > 47) {
          tableIndex -= 12;
          octaveShift++;
        }

        // Adjust to 0-35 range (C-1 = 0, B-3 = 35)
        tableIndex -= 12;

        if (tableIndex >= 0 && tableIndex < 36) {
          let period = this.getPeriod(tableIndex, finetune);

          // Adjust for octaves: period halves for each octave up, doubles for each octave down
          if (octaveShift > 0) {
            period = Math.round(period / (OCTAVE_UP[Math.min(10, octaveShift)] ?? Math.pow(2, octaveShift)));
          } else if (octaveShift < 0) {
            period = Math.round(period * (OCTAVE_UP[Math.min(10, -octaveShift)] ?? Math.pow(2, -octaveShift)));
          }

          return period;
        }
      }
    } else if (typeof note === 'string') {
      // String note to period
      return this.noteStringToPeriod(note, finetune);
    }
    return 0;
  }

  private noteStringToPeriod(note: string, finetune: number): number {
    const match = note.match(/^([A-G][#]?)-?(\d)$/);
    if (!match) return 0;
    const noteIndex = NOTE_STRING_MAP[match[1]] ?? 0;
    const octave = parseInt(match[2], 10);
    const absIndex = (octave - 1) * 12 + noteIndex;
    if (absIndex < 0 || absIndex >= 36) return 0;
    return this.getPeriod(absIndex, finetune);
  }

  private getPeriod(noteIndex: number, finetune: number): number {
    const ftIndex = finetune >= 0 ? finetune : finetune + 16;
    const offset = ftIndex * 36;
    return PERIOD_TABLE[offset + Math.min(35, Math.max(0, noteIndex))];
  }

  // ==========================================================================
  // PER-CHANNEL TICK (MusicLine Editor and similar formats)
  // ==========================================================================

  /**
   * Tick handler for formats with per-channel independent track tables.
   * Each channel maintains its own tick counter, row position, and song position.
   * Channels with different speeds advance their rows at different rates.
   * Groove per channel: effectiveSpeed alternates between channelSpeeds[ch] and
   * channelGrooves[ch] each row when groove > 0.
   */
  private processTickPerChannel(time: number): void {
    if (!this.song) return;

    const tables    = this.song.channelTrackTables!;
    const speeds    = this.song.channelSpeeds;
    const grooves   = this.song.channelGrooves;
    const fallback  = this.song.initialSpeed;
    const tickInterval = 2.5 / this.bpm;

    // Queue display state and notify row change for channel 0 at row start
    if (this.channelTickCounters[0] === 0) {
      const ch0Song = this.channelSongPos[0];
      const ch0Patt = this.channelPattPos[0];
      const ch0Pat  = tables[0]?.[ch0Song] ?? 0;
      const ch0Speed = (grooves?.[0] ?? 0) > 0 && this.channelGrooveToggle[0]
        ? ((grooves ?? [])[0] ?? fallback)
        : (speeds?.[0] ?? fallback);
      this.queueDisplayState(time + outputLatencySec(this.coordinator.context.audioContext), ch0Patt, ch0Pat, ch0Song, 0, tickInterval * ch0Speed);
      this.publishSchedulerRow(ch0Patt, ch0Pat, ch0Song);
    }

    // Sync mute state
    if (!this.isDJDeck) {
      const muteEngine = getToneEngine();
      for (let m = 0; m < this.channels.length; m++) {
        const muted = muteEngine.isChannelMuted(m);
        if (this.channels[m]._muteState !== muted) {
          this.channels[m]._muteState = muted;
          this.channels[m].muteGain.gain.setValueAtTime(muted ? 0 : 1, time);
        }
      }
    }

    for (let ch = 0; ch < this.channels.length; ch++) {
      const chTick   = this.channelTickCounters[ch];
      const chSong   = this.channelSongPos[ch];
      const chPatt   = this.channelPattPos[ch];

      // Effective speed alternates between base speed and groove each row
      const baseSpeed     = speeds?.[ch]  ?? fallback;
      const groove        = grooves?.[ch] ?? 0;
      const effectiveSpeed = (groove > 0 && this.channelGrooveToggle[ch]) ? groove : baseSpeed;

      // Look up row from this channel's current pattern
      const chPatIdx = tables[ch]?.[chSong] ?? 0;
      const row = this.song.patterns[chPatIdx]?.channels[0]?.rows[chPatt];


      // VU meters for per-channel native engines (MusicLine)
      if (this._suppressNotes && chTick === 0 && row && isPitchedNote(row.note)) {
        this.scheduleChannelMeter(ch, this.rowMeterLevel(row), time);
      }

      // Advance this channel's counter; when it overflows, advance its position.
      // Always runs regardless of _suppressNotes so the display position tracks correctly.
      this.channelTickCounters[ch]++;
      if (this.channelTickCounters[ch] >= effectiveSpeed) {
        this.channelTickCounters[ch] = 0;
        if (groove > 0) this.channelGrooveToggle[ch] = !this.channelGrooveToggle[ch];

        // Advance row within pattern
        this.channelPattPos[ch]++;
        const chPattern = this.song.patterns[chPatIdx];
        const patLen    = chPattern?.channels[0]?.rows.length ?? 128;
        if (this.channelPattPos[ch] >= patLen) {
          this.channelPattPos[ch] = 0;
          // Advance to next track table entry
          this.channelSongPos[ch]++;
          const chTable = tables[ch]!;
          if (this.channelSongPos[ch] >= chTable.length) {
            this.channelSongPos[ch] = 0;
            // Channel 0 looping = song end
            if (ch === 0 && !this._songEndFiredThisBatch) {
              this._songEndFiredThisBatch = true;
              this.onSongEnd?.();
            }
          }
        }
      }
    }

    if (this.onTickProcess) {
      this.onTickProcess(this.channelTickCounters[0], this.channelPattPos[0]);
    }
    if (this.onChannelRowChange) {
      this.onChannelRowChange(this.channelPattPos.slice());
    }
    this.totalRowsProcessed++;
  }

  // ==========================================================================
  // ROW ADVANCEMENT
  // ==========================================================================

  private advanceRow(): void {
    if (!this.song) return;

    // DJ nudge: apply temporary BPM offset and decrement counter
    if (this.nudgeTicksRemaining > 0) {
      this.nudgeTicksRemaining--;
      if (this.nudgeTicksRemaining === 0) {
        this.nudgeOffset = 0;
      }
    }

    // DJ slip mode: advance ghost position even while looping
    if (this.slipEnabled && (this.lineLoopActive || this.patternLoopActive)) {
      this.slipPattPos++;
      const slipPatternNum = this.song.songPositions[this.slipSongPos];
      const slipPattern = this.song.patterns[slipPatternNum];
      const slipLength = slipPattern?.length ?? 64;
      if (this.slipPattPos >= slipLength) {
        this.slipPattPos = 0;
        this.slipSongPos++;
        if (this.slipSongPos >= this.song.songLength) {
          this.slipSongPos = this.song.restartPosition < this.song.songLength
            ? this.song.restartPosition : 0;
        }
      }
    }

    // DJ line loop: if active, wrap within loop boundaries
    if (this.lineLoopActive && this.lineLoopStart >= 0) {
      this.pattPos++;
      // Safety: clamp to pattern length in case pattern changed
      const patLen = this.getCurrentPatternLength();
      const safeEnd = Math.min(this.lineLoopEnd, patLen - 1);
      if (this.pattPos > safeEnd) {
        this.pattPos = this.lineLoopStart;
      }
      // Clear any Dxx/Bxx flags that accumulated during the loop —
      // they must not fire when the loop is eventually cleared.
      this.posJumpFlag = false;
      this.pBreakPos = 0;
      // Notify and return early — don't do normal advancement
      if (this.song) this.publishSchedulerRow(this.pattPos, this.song.songPositions[this.songPos], this.songPos);
      this.totalRowsProcessed++;
      return;
    }

    // FT2-accurate row advancement (matches getNextPos in ft2_replayer.c)
    // Reference: ft2_replayer.c lines 2245-2294
    this.pattPos++;

    // FT2 two-stage pattern delay (after row increment, before position checks)
    if (this.flow.patternDelay) {
      if (this.pattDelTime > 0) {
        this.pattDelTime2 = this.pattDelTime;
        this.pattDelTime = 0;
      }
      if (this.pattDelTime2 > 0) {
        this.pattDelTime2--;
        if (this.pattDelTime2 > 0) {
          this.pattPos--; // Repeat the same row
        }
      }
    }

    // E6x pattern loop: just sets row position, no song position change
    // FT2: pBreakFlag is ONLY set by E6x (pattern loop), NOT by Dxx
    if (this.pBreakFlag) {
      this.pBreakFlag = false;
      this.pattPos = this.pBreakPos;
      if (this.flow.loopNeedsStart) this.pBreakPos = 0;
    }

    // Pattern end or position jump (Bxx / Dxx / natural end of pattern)
    const patternNum = this.song.songPositions[this.songPos];
    let patternLength = this.accessor.getMode() !== 'classic'
      ? this.accessor.getPatternLength(this.songPos)
      : (this.song.patterns[patternNum]?.length ?? 64);

    // SonicArranger effect 0x9 (SetTrackLen) overrides pattern length
    if (this._saTrackLen > 0) {
      patternLength = Math.min(patternLength, this._saTrackLen);
    }

    if (this.pattPos >= patternLength || this.posJumpFlag) {
      this.pattPos = this.pBreakPos; // Dxx target row, or 0 if Bxx/natural
      this.pBreakPos = 0;
      this.posJumpFlag = false;
      this._saTrackLen = 0; // Reset dynamic track length on pattern advance

      // FT2: ++song.songPos (Bxx already set songPos = param-1, so net = param)
      this.songPos++;

      // Overflow / song end
      if (this.songPos >= this.song.songLength) {
        // An order-list subsong (format store orderSubsongs) loops to its own start, not the song's.
        const subs = this.isDJDeck ? null : useFormatStore.getState().orderSubsongs;
        const subStart = orderSubsongLoopStart(subs, this.song.songLength);
        this.songPos = subStart !== undefined ? subStart
          : this.song.restartPosition < this.song.songLength
            ? this.song.restartPosition
            : 0;
        // Debounce: only fire onSongEnd once per actual song loop (not per scheduler batch)
        if (!this._songEndFiredThisBatch) {
          this._songEndFiredThisBatch = true;
          this.onSongEnd?.();
        }
      }

      // DJ slip restart: a pattern just ended, go to the cue pattern
      if (this.slipRestartCue) {
        const cue = this.slipRestartCue();
        if (cue >= 0 && cue < this.song.songLength) this.songPos = cue;
      }
    }

    // DJ pattern loop: wrap song position within loop boundaries
    if (this.patternLoopActive && this.patternLoopStartPos >= 0) {
      if (this.songPos > this.patternLoopEndPos) {
        this.songPos = this.patternLoopStartPos;
        this.pattPos = 0;
      }
    }

    // Notify
    if (this.song) this.publishSchedulerRow(this.pattPos, this.song.songPositions[this.songPos], this.songPos);

    this.totalRowsProcessed++;
  }

  // ==========================================================================
  // GETTERS
  // ==========================================================================

  /** A plain SID, which a seek may start again from its file. SF2, CheeseCutter and SID-Wizard songs hold changes in the C64's memory only. */
  private sidPlaysItsFile(): boolean {
    return !!this.c64SidEngine && !this.sf2Engine && !this.song?.c64MemPatches && !this.song?.sidWizardFileData;
  }

  /**
   * Send the SID to the time the song reaches this row, and hold the rows until it sounds there. Returns the row it
   * goes to; null, with a message, when it stays where it is.
   */
  private seekSid(songPos: number, pattPos: number): SongPosition | null {
    const sid = this.c64SidEngine;
    if (!sid || !this.song) return null;
    const at = songTimeAt(this.song, songPos, pattPos, this.flow);
    if (!at) {
      notify.warning('The tune never plays this position');
      return null;
    }
    if (!sid.seek(at.ms / 1000)) {
      notify.warning('Position change while playing is not supported by C64SID');
      return null;
    }
    const seek = sid.whenSeeked();
    this.sidSeek = seek;
    void seek.then(() => {
      if (this.sidSeek !== seek) return; // stopped, or sent elsewhere
      this.sidSeek = null;
      this.nextScheduleTime = Tone.now();
    });
    this.speed = at.speed;
    this.bpm = at.bpm;
    this.putTransportSpeed(at.speed);
    this.putTransportBPM(at.bpm);
    return at;
  }

  /**
   * Seek to a specific song position and pattern row.
   * Stops all channels, resets state, then resumes if playing.
   */
  seekTo(songPos: number, pattPos: number): void {
    if (!this.song) return;
    // Settle the store on the values lane playback left on master effect nodes (stop does the same).
    flushMasterFxLaneValues();

    // ---- Seamless seek while playing ----
    // Don't stop channels or restart the scheduler — just update the position
    // pointers so the next scheduled tick picks up from the new location.
    // This prevents the audible pause that would occur from releasing all
    // active notes and restarting the scheduler.
    if (this.playing) {
      // A native engine owns the clock: it plays on where it is unless told, and its next position report
      // (PlaybackCoordinator.dispatchEnginePosition) undoes a pointer-only seek. One that cannot be told stays put.
      const nativeEngines = runningEngineStartSeams();
      const cannotSeek = [...nativeEngines.withoutStartAt];
      if (this.useAdPlugStreaming) cannotSeek.push('AdPlug');
      if (this.sf2Engine || (this.c64SidEngine && !this.sidPlaysItsFile())) cannotSeek.push('C64SID');
      if (cannotSeek.length > 0) {
        notify.warning(`Position change while playing is not supported by ${cannotSeek.join(', ')}`);
        return;
      }
      if (this.c64SidEngine) {
        const at = this.seekSid(Math.max(0, Math.min(songPos, this.song.songLength - 1)), Math.max(0, pattPos));
        if (!at) return;
        ({ songPos, pattPos } = at);
      }

      this.songPos = Math.max(0, Math.min(songPos, this.song.songLength - 1));
      this.pattPos = Math.max(0, pattPos);
      this.currentTick = 0;

      // Forward seek to libopenmpt worklet
      if (this.useLibopenmptPlayback) {
        // Seek in the same call, and tell the UI the new position now: a held Position arrow steps from
        // what the store shows, so a late (async) seek or a silent one stalls or loses steps.
        const songPos = this.songPos, pattPos = this.pattPos;
        const Mpt = getLibopenmptSync();
        if (Mpt) {
          if (Mpt.hasInstance()) Mpt.getInstance().seekTo(songPos, pattPos);
        } else {
          import('@engine/libopenmpt/LibopenmptEngine').then(({ LibopenmptEngine }) => {
            if (LibopenmptEngine.hasInstance()) LibopenmptEngine.getInstance().seekTo(songPos, pattPos);
          }).catch(() => {});
        }
        // Old in-flight row states would flick the display back to the previous position.
        this.clearStateQueue();
        cancelPendingRowUpdate();
        this.onRowChange?.(pattPos, this.song.songPositions[songPos] ?? 0, songPos);
        return;
      }

      // SunVox: rewind the player in place; the row shows at once and its reported line takes over.
      if (this._sunvoxClock) {
        const pattern = this.song.songPositions[this.songPos] ?? 0;
        if (this.pattPos >= (this.song.patterns[pattern]?.length ?? 0)) this.pattPos = 0;
        this._sunvoxClock.engine.seekSong(this.sunvoxLine() ?? 0);
        this.clearStateQueue();
        cancelPendingRowUpdate();
        this.onRowChange?.(this.pattPos, pattern, this.songPos);
        return;
      }

      // Furnace WASM sequencer: furnace_seq_seek jumps it in place, it plays on from the new row.
      if (this.useWasmSequencer) {
        const order = this.songPos;
        const row = this.pattPos;
        import('@engine/furnace-dispatch/FurnaceDispatchEngine').then(({ FurnaceDispatchEngine }) => {
          FurnaceDispatchEngine.getInstance().seqSeek(order, row);
        }).catch(() => {});
      } else if (nativeEngines.running) {
        // Registry engines seek only through their start seam (startAt, run by play() before the engine plays):
        // restart the transport at the new position, as Play from the position does.
        this.stop(false);
        void this.play();
        return;
      }

      // Per-channel seek: all channels jump to the requested position
      if (this.song.channelTrackTables) {
        for (let ch = 0; ch < this.channelTickCounters.length; ch++) {
          const tbl = this.song.channelTrackTables[ch];
          this.channelSongPos[ch]    = Math.max(0, Math.min(songPos, tbl.length - 1));
          this.channelPattPos[ch]    = pattPos;
          this.channelTickCounters[ch] = 0;
          this.channelGrooveToggle[ch] = false;
        }
      }

      // Clamp pattern position
      const patternNum = this.song.songPositions[this.songPos];
      const pattern = this.song.patterns[patternNum];
      if (pattern && this.pattPos >= pattern.length) {
        this.pattPos = 0;
      }

      // Reset pattern break/jump flags so stale jumps don't fire
      this.pBreakFlag = false;
      this.posJumpFlag = false;
      this.patternDelay = 0;
    this.pattDelTime = 0;
    this.pattDelTime2 = 0;

      // Re-sync speed alternation to match target row parity
      if (this.speed2 !== null) {
        // Furnace alternates: row 0 = speed1, row 1 = speed2, row 2 = speed1, ...
        // speedAB=false means "next row will use speed1", so for the CURRENT row:
        // even rows → currently using speed1, speedAB should be true (next = speed2)
        // odd rows → currently using speed2, speedAB should be false (next = speed1)
        this.speedAB = (this.pattPos % 2 === 0);
        this.speed = (this.pattPos % 2 === 0) ? this.song.initialSpeed : this.speed2;
      }

      // Start the new position where the already-queued audio ends.
      this.resyncTimelineForJump();

      // Clear queued display states so old position updates don't flicker the UI
      this.clearStateQueue();
      cancelPendingRowUpdate();

      // Notify UI of the new position immediately
      if (this.onRowChange) {
        this.onRowChange(this.pattPos, patternNum, this.songPos);
      }

      return;
    }

    // ---- Full seek while stopped ----
    // Stop all channels (release synth notes + stop sample players)
    for (let i = 0; i < this.channels.length; i++) {
      this.stopChannel(this.channels[i], i);
    }

    // Clear state queue
    this.clearStateQueue();

    // Cancel any pending throttled row updates to prevent UI reverting to old position
    cancelPendingRowUpdate();

    // Set new position
    this.songPos = Math.max(0, Math.min(songPos, this.song.songLength - 1));
    this.pattPos = Math.max(0, pattPos);
    this.currentTick = 0;

    // Per-channel seek: all channels jump to the requested position
    if (this.song.channelTrackTables) {
      for (let ch = 0; ch < this.channelTickCounters.length; ch++) {
        const tbl = this.song.channelTrackTables[ch];
        this.channelSongPos[ch]    = Math.max(0, Math.min(songPos, tbl.length - 1));
        this.channelPattPos[ch]    = pattPos;
        this.channelTickCounters[ch] = 0;
        this.channelGrooveToggle[ch] = false;
      }
    }

    // Re-sync speed alternation for stopped seek too
    if (this.speed2 !== null) {
      this.speedAB = (this.pattPos % 2 === 0);
      this.speed = (this.pattPos % 2 === 0) ? this.song.initialSpeed : this.speed2;
    }

    // Clamp pattern position
    const patternNum = this.song.songPositions[this.songPos];
    const pattern = this.song.patterns[patternNum];
    if (pattern && this.pattPos >= pattern.length) {
      this.pattPos = 0;
    }

    // Reset pattern break/jump flags
    this.pBreakFlag = false;
    this.posJumpFlag = false;
    this.patternDelay = 0;
    this.pattDelTime = 0;
    this.pattDelTime2 = 0;

    // Notify UI
    if (this.onRowChange) {
      this.onRowChange(this.pattPos, patternNum, this.songPos);
    }

  }

  /**
   * Jump to a specific pattern by index (not song position).
   * Finds the first song position that references this pattern and seeks there.
   * If the pattern is not in the song order, it won't jump.
   */
  jumpToPattern(patternIndex: number, row: number = 0): void {
    if (!this.song) return;
    
    // Find the first song position that plays this pattern
    const songPos = this.song.songPositions.findIndex(p => p === patternIndex);
    if (songPos !== -1) {
      this.seekTo(songPos, row);
    } else {
      // Pattern not in song order - just update the display state
      // Clear the state queue so old states don't override
      this.clearStateQueue();
      // Pattern not in song order — just clear the state queue, don't seek
    }
  }

  /**
   * Row preview (Enter on a stopped song). A song played by a whole-song engine that has a row-preview adapter sounds
   * the row as that engine renders it ('engine'); while the transport plays it sounds nothing, the song already is
   * ('playing'); every other song or engine takes the instrument path ('unsupported'). The decision is synchronous, the
   * rendering follows.
   */
  previewRow(songPos: number, row: number): 'engine' | 'playing' | 'unsupported' {
    // The loaded song's engine from the stores (this.song lags a load, see playingEngineFromStores).
    const route = rowPreviewRoute(useFormatStore.getState() as unknown as Record<string, unknown>, useInstrumentStore.getState().instruments, useTransportStore.getState().isPlaying);
    if (route !== 'engine') return route;
    void import('@/lib/song/liveSong')
      .then(({ liveTrackerSong }) => previewNativeRow(liveTrackerSong(), songPos, row, this.separationNode.inputTone, this.routedNativeEngines))
      .catch((err) => console.error('[TrackerReplayer] row preview failed:', err));
    return 'engine';
  }

  isPlaying(): boolean { return this.playing; }
  getBPM(): number { return this.bpm; }
  getSpeed(): number { return this.speed; }
  getCurrentRow(): number { return this.pattPos; }
  getCurrentPosition(): number { return this.songPos; }
  getCurrentTick(): number { return this.currentTick; }

  /**
   * Get per-channel waveform data for oscilloscope display.
   * Creates lightweight AnalyserNodes on demand (one per channel, 128 samples).
   * Returns array of Float32Array, one per channel (up to maxChannels).
   */
  getChannelWaveforms(maxChannels = 4): Float32Array[] {
    const ctx = Tone.getContext().rawContext;
    if (!ctx) return [];

    const numCh = Math.min(this.channels.length, maxChannels);

    // Create analysers on demand when channel count changes
    if (this.channelAnalysers.length !== numCh) {
      // Dispose old analysers
      for (const a of this.channelAnalysers) {
        a.disconnect();
      }
      this.channelAnalysers = [];

      for (let i = 0; i < numCh; i++) {
        const analyser = ctx.createAnalyser();
        analyser.fftSize = 256;
        analyser.smoothingTimeConstant = 0.5;
        // Tap from the channel's gain node (pre-pan, has the raw channel audio)
        const ch = this.channels[i];
        if (ch?.gainNode) {
          (ch.gainNode as any).connect(analyser);
        }
        this.channelAnalysers.push(analyser);
      }
    }

    const result: Float32Array[] = [];
    for (let i = 0; i < numCh; i++) {
      const buf = new Float32Array(128);
      this.channelAnalysers[i].getFloatTimeDomainData(buf);
      result.push(buf);
    }
    return result;
  }

  /** Number of tracker channels in the currently loaded song. */
  getChannelCount(): number {
    return this.channels.length;
  }

  /**
   * Pull a channel out of the main mix (or restore it). Uses the
   * dedicated `fxRouteGain` node — independent of the user's mute mask
   * — so DeckEngine's per-channel FX routing doesn't fight with
   * explicit channel-mute state.
   *
   * Ramp is short (~10 ms) so toggling during playback doesn't click.
   *
   * No-op when `channelIndex` is out of range.
   */
  setChannelFxRouted(channelIndex: number, routed: boolean): void {
    if (channelIndex < 0 || channelIndex >= this.channels.length) return;
    const ch = this.channels[channelIndex];
    if (!ch?.fxRouteGain) return;
    const target = routed ? 0 : 1;
    try {
      // Tone.Gain exposes AudioParam via `.gain` — ramp cleanly.
      const g = ch.fxRouteGain.gain;
      const now = Tone.getContext().currentTime;
      (g as unknown as { cancelScheduledValues(t: number): void }).cancelScheduledValues(now);
      (g as unknown as { setValueAtTime(v: number, t: number): void }).setValueAtTime((g as unknown as { value: number }).value, now);
      (g as unknown as { linearRampToValueAtTime(v: number, t: number): void }).linearRampToValueAtTime(target, now + 0.01);
    } catch {
      // Fallback — direct value write if AudioParam API isn't available.
      try { (ch.fxRouteGain.gain as unknown as { value: number }).value = target; } catch { /* ok */ }
    }
  }

  /**
   * Open a side-tap on a single channel. Returns a native GainNode
   * carrying a copy of that channel's audio (taken just after the
   * channel's internal `gainNode` so it sees the final mixed level
   * but not the master output stage). The tap runs in parallel with
   * the main mix — taking it does NOT remove the channel from the
   * deck's output.
   *
   * Returns null when `channelIndex` is out of range (no channel
   * loaded at that slot yet, e.g. before a song is loaded or past
   * `numChannels`).
   *
   * Dispose is idempotent; callers can release early even if the
   * replayer is later reset.
   */
  openChannelTap(channelIndex: number): { output: GainNode; dispose(): void } | null {
    if (channelIndex < 0 || channelIndex >= this.channels.length) return null;
    const ch = this.channels[channelIndex];
    if (!ch?.gainNode) return null;

    const ctx = Tone.getContext().rawContext as AudioContext | undefined;
    if (!ctx) return null;

    const tap = ctx.createGain();
    tap.gain.value = 1;
    try {
      // Connect the channel's Tone.Gain to the native tap — Tone's
      // `connect` accepts native nodes as destinations.
      (ch.gainNode as unknown as { connect(dst: AudioNode): void }).connect(tap);
    } catch {
      try { tap.disconnect(); } catch { /* ok */ }
      return null;
    }

    let disposed = false;
    const dispose = () => {
      if (disposed) return;
      disposed = true;
      try {
        (ch.gainNode as unknown as { disconnect(dst: AudioNode): void }).disconnect(tap);
      } catch { /* channel may have been disposed */ }
      try { tap.disconnect(); } catch { /* ok */ }
    };

    return { output: tap, dispose };
  }

  /** Update Furnace speed alternation for live subsong switching (no song reload needed). */
  setSpeed2(value: number | null): void {
    this.speed2 = value;
    this.speedAB = value !== null;
  }

  /**
   * Hot-swap pattern data without stopping playback.
   * The scheduler reads this.song.patterns on every tick, so updating the
   * reference is enough for edits (transpose, cell edits, fills) to take
   * effect immediately — no stop/reload/play cycle needed.
   */
  updatePatterns(patterns: Pattern[]): void {
    if (this.song) {
      this.song.patterns = patterns;
      // Keep the accessor in sync so getClassicRow reads current data
      this.accessor.updatePatterns(patterns);

      // Grow channel array if the pattern has more channels than the replayer.
      // This happens when the user adds a channel while playing — the pattern
      // data gets the new channel immediately but the replayer's ChannelState
      // array stays at its original size, causing the tick loop to skip it.
      const maxPatCh = Math.max(...patterns.map(p => p.channels.length));
      if (maxPatCh > this.channels.length) {
        this.song.numChannels = maxPatCh;
        for (let i = this.channels.length; i < maxPatCh; i++) {
          this.channels.push(this.createChannel(i, maxPatCh));
        }
      }
    }
  }

  /**
   * Hot-swap instrument list without stopping playback.
   * When the user adds, removes, or updates instruments while playing,
   * the replayer's instrumentMap must stay in sync so processRow()
   * can resolve instrument numbers from pattern cells.
   */
  updateInstruments(instruments: InstrumentConfig[]): void {
    if (this.song) {
      this.song.instruments = instruments;
      this.instrumentMap = new Map(instruments.map(i => [i.id, i]));
    }
  }

  // ==========================================================================
  // CLEANUP
  // ==========================================================================

  dispose(): void {
    this.stop();

    // Restore any native engines rerouted to separation chain
    restoreNativeRouting(this.routedNativeEngines);

    for (const ch of this.channels) {
      // Dispose all pooled players
      for (const player of ch.playerPool) {
        try { player.dispose(); } catch { /* ignored */ }
      }
      ch.gainNode.dispose();
      ch.panNode.dispose();
      ch.muteGain.dispose();
      ch.fxRouteGain.dispose();
    }
    // Clear buffer cache
    this.bufferCache.clear();
    this.multiSampleBufferCache.clear();
    this.separationNode.dispose();
    this.masterGain.dispose();
    this.channels = [];
    this.song = null;
    this._playGeneration++;
  }
}

// ============================================================================
// MODULE-LEVEL HELPERS
// ============================================================================

/** Returns true if any effect column in the cell is an EDx note delay with delay > 0. */
function hasEdNoteDelay(row: TrackerCell): boolean {
  const check = (effTyp: number | undefined, eff: number | undefined) =>
    effTyp === 0xE && eff !== undefined && (eff >> 4) === 0xD && (eff & 0xF) > 0;
  return check(row.effTyp, row.eff) ||
    check(row.effTyp2, row.eff2) ||
    check(row.effTyp3, row.eff3) ||
    check(row.effTyp4, row.eff4);
}

// ============================================================================
// SINGLETON
// ============================================================================

let instance: TrackerReplayer | null = null;

export function getTrackerReplayer(): TrackerReplayer {
  if (!instance) {
    instance = new TrackerReplayer();
  }
  return instance;
}

/** The replayer if one was ever constructed, else null. Never constructs: a caller that only
 *  acts on a PLAYING replayer asks this, so a store action does not build the audio graph. */
export function peekTrackerReplayer(): TrackerReplayer | null {
  return instance;
}

export function disposeTrackerReplayer(): void {
  if (instance) {
    instance.dispose();
    instance = null;
  }
}

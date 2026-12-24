/**
 * Format Compatibility Guard — centralized format limit checking.
 *
 * Defines per-format constraints (channels, patterns, instruments, etc.)
 * and provides a single checkFormatViolation() function that shows a
 * confirmation dialog when the user exceeds a native format's limits.
 *
 * Used by ALL stores that mutate song state (tracker, instrument, transport,
 * audio, automation). The dialog only fires once per violation type per song.
 */

// Type-only + late-bound registry: a value import of useFormatStore drags the
// whole native-engine graph (~43 s to load under vitest) into every consumer
// of this module, e.g. useAutomationStore and the exporters.
import type { FormatStore } from '@stores/useFormatStore';
import { getFormatStoreRefOrNull } from '@stores/storeAccess';
import { showConfirm } from '@stores/useConfirmStore';

// ── Format Constraints ──────────────────────────────────────────────────────

export interface FormatConstraints {
  name: string;
  maxChannels: number;
  maxPatterns: number;
  maxPatternLength: number;
  maxInstruments: number;
  maxPositions: number;
  maxSampleSize: number;
  sampleBitDepth: (8 | 16)[];
  supportsPanning: boolean;
  supportsEnvelopes: boolean;
  supportsGroove: boolean;
  bpmRange: [number, number];
  speedRange: [number, number];
  /** Instrument / cell volume range; absent = the format has no fixed scale on record. */
  volumeRange?: [number, number];
  /** Lowest and highest cell note value the format stores (1 = C-0); absent = every note. */
  noteRange?: [number, number];
  /** false = the format has no note-off (key-off) cell value; absent = it has one. */
  noteOff?: false;
  /** Volume column: 'none' = the format has none, 'volume-only' = set volume only (no FT2 column commands); absent = full column. */
  volumeColumn?: 'none' | 'volume-only';
  /** Effect type (cell effTyp) whose parameter is a volume on volumeRange; absent = no such effect. */
  setVolumeEffect?: number;
  /** Chip type for format-specific effect mappings (e.g., 'c64', 'ay', 'opn') */
  chipType?: string;
}

/** Generate Furnace chip format entries. All share the same base constraints. */
function makeFurnaceChipFormats(): Record<string, FormatConstraints> {
  const base: Omit<FormatConstraints, 'name' | 'chipType' | 'maxChannels' | 'supportsPanning'> = {
    maxPatterns: 256, maxPatternLength: 256, maxInstruments: 256,
    maxPositions: 256, maxSampleSize: Infinity, sampleBitDepth: [8, 16],
    supportsEnvelopes: true, supportsGroove: true, bpmRange: [1, 255], speedRange: [1, 255],
  };
  const chips: Array<[string, string, number, boolean]> = [
    // [key suffix, chipType, maxChannels, supportsPanning]
    ['C64',     'c64',     3,  false],
    ['AY',      'ay',      3,  false],
    ['SAA',     'saa',     6,  false],
    ['SMS',     'sms',     4,  false],
    ['GB',      'gb',      4,  false],
    ['NES',     'nes',     5,  false],
    ['FDS',     'fds',     1,  false],
    ['PCE',     'pce',     6,  true],
    ['VRC6',    'vrc6',    3,  false],
    ['OPN',     'opn',     6,  true],
    ['OPN2',    'opn2',    10, true],
    ['OPM',     'opm',     8,  true],
    ['OPL',     'opl',     9,  false],
    ['OPL2',    'opl2',    9,  false],
    ['OPL3',    'opl3',    18, true],
    ['OPLL',    'opll',    9,  false],
    ['VRC7',    'vrc7',    6,  false],
    ['OPZ',     'opz',     8,  true],
    ['ESFM',    'esfm',    18, true],
    ['SNES',    'snes',    8,  true],
    ['AMIGA',   'amiga',   4,  true],
    ['POKEY',   'pokey',   4,  false],
    ['TIA',     'tia',     2,  false],
    ['N163',    'n163',    8,  false],
    ['ES5506',  'es5506',  32, true],
    ['QSOUND',  'qsound',  16, true],
    ['ARCADE',  'arcade',  8,  true],
  ];
  const result: Record<string, FormatConstraints> = {};
  for (const [key, chipType, maxChannels, supportsPanning] of chips) {
    result[`FUR_${key}`] = { ...base, name: `FUR_${key}`, chipType, maxChannels, supportsPanning };
  }
  // Generic fallback for unknown chips
  result['FUR_GENERIC'] = { ...base, name: 'FUR_GENERIC', maxChannels: 64, supportsPanning: true };
  return result;
}

export const FORMAT_LIMITS: Record<string, FormatConstraints> = {
  MOD: {
    volumeRange: [0, 64],
    noteRange: [13, 48], // ProTracker C-1..B-3
    noteOff: false,
    volumeColumn: 'none',
    setVolumeEffect: 0x0c,
    name: 'MOD',
    maxChannels: 8,
    maxPatterns: 64,
    maxPatternLength: 64,
    maxInstruments: 31,
    maxPositions: 128,
    maxSampleSize: 131070,
    sampleBitDepth: [8],
    supportsPanning: false,
    supportsEnvelopes: false,
    supportsGroove: false,
    bpmRange: [32, 255],
    speedRange: [1, 31],
  },
  XM: {
    volumeRange: [0, 64],
    noteRange: [1, 96],
    setVolumeEffect: 0x0c,
    name: 'XM',
    maxChannels: 32,
    maxPatterns: 256,
    maxPatternLength: 256,
    maxInstruments: 128,
    maxPositions: 256,
    maxSampleSize: Infinity,
    sampleBitDepth: [8, 16],
    supportsPanning: true,
    supportsEnvelopes: true,
    supportsGroove: false,
    bpmRange: [32, 255],
    speedRange: [1, 31],
  },
  IT: {
    volumeRange: [0, 64],
    noteRange: [1, 96], // shortcut: IT stores C-0..B-9, the cell tops out at B-7
    name: 'IT',
    maxChannels: 64,
    maxPatterns: 200,
    maxPatternLength: 200,
    maxInstruments: 99,
    maxPositions: 256,
    maxSampleSize: Infinity,
    sampleBitDepth: [8, 16],
    supportsPanning: true,
    supportsEnvelopes: true,
    supportsGroove: true,
    bpmRange: [32, 255],
    speedRange: [1, 255],
  },
  S3M: {
    volumeRange: [0, 64],
    noteRange: [1, 96],
    volumeColumn: 'volume-only',
    name: 'S3M',
    maxChannels: 32,
    maxPatterns: 100,
    maxPatternLength: 64,
    maxInstruments: 99,
    maxPositions: 256,
    maxSampleSize: Infinity,
    sampleBitDepth: [8],
    supportsPanning: true,
    supportsEnvelopes: false,
    supportsGroove: false,
    bpmRange: [33, 255],
    speedRange: [1, 255],
  },
  HVL: {
    name: 'HVL',
    noteRange: [13, 72], // HivelyTracker C-1..B-5 (hivelyNoteToCell)
    noteOff: false,
    maxChannels: 16,
    maxPatterns: 256,
    maxPatternLength: 64,
    maxInstruments: 63,
    maxPositions: 1000,
    maxSampleSize: 0,
    sampleBitDepth: [],
    supportsPanning: false,
    supportsEnvelopes: false,
    supportsGroove: false,
    bpmRange: [1, 255],
    speedRange: [1, 255],
  },
  AHX: {
    name: 'AHX',
    noteRange: [13, 72], // HivelyTracker C-1..B-5 (hivelyNoteToCell)
    noteOff: false,
    maxChannels: 4,
    maxPatterns: 256,
    maxPatternLength: 64,
    maxInstruments: 63,
    maxPositions: 1000,
    maxSampleSize: 0,
    sampleBitDepth: [],
    supportsPanning: false,
    supportsEnvelopes: false,
    supportsGroove: false,
    bpmRange: [1, 255],
    speedRange: [1, 255],
  },
  FC: {
    name: 'FC',
    maxChannels: 4,
    maxPatterns: 256,
    maxPatternLength: 32,
    maxInstruments: 10,
    maxPositions: 128,
    maxSampleSize: 131070,
    sampleBitDepth: [8],
    supportsPanning: false,
    supportsEnvelopes: false,
    supportsGroove: false,
    bpmRange: [1, 255],
    speedRange: [1, 255],
  },
  // ── Furnace chip-specific formats ──────────────────────────────────────
  // All share base Furnace constraints, differ by chipType and channel count
  ...makeFurnaceChipFormats(),
};

// ── Violation Tracking ──────────────────────────────────────────────────────

export type ViolationType =
  | 'synthInstrument'
  | 'channelCount'
  | 'patternCount'
  | 'patternLength'
  | 'instrumentCount'
  | 'positionCount'
  | 'sampleSize'
  | 'sampleBitDepth'
  | 'masterEffects'
  | 'instrumentEffects'
  | 'automation'
  | 'groove'
  | 'bpmRange'
  | 'speedRange';

const _confirmedViolations = new Set<ViolationType>();

/** When > 0, all format violation checks are suppressed (returns true immediately).
 *  Use suppressFormatChecks() / restoreFormatChecks() around file-loading paths. */
let _suppressDepth = 0;

/** Suppress format violation dialogs (e.g. during file import).
 *  Must be paired with restoreFormatChecks(). Supports nesting. */
export function suppressFormatChecks(): void {
  _suppressDepth++;
}

/** Restore format violation dialogs after a suppress call. */
export function restoreFormatChecks(): void {
  if (_suppressDepth > 0) _suppressDepth--;
}

/** Check if format violation dialogs are currently suppressed. */
export function isFormatChecksSuppressed(): boolean {
  return _suppressDepth > 0;
}

/** Reset all violation confirmations (call on song load) */
export function resetFormatViolations(): void {
  _confirmedViolations.clear();
}

/** Check if a violation type has already been confirmed by the user. */
export function isViolationConfirmed(type: ViolationType): boolean {
  return _confirmedViolations.has(type);
}

/** True if the user has confirmed any edit that breaks the active native format. */
export function hasAnyConfirmedFormatViolation(): boolean {
  return _confirmedViolations.size > 0;
}

// ── Format Detection ────────────────────────────────────────────────────────

/** Detect the active native format from the format store */
export function getActiveFormatLimits(): FormatConstraints | null {
  // When format checks are suppressed (e.g. during tour/import), return null
  // so callers skip all limit checks. This prevents infinite recursion in
  // store methods that call checkFormatViolation().then(() => self()) —
  // when suppressed, the check returns true, causing infinite re-invocation.
  if (_suppressDepth > 0) return null;
  return loadedFormatLimits();
}

/**
 * The loaded native format's limits whether or not format checks are suppressed: for hard storage
 * facts such as the sample slot count (sampleSlots), which hold during a file load too.
 */
export function loadedFormatLimits(): FormatConstraints | null {
  try {
    // No registered store means useFormatStore never evaluated: nothing native is loaded.
    const fmt = getFormatStoreRefOrNull()?.getState() as FormatStore | undefined;
    if (!fmt) return null;
    const hasNative = !!(
      fmt.libopenmptFileData || fmt.uadeEditableFileData || fmt.hivelyFileData ||
      fmt.klysFileData || fmt.c64SidFileData || fmt.musiclineFileData ||
      fmt.jamCrackerFileData || fmt.futurePlayerFileData || fmt.preTrackerFileData ||
      fmt.maFileData || fmt.hippelFileData || fmt.sonixFileData || fmt.pxtoneFileData ||
      fmt.organyaFileData || fmt.sawteethFileData || fmt.eupFileData || fmt.sc68FileData || fmt.zxtuneFileData ||
      fmt.pumaTrackerFileData || fmt.protracker4FileData || fmt.artOfNoiseFileData || fmt.qsfFileData || fmt.gsfFileData || fmt.bdFileData ||
      fmt.sd2FileData || fmt.symphonieFileData || fmt.v2mFileData || fmt.ayFileData || fmt.piyoPiyoFileData ||
      fmt.tfmFileData || fmt.sndhFileData || fmt.hippelStFileData || fmt.gmeFileData || fmt.s98FileData || fmt.stoneTrackerFileData || fmt.amigaHybridFileData || fmt.musicMakerFileData || fmt.eaglePlayerFileData || fmt.nuadeFileData
    );
    if (!hasNative) return null;

    // Eagleplayer formats (MIDI Loriciel, Sound Player, ...) carry their own
    // data model - 192-row MIDI bars, 3-voice row walks - and their own
    // encoders. The MOD 'safe default' below warned 'Format Compatibility' on
    // merely loading MIDI.Cartoons 1 (2026-10-06): no MOD limits for them.
    if (fmt.eaglePlayerFileData || fmt.nuadeFileData) return null;
    // The Amiga Hybrid player has 255 tracks and 256 rows; its exporter names what is over.
    if (fmt.amigaHybridFileData) return null;

    // Detect format from editorMode or fileData
    if (fmt.hivelyFileData) return FORMAT_LIMITS.HVL ?? null;
    if (fmt.editorMode === 'furnace') return null; // Furnace has its own limits
    if (fmt.editorMode === 'klystrack') return null; // Klystrack has its own limits

    // libopenmpt songs keep their own format's limits: an XM has 128
    // instruments, not MOD's 31 (flo boarding warned on instrument 32,
    // 2026-10-18). Formats without an entry fall to MOD, the format the
    // exporter writes them as.
    if (fmt.libopenmptFileData) {
      return (fmt.songFormat && FORMAT_LIMITS[fmt.songFormat]) || FORMAT_LIMITS.MOD;
    }

    // UADE / Amiga formats — use FC limits as a safe default
    // BPM up to the transport's 999: a grid timed in sub-ticks needs more than 255 (Quartet PSG runs at BPM 500), and a
    // clamp at play start is taken as a user edit at Stop, halving the grid speed from the second play on.
    if (fmt.uadeEditableFileData) return FORMAT_LIMITS.FC ? { ...FORMAT_LIMITS.FC, bpmRange: [1, 999] } : null;

    return FORMAT_LIMITS.MOD; // safe default
  } catch {
    return null;
  }
}

/**
 * True when the loaded song's channels are the voices of an emulated sound chip or of a compiled
 * replayer: the Game Boy has four, a SID three, a UADE-editable Amiga song its Paula voices, and
 * no channel can be added or removed (owner 2026-12-07: the Channels input grew a GBS song).
 * Furnace and klystrack stay free: their channel count follows the chosen chips. Tracker formats
 * with a variable channel count keep the limit and confirm dialog of getActiveFormatLimits.
 */
export function channelCountIsFixed(): boolean {
  if (_suppressDepth > 0) return false; // file import builds the channels
  const fmt = getFormatStoreRefOrNull()?.getState() as FormatStore | undefined;
  if (!fmt) return false;
  if (fmt.editorMode === 'furnace' || fmt.editorMode === 'klystrack') return false;
  if (fmt.amigaHybridFileData) return false; // software voices: the exporter writes any number of tracks
  return !!(
    fmt.uadeEditableFileData || fmt.gmeFileData || fmt.c64SidFileData || fmt.sc68FileData || fmt.sndhFileData || fmt.ayFileData ||
    fmt.zxtuneFileData || fmt.s98FileData || fmt.qsfFileData || fmt.gsfFileData || fmt.eaglePlayerFileData || fmt.nuadeFileData
  );
}

// ── Violation Check ─────────────────────────────────────────────────────────

/**
 * Check if an action violates the active format's constraints.
 * Shows a confirmation dialog if it does. Returns true if OK to proceed.
 *
 * Usage in store actions:
 *   const ok = await checkFormatViolation('channelCount',
 *     `Adding channel ${n+1} exceeds MOD limit of 8 channels.`);
 *   if (!ok) return; // user cancelled
 */
export async function checkFormatViolation(
  type: ViolationType,
  message: string,
): Promise<boolean> {
  if (_suppressDepth > 0) return true; // suppressed during file import
  if (_confirmedViolations.has(type)) return true;

  const limits = getActiveFormatLimits();
  if (!limits) return true; // no native format loaded

  const confirmed = await showConfirm({
    title: 'Format Compatibility Warning',
    message: `${message}\n\nThe song can no longer be saved as ${limits.name} — save as .dbx instead.`,
    confirmLabel: 'Continue',
    danger: true,
  });
  if (confirmed) _confirmedViolations.add(type);
  return confirmed;
}

/**
 * Synchronous check — returns the format name if a violation would occur.
 * Used for quick pre-checks before async dialog. Returns null if no violation.
 */
export function wouldViolateFormat(type: ViolationType): string | null {
  if (_suppressDepth > 0) return null;
  if (_confirmedViolations.has(type)) return null;
  const limits = getActiveFormatLimits();
  return limits?.name ?? null;
}

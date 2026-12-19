/**
 * songCapabilities — which UI surfaces apply to the loaded song.
 *
 * Single source of truth for plan 2026-12-06 format-relevant UI. Pure: reads
 * the editable-format registry `ui` blocks and an injected limits table.
 * Components read it through `useSongCapabilities`, never re-derive it.
 *
 * Rules (plan §13): a format with no `ui` block is unrestricted; an empty or
 * new project (no format identity) is unrestricted.
 */
import './EditableFormatRegistry.builtins';
import { getEditableFormat, formatDisplayName, isSynthAllowed, formatIdOfMode, type FormatUiCapabilities, type FormatFamily } from './EditableFormatRegistry';
export { editorOfMode, hasOwnGridEditor } from './EditableFormatRegistry';
import type { FormatConstraints } from '@lib/formatCompatibility';
import { furnaceChipFamilies } from './furnaceChipFamilies';
import type { SynthType } from '@typedefs/instrument';
import { TRACKER_SUB_VIEWS } from '@/stores/uiViews';
import { isPitchedNote, noteValueName, NOTE_HIGHEST } from '@lib/tracker/noteValue';

export type SongCapability = 'fm' | 'sid-filter' | 'filter' | 'macros' | 'wavetables' | 'samples' | 'envelopes' | 'pattern-grid' | 'note-off' | 'pattern-edit'
  /** Furnace dispatch chip register pools (Register View). */
  | 'chip-registers';

export interface SongCapabilityInput {
  activeFormatId?: string | null;
  editorMode?: string | null;
  /** TrackerSong.format ('MOD', 'XM', 'IT', 'S3M', 'HVL' ...). */
  songFormat?: string | null;
  /** patterns[0].importMetadata.sourceFormat: the file's own format when songFormat is only its container. */
  sourceFormat?: string | null;
  /** Raw PSID/RSID loaded (c64SidFileData present). */
  hasRawSid?: boolean;
  /** The song is a DEViLBOX project (.dbx): no format instrument lock. */
  projectDocument?: boolean;
  /** furnaceNative.chipIds: derives the chip families of a format whose descriptor leaves them per song. */
  chipIds?: readonly number[] | null;
}

export interface SongCapabilities {
  /** Resolved registry id, null = unrestricted. */
  formatId: string | null;
  formatName: string | null;
  /** Format family of the song, null = unrestricted. */
  family: FormatFamily | null;
  ui: FormatUiCapabilities | null;
  limits: FormatConstraints | null;
  /** The song's own registry id (layout, carrier or engine id), else formatId; null = blank project. Keys per-format data that needs no `ui` block (name length, manuals). */
  nativeFormatId: string | null;
  /** Longest instrument or sample name the format's file stores, null = no limit. */
  nameLength: number | null;
  has(cap: SongCapability): boolean;
  /** Why a capability is missing, null when present. */
  reason(cap: SongCapability): string | null;
  /** Synth type belongs to the format's instrument set (true when unrestricted). */
  instrumentFits(synthType: SynthType): boolean;
  /** Effect type (cell effTyp) can be stored by the format (true when unrestricted). */
  effectFits(effTyp: number): boolean;
  /** Why an effect type cannot be stored, null when it fits. Full-English warning text. */
  effectReason(effTyp: number): string | null;
}

/** FT2 effect letter: 0-9 then A-Z (base 36). */
const effectLetter = (effTyp: number): string => effTyp.toString(36).toUpperCase();

const SONG_FORMAT_IDS: Record<string, string> = { MOD: 'mod', XM: 'xm', IT: 'it', S3M: 's3m', HVL: 'hively', AHX: 'hively' };

const CAP_NAMES: Record<SongCapability, string> = {
  fm: 'FM operators', 'sid-filter': 'SID filter', filter: 'filter', macros: 'instrument macros',
  wavetables: 'wavetables', samples: 'samples', envelopes: 'envelopes', 'pattern-grid': 'pattern grid', 'note-off': 'note-off', 'pattern-edit': 'editable pattern grid',
  'chip-registers': 'chip registers',
};

/**
 * Patterns imported from a playback-only source (UADE classic, raw SID) are read-only: the native
 * engine plays the original binary, so an edit would never be heard. Shared by typing and menu edits.
 */
export function patternSourceEditable(sourceFormat: string | null | undefined): boolean {
  return sourceFormat !== 'UADE' && sourceFormat !== 'SID';
}

function withUi(id: string | null | undefined): string | null {
  return id && getEditableFormat(id)?.ui ? id : null;
}

export function resolveCapabilityFormatId(input: SongCapabilityInput): string | null {
  // A native format parses into a MOD-shaped song; its songFormat 'MOD' is the container, not
  // the format, so it must not inherit MOD's limits. Native = activeFormatId set, a native editor
  // mode (MaxTrax), or a sourceFormat that names another format (DSMI AMF).
  const native = !!input.activeFormatId
    || (!!input.editorMode && input.editorMode !== 'classic')
    || (!!input.sourceFormat && input.sourceFormat !== input.songFormat);
  return withUi(input.activeFormatId)
    ?? withUi(formatIdOfMode(input.editorMode))
    ?? withUi(input.songFormat && !native ? SONG_FORMAT_IDS[input.songFormat] : null)
    ?? (input.hasRawSid ? withUi('sid') : null);
}

/** The format whose instrument lock (N14) applies; null = none. A .dbx project keeps its source format for replay but holds any instrument. */
export function instrumentLockFormatId(input: SongCapabilityInput): string | null {
  return input.projectDocument ? null : resolveCapabilityFormatId(input);
}

/**
 * Instrument and sample name field per format id, in bytes (one byte per character), as the writer
 * named on each line stores it. Exporter files live in src/lib/export.
 *
 * No entry = no limit: the name has no fixed field. Furnace, Hively, Sawteeth and IFF SMUS store a
 * name of any length; OctaMED, 669, Graoumf Tracker 2, Symphonie, PumaTracker, SID Factory II and
 * CheeseCutter exports write no instrument name at all. Add an entry together with the writer.
 */
const INSTRUMENT_NAME_LENGTHS: Readonly<Record<string, number>> = {
  mod: 22, // modExport.ts sample header
  xm: 22, // XMExporter.ts instrument and sample header
  it: 25, // soundlib ITTools.h name[26], last byte is the terminator
  s3m: 27, // soundlib S3MTools.h name[28], last byte is the terminator
  sonicArranger: 30, // SonicArrangerExporter.ts
  stx: 27, // STXExporter.ts
  soundfx: 22, // SoundFXExporter.ts
  synthesis: 27, // SynthesisExporter.ts
  soundControl: 16, // SoundControlExporter.ts
  stp: 30, // STPExporter.ts
  amosMusicBank: 16, // AMOSMusicBankExporter.ts
  kris: 22, // KRISExporter.ts
  digiBooster: 30, // DigiBoosterExporter.ts
  digiBoosterPro: 30, // DigiBoosterProExporter.ts
  dtm_204: 22, // DTMExporter.ts
  dtm_pt: 22, // DTMExporter.ts
  quadraComposer: 20, // QuadraComposerExporter.ts
  zoundMonitor: 40, // ZoundMonitorExporter.ts
  startrekkerAM: 22, // StartrekkerAMExporter.ts
  faceTheMusic: 30, // FaceTheMusicExporter.ts
  ims: 22, // IMSExporter.ts
  inStereo1: 23, // InStereo1Exporter.ts
  inStereo2: 20, // InStereo2Exporter.ts
  chuckBiscuits: 32, // ChuckBiscuitsExporter.ts
  unic: 20, // UNICExporter.ts
  dss: 30, // DSSExporter.ts
  dsm_dyn: 22, // DSMDynExporter.ts
  oktalyzer: 20, // OktalyzerExporter.ts
  soundMon: 24, // soundMonExport.ts
  musicLine: 31, // MusicLineExporter.ts, 32-byte field with a terminator
  digitalMugician: 12, // DigitalMugicianExporter.ts
  composer667: 13, // Composer667Exporter.ts
  tcbTracker: 8, // TCBTrackerExporter.ts
  sidMon2: 31, // SidMon2Writer.ts
  digitalSymphony: 63, // DigitalSymphonyExporter.ts, 6-bit length byte
  jamCracker: 31, // jamExport.ts
  ult: 32, // ULTExporter.ts
  klystrack: 32, // KlysEngine.ts
  jxs: 31, // jxsInstrument.ts, 32-byte field with a terminator
};

/** The song's own registry id: most native formats have no `ui` block, so the active id and the editor mode's id are read around the capability resolution that drops them. */
export function nativeFormatId(input: SongCapabilityInput): string | null {
  return input.activeFormatId || resolveCapabilityFormatId(input) || formatIdOfMode(input.editorMode) || null;
}

/** Longest instrument name the song's format stores, null = no limit (blank project, unknown format, no fixed field). */
export function instrumentNameLimit(input: SongCapabilityInput): number | null {
  const id = nativeFormatId(input);
  return (id && INSTRUMENT_NAME_LENGTHS[id]) || null;
}

/** `name` as a fixed byte field can hold it: cut at `limit`, and '?' for a character outside the field's one byte. */
export function capInstrumentName(name: string, limit: number | null): string {
  return limit === null ? name : name.replace(/[\u0100-\u{10ffff}]/gu, '?').slice(0, limit);
}

function present(ui: FormatUiCapabilities | null, limits: FormatConstraints | null, cap: SongCapability): boolean {
  if (!ui) return true;
  switch (cap) {
    case 'fm': return !ui.chipFamilies || ui.chipFamilies.includes('fm');
    case 'sid-filter': return ui.filter !== undefined ? ui.filter === 'sid' : !ui.chipFamilies || ui.chipFamilies.includes('sid');
    case 'filter': return ui.filter !== 'none';
    case 'macros': return ui.macros !== false;
    case 'wavetables': return ui.wavetables !== false;
    case 'samples': return ui.usesSamples !== false;
    case 'envelopes': return limits?.supportsEnvelopes !== false;
    case 'pattern-grid': return ui.hasPatternGrid !== false;
    case 'note-off': return ui.noteOff !== false && limits?.noteOff !== false;
    case 'pattern-edit': return ui.hasPatternGrid !== false;
    // Register View reads the Furnace dispatch chips; only chip formats run them.
    case 'chip-registers': return ui.family === 'chip-fm' || ui.family === 'chip-psg';
  }
}

export function songCapabilities(
  input: SongCapabilityInput,
  limitsTable: Readonly<Record<string, FormatConstraints>> = {},
): SongCapabilities {
  const formatId = resolveCapabilityFormatId(input);
  const descUi = formatId ? getEditableFormat(formatId)?.ui ?? null : null;
  // Furnace: chips vary per song, so the families come from the song's chips.
  const songFamilies = descUi && !descUi.chipFamilies ? furnaceChipFamilies(input.chipIds) : null;
  const ui = descUi && songFamilies ? { ...descUi, chipFamilies: songFamilies } : descUi;
  const limits = ui?.limits ? limitsTable[ui.limits] ?? null : null;
  const formatName = formatId ? formatDisplayName(formatId) : null;
  const sourceEditable = patternSourceEditable(input.sourceFormat);
  // A playback-only source (UADE, raw SID) plays the original binary: no editable grid, no dispatch chips.
  const has = (cap: SongCapability) => ((cap !== 'pattern-edit' && cap !== 'chip-registers') || sourceEditable) && present(ui, limits, cap);
  return {
    formatId, formatName, family: ui?.family ?? null, ui, limits, nativeFormatId: nativeFormatId(input), nameLength: instrumentNameLimit(input),
    has,
    reason: (cap) => has(cap) ? null : `${formatName ?? 'Playback-only'} songs have no ${CAP_NAMES[cap]}`,
    instrumentFits: (synthType) => isSynthAllowed(instrumentLockFormatId(input), synthType),
    effectFits: (effTyp) => !ui?.effectTypes || ui.effectTypes.includes(effTyp),
    effectReason: (effTyp) => !ui?.effectTypes || ui.effectTypes.includes(effTyp) ? null
      : `${formatName} cannot store effect ${effectLetter(effTyp)}. Only effects ${ui.effectTypes.map(effectLetter).join(' ')} can be entered.`,
  };
}

/** Value kinds an editor input can check against the song's format limits (plan §11.3). */
export type LimitedValueKind = 'bpm' | 'speed' | 'volume' | 'sampleBitDepth';

const RANGE_LABEL = { bpm: 'BPM', speed: 'speed', volume: 'volume' } as const;

function rangeFor(limits: FormatConstraints, kind: Exclude<LimitedValueKind, 'sampleBitDepth'>): [number, number] | undefined {
  return kind === 'bpm' ? limits.bpmRange : kind === 'speed' ? limits.speedRange : limits.volumeRange;
}

/** Is `value` allowed by `limits`? null limits = unrestricted. Same check for editors, stores and exporters. */
export function valueAllowed(
  limits: FormatConstraints | null, kind: LimitedValueKind, value: number,
): { ok: true } | { ok: false; reason: string } {
  if (!limits) return { ok: true };
  if (kind === 'sampleBitDepth') {
    return limits.sampleBitDepth.includes(value as 8 | 16) ? { ok: true }
      : { ok: false, reason: `${limits.name} samples are ${limits.sampleBitDepth.join(' or ')}-bit` };
  }
  const range = rangeFor(limits, kind);
  if (!range) return { ok: true };
  const [lo, hi] = range;
  return value >= lo && value <= hi ? { ok: true }
    : { ok: false, reason: `${limits.name} ${RANGE_LABEL[kind]} is ${lo} to ${hi}` };
}

/** Clamp an input value into the format's range (bit depth snaps to the deepest allowed depth not above it). */
export function clampToLimits(limits: FormatConstraints | null, kind: LimitedValueKind, value: number): number {
  if (!limits) return value;
  if (kind === 'sampleBitDepth') {
    const depths = [...limits.sampleBitDepth].sort((a, b) => a - b);
    return [...depths].reverse().find((d) => d <= value) ?? depths[0];
  }
  const range = rangeFor(limits, kind);
  if (!range) return value;
  return Math.min(range[1], Math.max(range[0], value));
}

/** Cell fields a typed entry checks against the format limits (plan §11.5 P-L3). */
export type CellEntryField = 'note' | 'instrument' | 'volumeColumn' | 'effectParam';

/**
 * Format check for one typed cell value: the value to store (clamped where the format has a range)
 * or the reason it cannot be stored. null limits = unrestricted. `effTyp` names the effect an
 * 'effectParam' belongs to. Clearing (0) always passes.
 */
export function limitCellEntry(
  limits: FormatConstraints | null, field: CellEntryField, value: number, effTyp = 0,
): { ok: true; value: number } | { ok: false; reason: string } {
  if (!limits || value === 0) return { ok: true, value };
  switch (field) {
    case 'note': {
      if (value > NOTE_HIGHEST && limits.noteOff === false) return { ok: false, reason: `${limits.name} has no note-off` };
      const r = limits.noteRange;
      if (!r || !isPitchedNote(value) || (value >= r[0] && value <= r[1])) return { ok: true, value };
      return { ok: false, reason: `${limits.name} notes run from ${noteValueName(r[0])} to ${noteValueName(r[1])}` };
    }
    case 'instrument':
      return { ok: true, value: Math.min(value, limits.maxInstruments) };
    case 'volumeColumn':
      if (limits.volumeColumn === 'none') return { ok: false, reason: `${limits.name} has no volume column` };
      // 0x10-0x50 is set volume 0-64; everything above is an FT2 column command.
      if (limits.volumeColumn === 'volume-only' && value > 0x50) return { ok: false, reason: `The ${limits.name} volume column stores a volume only` };
      return { ok: true, value };
    case 'effectParam':
      return { ok: true, value: effTyp === limits.setVolumeEffect ? clampToLimits(limits, 'volume', value) : value };
  }
}

/** Cell fields a write carries that the format limits cover, and the limitCellEntry check each uses. */
const LIMITED_CELL_FIELDS = [
  ['note', 'note'], ['instrument', 'instrument'], ['volume', 'volumeColumn'], ['eff', 'effectParam'], ['eff2', 'effectParam'],
] as const;
export type LimitedCellField = typeof LIMITED_CELL_FIELDS[number][0];
type LimitedCellValues = Partial<Record<LimitedCellField | 'effTyp' | 'effTyp2', number>>;

/**
 * limitCellEntry over every limited field a cell write carries (paste, fill, interpolate, MCP, context menu):
 * `patch` with clamped values and the refused fields left out, the refused field names and the first reason.
 * `base` (the cell before the write) supplies the effect type when the write sets a parameter only.
 */
export function limitCellPatch<T extends LimitedCellValues>(
  limits: FormatConstraints | null, patch: T, base: LimitedCellValues = {},
): { patch: T; refused: LimitedCellField[]; reason: string | null } {
  const out: T = { ...patch };
  const refused: LimitedCellField[] = [];
  let reason: string | null = null;
  for (const [field, entry] of LIMITED_CELL_FIELDS) {
    const value = patch[field];
    if (typeof value !== 'number') continue;
    const effTyp = field === 'eff' ? (patch.effTyp ?? base.effTyp) : field === 'eff2' ? (patch.effTyp2 ?? base.effTyp2) : undefined;
    const r = limitCellEntry(limits, entry, value, effTyp);
    if (r.ok) { (out as LimitedCellValues)[field] = r.value; continue; }
    delete (out as LimitedCellValues)[field];
    refused.push(field);
    reason ??= r.reason;
  }
  return { patch: out, refused, reason };
}

/** Effect columns a channel draws: its imported count (default 1, as the grid), capped at what the format stores (S3M: 1). */
export function formatEffectColumns(metaCols: number | undefined, ui: SongCapabilities['ui']): number {
  const n = metaCols ?? 1;
  return ui?.effectColumns !== undefined ? Math.min(n, ui.effectColumns) : n;
}

/**
 * Column visibility with the columns the song's format lacks switched off. The stored user
 * toggles stay untouched, so a toggle cannot bring back a column the format has no place for.
 * Unrestricted song (no ui block / no limits) = `vis` unchanged.
 */
/** True when the song format stores a volume column (volume scale/fade ops need one). Unrestricted song = true. */
export function hasVolumeColumn(caps: Pick<SongCapabilities, 'ui' | 'limits'>): boolean {
  return !(caps.limits?.volumeColumn === 'none' || caps.ui?.volumeColumn === false);
}

/** Advanced Edit items of the block, channel and order list menus. */
export type AdvancedEditItem =
  | 'reverse-block' | 'repeat-block' | 'scale-volume' | 'fade-volume' | 'remap-instrument'
  | 'find-replace' | 'song-cleanup' | 'export-xp-xt';

/**
 * One gate for every Advanced Edit menu item: the song needs an editable pattern grid, volume
 * ops need a volume column, and the FT2 .xp/.xt files only hold XM/MOD patterns.
 */
export function advancedEditFits(
  caps: Pick<SongCapabilities, 'has' | 'ui' | 'limits' | 'formatId'>, item: AdvancedEditItem,
): boolean {
  if (!caps.has('pattern-edit')) return false;
  switch (item) {
    case 'scale-volume':
    case 'fade-volume': return hasVolumeColumn(caps);
    case 'export-xp-xt': return caps.formatId === 'xm' || caps.formatId === 'mod';
    default: return true;
  }
}

export function formatColumnVisibility<T extends { volume: boolean; effect2: boolean; pan: boolean }>(
  vis: T, caps: Pick<SongCapabilities, 'ui' | 'limits'>,
): T {
  const noVolume = !hasVolumeColumn(caps);
  const noEffect2 = caps.ui?.effectColumns !== undefined && caps.ui.effectColumns < 2;
  const noPan = caps.limits?.supportsPanning === false;
  if (!noVolume && !noEffect2 && !noPan) return vis;
  return { ...vis, volume: vis.volume && !noVolume, effect2: vis.effect2 && !noEffect2, pan: vis.pan && !noPan };
}

/**
 * Tracker sub-views a song can open: Matrix, Grid and Piano Roll edit the tracker store's pattern grid,
 * so a stream format keeps Tracker only. A stored name that is no sub-view (any more) fits no song. GoatTracker projects its song into that store (gtTrackerProjection).
 */
export function trackerViewFits(caps: Pick<SongCapabilities, 'has' | 'ui'>, mode: string): boolean {
  return mode === 'tracker' || ((TRACKER_SUB_VIEWS as readonly string[]).includes(mode) && caps.has('pattern-grid'));
}

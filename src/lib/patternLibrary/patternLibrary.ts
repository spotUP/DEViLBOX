/**
 * Pattern library (GF-5): a saved pattern is cells plus the instruments those cells use.
 * Pure rules only: what is saved, whether a song can take it, how its instruments land in
 * the song (identical one reused, others on free ids) and the bundle file. Storage is
 * patternLibraryDB.ts, the song edits are usePatternLibraryStore.
 */
import type { TrackerCell, Pattern, BlockSelection } from '@/types/tracker';
import type { InstrumentConfig } from '@/types/instrument/defaults';
import type { InstrumentChange } from '@stores/useHistoryStore';
import type { SongCapabilities } from '@/lib/formats/songCapabilities';
import { limitCellPatch } from '@/lib/formats/songCapabilities';
import { toTypedJson, fromTypedJson } from '@/lib/persistence/typedJson';
import { readStampedInstrument, stampInstrument } from '@/lib/persistence/migrations';

/** Bump with a migration in readStored/parseBundle when the stored shape changes. */
export const PATTERN_LIBRARY_SCHEMA = 1;
export const BUNDLE_FORMAT = 'devilbox-pattern-bundle';
export const BUNDLE_EXTENSION = '.dbpat';

/** The kinds a user can give a saved pattern, in menu order. */
export const PATTERN_KINDS = [
  { value: 'drums', label: 'Drums' },
  { value: 'bass', label: 'Bass' },
  { value: 'melody', label: 'Melody' },
] as const;
export type PatternKind = (typeof PATTERN_KINDS)[number]['value'];

/** The kind, or undefined ("Other") for none and for one this app does not know. */
export const knownKind = (value: unknown): PatternKind | undefined => PATTERN_KINDS.find((k) => k.value === value)?.value;

export interface LibraryPattern {
  schema: number;
  id: string;
  name: string;
  /** Chosen by the user, never guessed. Absent: shown as "Other". */
  kind?: PatternKind;
  /** Milliseconds since 1970. */
  createdAt: number;
  /** Name of the song it was saved from. */
  from: string;
  rows: number;
  channels: Array<{ name: string; rows: TrackerCell[] }>;
  /** The instruments the cells use, with the ids the cells refer to. */
  instruments: InstrumentConfig[];
}

/** The entries the panel lists. `kind` is a pattern kind, 'other' (no kind) or 'all'. */
export function filterPatterns(entries: readonly LibraryPattern[], query: string, kind: string): LibraryPattern[] {
  const text = query.trim().toLowerCase();
  return entries.filter((e) => e.name.toLowerCase().includes(text) && (kind === 'all' || (knownKind(e.kind) ?? 'other') === kind));
}

/** The instrument numbers the cells use, further note columns included. */
export function usedInstrumentIds(columns: readonly (readonly TrackerCell[] | null)[]): Set<number> {
  const used = new Set<number>();
  for (const column of columns) for (const cell of column ?? []) {
    if (cell.instrument) used.add(cell.instrument);
    for (const extra of cell.extraNotes ?? []) if (extra.instrument) used.add(extra.instrument);
  }
  return used;
}

/** The whole pattern, or the selected block of it, with the instruments its cells use. */
export function buildLibraryPattern(
  pattern: Pattern, selection: BlockSelection | null, instruments: readonly InstrumentConfig[],
  info: { id: string; name: string; kind?: PatternKind; from: string; createdAt: number },
): LibraryPattern {
  const ch0 = selection ? Math.min(selection.startChannel, selection.endChannel) : 0;
  const ch1 = selection ? Math.max(selection.startChannel, selection.endChannel) : pattern.channels.length - 1;
  const row0 = selection ? Math.min(selection.startRow, selection.endRow) : 0;
  const row1 = selection ? Math.max(selection.startRow, selection.endRow) : pattern.length - 1;
  const channels = pattern.channels.slice(ch0, ch1 + 1).map((c) => ({
    name: c.name ?? '',
    rows: structuredClone(c.rows.slice(row0, row1 + 1)),
  }));
  const used = usedInstrumentIds(channels.map((c) => c.rows));
  return {
    schema: PATTERN_LIBRARY_SCHEMA, ...info, rows: row1 - row0 + 1, channels,
    instruments: structuredClone(instruments.filter((i) => used.has(i.id))),
  };
}

function sameValue(a: unknown, b: unknown): boolean {
  if (a === b) return true;
  if (a instanceof ArrayBuffer && b instanceof ArrayBuffer) return sameValue(new Uint8Array(a), new Uint8Array(b));
  if (ArrayBuffer.isView(a) && ArrayBuffer.isView(b)) {
    const x = new Uint8Array(a.buffer, a.byteOffset, a.byteLength);
    const y = new Uint8Array(b.buffer, b.byteOffset, b.byteLength);
    return x.length === y.length && x.every((v, i) => v === y[i]);
  }
  if (!a || !b || typeof a !== 'object' || typeof b !== 'object') return false;
  if (Array.isArray(a) !== Array.isArray(b)) return false;
  const x = a as Record<string, unknown>, y = b as Record<string, unknown>;
  // A sample with audio on both sides: the url is session-only. A reopened tab keeps only the url: then the url decides.
  const ignored = x.audioBuffer && y.audioBuffer ? 'url' : x.url && x.url === y.url ? 'audioBuffer' : null;
  const keys = (o: Record<string, unknown>) => Object.keys(o).filter((k) => k !== ignored && o[k] !== undefined);
  const kx = keys(x);
  return kx.length === keys(y).length && kx.every((k) => sameValue(x[k], y[k]));
}

/** Same instrument apart from its slot and the ids of its effects (the store renames those when they clash). */
export function sameInstrument(a: InstrumentConfig, b: InstrumentConfig): boolean {
  const strip = (i: InstrumentConfig) => ({
    ...i, id: 0,
    effects: i.effects?.map((e) => ({ ...e, id: '' })),
  });
  return sameValue(strip(a), strip(b));
}

export interface InstrumentPlan {
  /** Entry instrument id to the song id its cells get. */
  map: Map<number, number>;
  /** The instruments the insert adds, for the undo step. Reused ones are not in it. */
  changes: InstrumentChange[];
}

/**
 * Where each instrument of a library pattern lands in the song: an identical instrument already
 * there is reused; a sample in a song with a slot limit takes a free sample slot; the others take
 * `nextId` (the store's allocator). A refusal when one does not fit: nothing is added then.
 */
export function planInstruments(
  entry: Pick<LibraryPattern, 'instruments'>, song: readonly InstrumentConfig[],
  room: { nextId: (taken: number[]) => number | undefined; freeSampleSlots: number[] | null },
): InstrumentPlan | { refusal: string; refusedId: number } {
  const map = new Map<number, number>();
  const changes: InstrumentChange[] = [];
  const taken = song.map((i) => i.id);
  const slots = room.freeSampleSlots ? [...room.freeSampleSlots] : null;
  for (const inst of entry.instruments) {
    const twin = song.find((s) => sameInstrument(s, inst));
    if (twin) { map.set(inst.id, twin.id); continue; }
    const isSample = inst.synthType === 'Sampler' || inst.synthType === 'Player';
    const id = isSample && slots ? slots.shift() : room.nextId(taken);
    if (id === undefined) {
      return { refusedId: inst.id, refusal: isSample && slots
        ? `The song has no empty sample slot left for "${inst.name}".`
        : `The song has no free instrument number left for "${inst.name}".` };
    }
    taken.push(id);
    map.set(inst.id, id);
    changes.push({ id, before: structuredClone(song.find((s) => s.id === id) ?? null), after: { ...structuredClone(inst), id } });
  }
  return { map, changes };
}

/** The entry's cells with their instrument numbers moved to the song's. */
export function remapCells(entry: LibraryPattern, map: ReadonlyMap<number, number>): TrackerCell[][] {
  return remapColumns(entry.channels.map((c) => c.rows), map);
}

/** Copies of the cells with every instrument number (further note columns too) moved through the map. */
export function remapColumns(columns: readonly (readonly TrackerCell[])[], map: ReadonlyMap<number, number>): TrackerCell[][] {
  return columns.map((rows) => rows.map((source) => {
    const cell = structuredClone(source);
    cell.instrument = map.get(cell.instrument) ?? cell.instrument;
    for (const extra of cell.extraNotes ?? []) if (extra.instrument) extra.instrument = map.get(extra.instrument) ?? extra.instrument;
    return cell;
  }));
}

export interface InsertTarget {
  /** Channels and rows the song has from the insert point on. */
  channels: number;
  rows: number;
  /** True when the insert adds a pattern. */
  newPattern: boolean;
  patternCount: number;
}

/** Why the open song cannot take this pattern whole, or null. Nothing is ever dropped to make it fit. */
export function insertRefusal(entry: LibraryPattern, target: InsertTarget, caps: SongCapabilities): string | null {
  const noEdit = caps.reason('pattern-edit');
  if (noEdit) return `${noEdit}.`;
  if (entry.channels.length > target.channels) {
    return `"${entry.name}" has ${entry.channels.length} channels and the song has room for ${target.channels} here.`;
  }
  if (entry.rows > target.rows) return `"${entry.name}" has ${entry.rows} rows and there is room for ${target.rows} here.`;
  const limits = caps.limits;
  if (target.newPattern && limits) {
    if (target.patternCount >= limits.maxPatterns) return `${limits.name} songs hold at most ${limits.maxPatterns} patterns.`;
    if (entry.rows > limits.maxPatternLength) return `${limits.name} patterns hold at most ${limits.maxPatternLength} rows.`;
  }
  for (const inst of entry.instruments) {
    if (!caps.instrumentFits(inst.synthType)) return `${caps.formatName ?? 'This song'} cannot hold the instrument "${inst.name}" (${inst.synthType}).`;
  }
  for (const channel of entry.channels) {
    for (const cell of channel.rows) {
      for (const effTyp of [cell.effTyp, cell.effTyp2]) {
        const reason = effTyp ? caps.effectReason(effTyp) : null;
        if (reason) return reason;
      }
      const limited = limitCellPatch(limits, { note: cell.note, volume: cell.volume, eff: cell.eff, eff2: cell.eff2, effTyp: cell.effTyp, effTyp2: cell.effTyp2 });
      if (limited.reason) return `${limited.reason}.`;
    }
  }
  return null;
}

/** The stored form (database and bundle file): each instrument carries the schema it was saved with. */
export const toStoredPattern = (p: LibraryPattern): LibraryPattern => ({ ...p, instruments: p.instruments.map(stampInstrument) });
export const fromStoredPattern = (p: LibraryPattern): LibraryPattern => ({ ...p, instruments: p.instruments.map(readStampedInstrument) });

/** The bundle file text for these patterns. */
export function bundleToJson(entries: readonly LibraryPattern[]): string {
  return JSON.stringify({ format: BUNDLE_FORMAT, schema: PATTERN_LIBRARY_SCHEMA, patterns: toTypedJson(entries.map(toStoredPattern)) });
}

const isRecord = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v);
const isCount = (v: unknown): v is number => typeof v === 'number' && Number.isInteger(v) && v >= 0;
const CELL_NUMBERS = ['note', 'instrument', 'volume', 'effTyp', 'eff', 'effTyp2', 'eff2'] as const;

/** Why a stored or bundled pattern is unusable, or null. Checks every cell and instrument. */
export function patternProblem(p: unknown): string | null {
  if (!isRecord(p)) return 'is not a pattern';
  if (p.schema !== PATTERN_LIBRARY_SCHEMA) return `has version ${String(p.schema)}, this app reads version ${PATTERN_LIBRARY_SCHEMA}`;
  if (typeof p.name !== 'string' || !p.name.trim()) return 'has no name';
  if (typeof p.from !== 'string' || typeof p.createdAt !== 'number') return 'has no origin';
  if (!isCount(p.rows) || p.rows < 1) return 'has no rows';
  if (!Array.isArray(p.channels) || p.channels.length < 1) return 'has no channels';
  for (const [c, channel] of p.channels.entries()) {
    if (!isRecord(channel) || !Array.isArray(channel.rows) || channel.rows.length !== p.rows) return `channel ${c + 1} does not have ${p.rows} rows`;
    for (const [r, cell] of channel.rows.entries()) {
      if (!isRecord(cell) || CELL_NUMBERS.some((k) => !isCount(cell[k]))) return `channel ${c + 1} row ${r} is not a pattern cell`;
    }
  }
  if (!Array.isArray(p.instruments)) return 'has no instrument list';
  const ids = new Set<number>();
  for (const inst of p.instruments) {
    if (!isRecord(inst) || !isCount(inst.id) || inst.id < 1 || typeof inst.synthType !== 'string' || typeof inst.name !== 'string') return 'holds a broken instrument';
    if (ids.has(inst.id)) return `holds instrument ${inst.id} twice`;
    ids.add(inst.id);
  }
  return null;
}

/**
 * The patterns of a bundle file. Throws an Error with a full-sentence reason when any part of the
 * file is unusable: the caller stores nothing then.
 */
export function parseBundle(text: string): LibraryPattern[] {
  let doc: unknown;
  try { doc = JSON.parse(text); } catch { throw new Error('The file is not a pattern library bundle: it is not readable.'); }
  if (!isRecord(doc) || doc.format !== BUNDLE_FORMAT) throw new Error('The file is not a pattern library bundle.');
  if (doc.schema !== PATTERN_LIBRARY_SCHEMA) {
    throw new Error(`The bundle has version ${String(doc.schema)} and this app reads version ${PATTERN_LIBRARY_SCHEMA}.`);
  }
  if (!Array.isArray(doc.patterns) || doc.patterns.length === 0) throw new Error('The bundle holds no patterns.');
  let patterns: unknown[];
  try { patterns = fromTypedJson<unknown[]>(doc.patterns); } catch { throw new Error('The bundle holds damaged sample data.'); }
  patterns.forEach((p, i) => {
    const problem = patternProblem(p);
    if (problem) throw new Error(`The bundle is broken: pattern ${i + 1} ${problem}. Nothing was added.`);
  });
  return (patterns as LibraryPattern[]).map((p) => ({ ...fromStoredPattern(p), kind: knownKind(p.kind) }));
}

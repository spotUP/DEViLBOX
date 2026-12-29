/**
 * namedEffectColumn - the cells of a channel whose effect column is written in the format's own code (effectNotation 'named').
 *
 * Amiga Hybrid is the one format with it: a cell holds a command and two parameter bytes (effTyp, eff, eff2). The grid shows
 * the code of engine/amigahybrid/amigaHybridCommands ("A0F", "S0F40"), the words of the command are its hover help, and the
 * accent and slide of an acid note are the marks of the flag columns. Every reader of the cell calls here: the snapshot the
 * renderers draw, the hover help, the command list and the MCP cell text.
 *
 * A knob command acts on the working patch of its track, the patch of the instrument last named in the track. The player keeps
 * that patch from one pattern to the next, so above the first instrument of a pattern the patterns played before it are read,
 * in song order. Only a track that no pattern has given an instrument yet has no known kind: there a knob that is not the
 * same in every kind reads "Unknown Knob <number>" in the hover help.
 */
import { hybridAcidWords, hybridCellText, hybridClearedColumn, hybridColumnBytes, hybridColumnText, hybridCommandWords, hybridGridSlot, HYBRID_GRID_COLUMNS, HYBRID_MAX_COLUMNS, HYBRID_SET_PARAMETER, HYBRID_SLIDE_PARAMETER, type HybridCommandWords, type HybridTrackPatch } from '@/engine/amigahybrid/amigaHybridCommands';
import { HYBRID_PARAMS, hybridValueText, type AmigaHybridConfig } from '@/engine/amigahybrid/amigaHybridParams';
import { useInstrumentStore } from '@/stores/useInstrumentStore';
import { useTrackerStore } from '@/stores/useTrackerStore';

interface NamedCell { instrument?: number; effTyp?: number; eff?: number; eff2?: number; effTyp3?: number; eff3?: number; eff4?: number; effTyp5?: number; eff5?: number; eff6?: number; effTyp7?: number; eff7?: number; eff8?: number; flag1?: number; flag2?: number; flag3?: number; flag4?: number }
interface NamedChannel { channelMeta?: { effectNotation?: string; effectCols?: number } | null; rows: readonly NamedCell[] }
type Instruments = ReadonlyArray<{ id: number; amigaHybrid?: AmigaHybridConfig }>;

/** The mix period of a song without an instrument: 28604 Hz, the format's first rate. */
const DEFAULT_PERIOD = 124;

const storeInstruments = (): Instruments => useInstrumentStore.getState().instruments;

/** The last instrument named in `channel` at or above `row`; undefined when there is none. */
function lastInstrument(channel: NamedChannel, row: number): number | undefined {
  for (let r = Math.min(row, channel.rows.length - 1); r >= 0; r--) {
    const id = channel.rows[r]?.instrument;
    if (id) return id;
  }
  return undefined;
}

/**
 * The instrument a channel of the open song still has from the patterns played before its own. A pattern that stands in the
 * order more than once is read at the current position when that holds it, else at its first place.
 */
export function carriedInstrument(channel: NamedChannel): number | undefined {
  const { patterns, patternOrder, currentPositionIndex } = useTrackerStore.getState();
  let track = -1;
  const own = patterns.findIndex((p) => (track = (p.channels as readonly NamedChannel[]).indexOf(channel)) >= 0);
  if (own < 0) return undefined;
  const position = patternOrder[currentPositionIndex] === own ? currentPositionIndex : patternOrder.indexOf(own);
  for (let i = position - 1; i >= 0; i--) {
    const before = patterns[patternOrder[i]]?.channels[track];
    const id = before && lastInstrument(before, before.rows.length - 1);
    if (id) return id;
  }
  return undefined;
}

/** The patch the commands of `row` act on. */
export function namedTrackPatch(channel: NamedChannel, row: number, instruments: Instruments = storeInstruments()): HybridTrackPatch {
  const period = instruments.find((i) => i.amigaHybrid)?.amigaHybrid?.period ?? DEFAULT_PERIOD;
  const id = lastInstrument(channel, row) ?? carriedInstrument(channel);
  return id ? { kind: instruments.find((i) => i.id === id)?.amigaHybrid?.kind, period } : { period };
}

/** The command of command place `column` (0 to 3, as the file has it) of a row in words; null for an empty cell or a channel that is not written by name. */
export function namedEffectWords(channel: NamedChannel | undefined, row: number, instruments: Instruments = storeInstruments(), column = 0): HybridCommandWords | null {
  const cell = channel?.rows[row];
  if (!channel || !cell || channel.channelMeta?.effectNotation !== 'named') return null;
  return hybridCommandWords(...hybridColumnBytes(cell, column), namedTrackPatch(channel, row, instruments));
}

/** Grid columns a named channel shows: the knob column, then its effect columns, held to what a cell of the format has (hybridGridSlot). */
export const namedEffectColumns = (channel: NamedChannel): number => 1 + Math.max(1, Math.min(HYBRID_MAX_COLUMNS, channel.channelMeta?.effectCols ?? 1));
const GRID_COLUMNS = Array.from({ length: HYBRID_GRID_COLUMNS }, (_, column) => column);
const COLUMNS = Array.from({ length: HYBRID_MAX_COLUMNS }, (_, column) => column);

const isNamed = (channel: NamedChannel | undefined): channel is NamedChannel => channel?.channelMeta?.effectNotation === 'named';
const codeOf = (cell: NamedCell | undefined, column = 0): string => hybridColumnText(cell, column);

/** The codes of a row as the grid writes them, left to right, for text output (MCP cell text); '' for an empty cell or another notation. */
export function namedEffectText(channel: NamedChannel | undefined, row: number): string {
  return isNamed(channel) ? COLUMNS.map((column) => codeOf(channel.rows[row], column)).filter(Boolean).join(' ') : '';
}

/** The meaning of a row in words, with its acid marks: "Vibrato 4 12", "Accent and Slide"; '' when the row has neither. */
export function namedEffectHelp(channel: NamedChannel | undefined, row: number, instruments: Instruments = storeInstruments()): string {
  if (!isNamed(channel)) return '';
  return [...COLUMNS.map((column) => hybridCellText(namedEffectWords(channel, row, instruments, column), Infinity)), hybridAcidWords(channel.rows[row])].filter(Boolean).join(', ');
}

/** The fields that empty the command under the cursor of a named channel (`column` = its grid column in `row`); null for another notation or column. */
export function namedClearPatch(channel: NamedChannel | undefined, columnType: string, column: number, row: number): ReturnType<typeof hybridClearedColumn> | null {
  return isNamed(channel) && (columnType === 'effTyp' || columnType === 'effParam' || columnType === 'effParam2') ? hybridClearedColumn(hybridGridSlot(channel.rows[row], column)) : null;
}

/** The grid text of every grid column, the knob column first, [column][row] ('' = empty); undefined for a channel of another notation. */
export function namedEffectTexts(channel: NamedChannel): string[][] | undefined {
  return isNamed(channel) ? GRID_COLUMNS.slice(0, namedEffectColumns(channel)).map((column) => channel.rows.map((cell) => codeOf(cell, hybridGridSlot(cell, column)))) : undefined;
}

/** Hover help of a named cell (`column` = its grid column): the words of its command, the knob name and value in the knob column, or on a flag column (`columnType` flag1 to flag4) of its acid marks. */
export function namedEffectDescription(channel: NamedChannel | undefined, row: number, columnType = 'effTyp', column = 0): { command: string; name: string; meaning: string; value: string } | null {
  if (!isNamed(channel)) return null;
  if (columnType.startsWith('flag')) {
    const marks = hybridAcidWords(channel.rows[row]);
    return marks ? { command: 'Acid Note', name: marks, meaning: 'Read when the note of the cell starts.', value: 'Saved as command 12' } : null;
  }
  const place = hybridGridSlot(channel.rows[row], column);
  const words = namedEffectWords(channel, row, undefined, place);
  if (!words) return null;
  const labels = words.choice?.fields.map((f) => f.label).join(', ');
  return { command: codeOf(channel.rows[row], place), name: words.name, meaning: labels ?? 'The player does nothing with this number.', value: words.value };
}

/**
 * What the pointer reads on the bar of knob `key` (the key of the patch, 'vowel') on a row: the command of the row that moves
 * this knob in its own words ("Slide Cutoff" "+1"), else the knob's name and the lane value (0 to 1) as the knob shows it
 * ("Vowel" "O to U 9%"). null on a track whose kind is not known: the caller shows the plain lane value.
 */
export function namedKnobReading(channel: NamedChannel | undefined, row: number, key: string, laneValue: number | null, instruments: Instruments = storeInstruments()): { name: string; value: string } | null {
  if (!isNamed(channel)) return null;
  const patch = namedTrackPatch(channel, row, instruments);
  const def = patch.kind === undefined ? undefined : HYBRID_PARAMS[patch.kind].find((d) => d.key === key && d.bit === undefined);
  if (!def) return null;
  for (const column of COLUMNS) {
    const words = namedEffectWords(channel, row, instruments, column);
    if (words?.choice?.parameter === def.offset && (words.choice.command === HYBRID_SET_PARAMETER || words.choice.command === HYBRID_SLIDE_PARAMETER)) return { name: words.name, value: words.value };
  }
  if (laneValue === null) return null;
  // The inverse of hybridLaneValue (lib/automation/hybridKnobLane.ts).
  const byte = def.min < 0 ? Math.round(laneValue * 255) - 128 : Math.round(laneValue * def.max);
  return { name: def.label, value: def.options ? def.options[byte] ?? String(byte) : hybridValueText(def, byte, patch.period) };
}

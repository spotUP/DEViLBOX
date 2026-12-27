/**
 * namedEffectColumn - the cells of a channel whose effect column is written in the format's own code (effectNotation 'named').
 *
 * Amiga Hybrid is the one format with it: a cell holds a command and two parameter bytes (effTyp, eff, eff2). The grid shows
 * the code of engine/amigahybrid/amigaHybridCommands ("A0F", "S0F40"), the words of the command are its hover help, and the
 * accent and slide of an acid note are the marks of the flag columns. Every reader of the cell calls here: the snapshot the
 * renderers draw, the hover help, the command list and the MCP cell text.
 *
 * A knob command acts on the working patch of its track, the patch of the instrument last named in the track. Only the rows
 * of this pattern are read: above the first instrument of a pattern the kind is not known, and a knob that is not the same
 * in every kind reads "Unknown Knob <number>" in the hover help.
 * shortcut: the kind is not carried over from the pattern played before, upgrade when songs set knobs before naming an instrument.
 */
import { hybridAcidWords, hybridCellText, hybridCodeText, hybridCommandWords, type HybridCommandWords, type HybridTrackPatch } from '@/engine/amigahybrid/amigaHybridCommands';
import type { AmigaHybridConfig } from '@/engine/amigahybrid/amigaHybridParams';
import { useInstrumentStore } from '@/stores/useInstrumentStore';

interface NamedCell { instrument?: number; effTyp?: number; eff?: number; eff2?: number; flag1?: number; flag2?: number; flag3?: number; flag4?: number }
interface NamedChannel { channelMeta?: { effectNotation?: string } | null; rows: readonly NamedCell[] }
type Instruments = ReadonlyArray<{ id: number; amigaHybrid?: AmigaHybridConfig }>;

/** The mix period of a song without an instrument: 28604 Hz, the format's first rate. */
const DEFAULT_PERIOD = 124;

const storeInstruments = (): Instruments => useInstrumentStore.getState().instruments;

/** The patch the commands of `row` act on. */
export function namedTrackPatch(channel: NamedChannel, row: number, instruments: Instruments = storeInstruments()): HybridTrackPatch {
  const period = instruments.find((i) => i.amigaHybrid)?.amigaHybrid?.period ?? DEFAULT_PERIOD;
  for (let r = Math.min(row, channel.rows.length - 1); r >= 0; r--) {
    const id = channel.rows[r]?.instrument;
    if (id) return { kind: instruments.find((i) => i.id === id)?.amigaHybrid?.kind, period };
  }
  return { period };
}

/** The command of a row in words; null for an empty cell or a channel that is not written by name. */
export function namedEffectWords(channel: NamedChannel | undefined, row: number, instruments: Instruments = storeInstruments()): HybridCommandWords | null {
  const cell = channel?.rows[row];
  if (!channel || !cell || channel.channelMeta?.effectNotation !== 'named') return null;
  return hybridCommandWords(cell.effTyp ?? 0, cell.eff ?? 0, cell.eff2 ?? 0, namedTrackPatch(channel, row, instruments));
}

const isNamed = (channel: NamedChannel | undefined): channel is NamedChannel => channel?.channelMeta?.effectNotation === 'named';
const codeOf = (cell: NamedCell | undefined): string => hybridCodeText(cell?.effTyp ?? 0, cell?.eff ?? 0, cell?.eff2 ?? 0);

/** The code of a row as the grid writes it, for text output (MCP cell text); '' for an empty cell or another notation. */
export function namedEffectText(channel: NamedChannel | undefined, row: number): string {
  return isNamed(channel) ? codeOf(channel.rows[row]) : '';
}

/** The meaning of a row in words, with its acid marks: "Vibrato 4 12", "Accent and Slide"; '' when the row has neither. */
export function namedEffectHelp(channel: NamedChannel | undefined, row: number, instruments: Instruments = storeInstruments()): string {
  if (!isNamed(channel)) return '';
  return [hybridCellText(namedEffectWords(channel, row, instruments), Infinity), hybridAcidWords(channel.rows[row])].filter(Boolean).join(', ');
}

/** The grid text of every row ('' = empty); undefined for a channel of another notation. */
export function namedEffectTexts(channel: NamedChannel): string[] | undefined {
  return isNamed(channel) ? channel.rows.map(codeOf) : undefined;
}

/** Hover help of a named cell: the words of its command, or on a flag column (`columnType` flag1 to flag4) of its acid marks. */
export function namedEffectDescription(channel: NamedChannel | undefined, row: number, columnType = 'effTyp'): { command: string; name: string; meaning: string; value: string } | null {
  if (!isNamed(channel)) return null;
  if (columnType.startsWith('flag')) {
    const marks = hybridAcidWords(channel.rows[row]);
    return marks ? { command: 'Acid Note', name: marks, meaning: 'Read when the note of the cell starts.', value: 'Saved as command 12' } : null;
  }
  const words = namedEffectWords(channel, row);
  if (!words) return null;
  const labels = words.choice?.fields.map((f) => f.label).join(', ');
  return { command: codeOf(channel.rows[row]), name: words.name, meaning: labels ?? 'The player does nothing with this number.', value: words.value };
}

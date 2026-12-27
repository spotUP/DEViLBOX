/**
 * namedEffectColumn - the words of a channel whose effect cells are written by name (effectNotation 'named').
 *
 * Amiga Hybrid is the one format with it: a cell holds a command and two parameter bytes (effTyp, eff, eff2), and the words
 * come from engine/amigahybrid/amigaHybridCommands. Every reader of the cell text calls here: the snapshot the renderers draw,
 * the hover help, the command list and the MCP cell text.
 *
 * A knob command acts on the working patch of its track, the patch of the instrument last named in the track. Only the rows
 * of this pattern are read: above the first instrument of a pattern the kind is not known, and a knob that is not the same
 * in every kind shows as "Unknown Knob <number>".
 * shortcut: the kind is not carried over from the pattern played before, upgrade when songs set knobs before naming an instrument.
 */
import { NAMED_EFFECT_CHARS } from './effectNotation';
import { hybridCellText, hybridCommandWords, type HybridCommandWords, type HybridTrackPatch } from '@/engine/amigahybrid/amigaHybridCommands';
import type { AmigaHybridConfig } from '@/engine/amigahybrid/amigaHybridParams';
import { useInstrumentStore } from '@/stores/useInstrumentStore';

interface NamedCell { instrument?: number; effTyp?: number; eff?: number; eff2?: number }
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

/** The words of a row uncut, for text output (MCP cell text); '' for an empty cell. */
export function namedEffectText(channel: NamedChannel | undefined, row: number, instruments: Instruments = storeInstruments()): string {
  return hybridCellText(namedEffectWords(channel, row, instruments), Infinity);
}

/** The grid text of every row ('' = empty), cut to the width of the column; undefined for a channel not written by name. */
export function namedEffectTexts(channel: NamedChannel, instruments: Instruments = storeInstruments()): string[] | undefined {
  if (channel.channelMeta?.effectNotation !== 'named') return undefined;
  const period = instruments.find((i) => i.amigaHybrid)?.amigaHybrid?.period ?? DEFAULT_PERIOD;
  let patch: HybridTrackPatch = { period };
  return channel.rows.map((cell) => {
    if (cell.instrument) patch = { kind: instruments.find((i) => i.id === cell.instrument)?.amigaHybrid?.kind, period };
    return hybridCellText(hybridCommandWords(cell.effTyp ?? 0, cell.eff ?? 0, cell.eff2 ?? 0, patch), NAMED_EFFECT_CHARS);
  });
}

/** Hover help of a named cell, in the words of the grid. */
export function namedEffectDescription(channel: NamedChannel | undefined, row: number): { command: string; name: string; meaning: string; value: string } | null {
  const words = namedEffectWords(channel, row);
  if (!words) return null;
  const labels = words.choice?.fields.map((f) => f.label).join(', ');
  return { command: words.choice?.group ?? 'Unknown', name: words.name, meaning: labels ?? 'The player does nothing with this number.', value: words.value };
}

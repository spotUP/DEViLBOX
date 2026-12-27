import type { TrackerSong } from '@/engine/TrackerReplayer';
import type { Pattern, TrackerCell } from '@/types';
import { editedCells } from '@/lib/song/gridBaseline';

/**
 * Names each effect a file leaves out once in `warnings`, with the first place it stood. A number above 0F has no command at
 * all, whatever its parameter; a lower one is named with the parameter the format has no equal for.
 */
export function leftOutEffects(warnings: string[], format: string): (cell: TrackerCell, pattern: number, row: number, channel: number) => void {
  const told = new Set<string>();
  const hex = (n: number): string => n.toString(16).toUpperCase().padStart(2, '0');
  return (cell, pattern, row, channel) => {
    const name = cell.effTyp > 0x0F ? hex(cell.effTyp) : `${hex(cell.effTyp)} ${hex(cell.eff)}`;
    if (told.has(name)) return;
    told.add(name);
    warnings.push(`Effect ${name} has no ${format} equal and was left out (first at pattern ${pattern}, row ${row}, channel ${channel + 1}).`);
  };
}

/** Names the effects of edited cells that a module saved over its loaded bytes cannot hold (`holds` false). */
export function nameEditsLeftOut(patterns: readonly Pattern[], warnings: string[], format: string, holds: (effTyp: number, eff: number) => boolean): void {
  const leftOut = leftOutEffects(warnings, format);
  for (const { pattern, row, channel, cell } of editedCells(patterns)) {
    if (!holds(cell.effTyp ?? 0, cell.eff ?? 0)) leftOut(cell, pattern, row, channel);
  }
}

/**
 * The song without effects above `last`, for formats that number their effects as ProTracker does. Their cells have 4 bits
 * for the effect: a higher number cut to 4 bits is another command (global volume 10 would become arpeggio 0). Each
 * effect left out is named in `warnings`.
 */
export function modEffectsOnly(song: TrackerSong, warnings: string[], format: string, last = 0x0F): TrackerSong {
  const leftOut = leftOutEffects(warnings, format);
  let changed = false;
  const patterns = song.patterns.map((pattern, p) => {
    if (!pattern.channels.some((c) => c.rows.some((cell) => (cell?.effTyp ?? 0) > last))) return pattern;
    changed = true;
    return { ...pattern, channels: pattern.channels.map((channel, ch) => ({ ...channel, rows: channel.rows.map((cell, row) => {
      if ((cell?.effTyp ?? 0) <= last) return cell;
      leftOut(cell, p, row, ch);
      return { ...cell, effTyp: 0, eff: 0 };
    }) })) };
  });
  return changed ? { ...song, patterns } : song;
}

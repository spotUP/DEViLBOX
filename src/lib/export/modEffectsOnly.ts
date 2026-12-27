import type { TrackerSong } from '@/engine/TrackerReplayer';

/**
 * The song without effects above `last`, for formats that number their effects as ProTracker does. Their cells have 4 bits
 * for the effect: a higher number cut to 4 bits is another command (global volume 10 would become arpeggio 0). Each
 * effect left out is named once in `warnings`, with the first place it stood.
 */
export function modEffectsOnly(song: TrackerSong, warnings: string[], format: string, last = 0x0F): TrackerSong {
  const told = new Set<number>();
  const patterns = song.patterns.map((pattern, p) => {
    if (!pattern.channels.some((c) => c.rows.some((cell) => (cell?.effTyp ?? 0) > last))) return pattern;
    return { ...pattern, channels: pattern.channels.map((channel, ch) => ({ ...channel, rows: channel.rows.map((cell, row) => {
      if ((cell?.effTyp ?? 0) <= last) return cell;
      if (!told.has(cell.effTyp)) {
        told.add(cell.effTyp);
        const hex = cell.effTyp.toString(16).toUpperCase().padStart(2, '0');
        warnings.push(`Effect ${hex} has no ${format} equal and was left out (first at pattern ${p}, row ${row}, channel ${ch + 1}).`);
      }
      return { ...cell, effTyp: 0, eff: 0 };
    }) })) };
  });
  return told.size ? { ...song, patterns } : song;
}

/**
 * Reality AdLib Tracker songs saved before 2026-12-23. Version 1: the instruments have modulator and carrier exchanged.
 * Version 2: the reader followed no real layout, the grid is empty and the instruments are noise. Today's decode always
 * sets adplugFileData beside radFileData, so a save with radFileData alone is an old one.
 */
import type { TrackerSong } from '@/engine/TrackerReplayer';
import { parseAdPlugFile } from '@/lib/import/formats/AdPlugParser';
import { isRad2File, isRadFile } from '@/lib/import/formats/radFormat';
import type { InstrumentConfig, OPL3Config } from '@/types/instrument';
import type { Pattern } from '@/types/tracker';

function exchangeOperators(opl3: OPL3Config): OPL3Config {
  const other: Record<string, string> = { op1: 'op2', op2: 'op1' };
  return Object.fromEntries(Object.entries(opl3).map(([key, v]) => [(other[key.slice(0, 3)] ?? key.slice(0, 3)) + key.slice(3), v])) as OPL3Config;
}

/** Null when nothing is to do. `song` is set when the whole song was read again. Fills in `engine`; patterns and instruments are new objects. */
export function migrateRadSong(
  patterns: Pattern[], instruments: InstrumentConfig[], engine: object,
): { patterns: Pattern[]; instruments: InstrumentConfig[]; song?: TrackerSong } | null {
  const eng = engine as { radFileData?: ArrayBuffer | Uint8Array; adplugFileData?: ArrayBuffer; adplugFileName?: string };
  if (!eng.radFileData || eng.adplugFileData) return null;
  const file = new Uint8Array(eng.radFileData).slice();
  if (!isRadFile(file)) return null;
  const name = patterns[0]?.importMetadata?.sourceFile ?? 'song.rad';
  let fresh: TrackerSong;
  try {
    fresh = parseAdPlugFile(file.buffer, name);
  } catch (e) {
    console.warn('[migration] saved RAD module not readable, song kept as saved', e);
    return null;
  }
  if (isRad2File(file) && patterns.some((p) => p.channels.some((c) => c.rows.some((r) => r.note || r.instrument || r.effTyp)))) {
    // Notes typed into the empty grid are the user's song now, not an edit of the file.
    delete eng.radFileData;
    return null;
  }
  Object.assign(eng, { adplugFileData: file.buffer, adplugFileName: name });
  if (isRad2File(file)) return { patterns: fresh.patterns, instruments: fresh.instruments, song: fresh };
  const stored = fresh.instruments.length;
  return { patterns, instruments: instruments.map((i) => (i.opl3 && i.id <= stored ? { ...i, opl3: exchangeOperators(i.opl3) } : i)) };
}

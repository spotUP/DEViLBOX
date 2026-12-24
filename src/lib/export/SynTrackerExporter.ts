/**
 * SynTrackerExporter.ts — write an edited SynTracker song back to its native binary.
 *
 * SynTracker uses PER-CHANNEL position lists: each of the 4 channels has its own list of
 * pattern indices, so a song position combines four independently-chosen patterns. The parser
 * builds one combined pattern per song position (patterns[pos].channels[ch]); this exporter
 * writes each channel's cells back to that channel's underlying pattern block.
 *
 * Cells are stored losslessly (raw SynTracker bytes: note, instrument, effect cmd, effect val
 * — see SynTrackerParser), so re-encoding an unedited module is byte-identical to the original.
 * Synth instruments (slots 1-16) are written back too: the record's volume and the 64-byte wave and
 * parameter block, edited bytes only (writeSynTrackerSynths).
 * We start from the original file bytes (uadeEditableFileData) to preserve the header, sample
 * names, position lists, and any patterns not referenced by the position lists.
 *
 * Reference: third-party/uade-3.05/amigasrc/players/wanted_team/SynTracker (magic SYNTRACKER-SONG:)
 */
import type { TrackerSong } from '@/engine/TrackerReplayer';
import { patchModuleByLayout } from './layoutPatch';
import { parseSynTrackerFile, writeSynTrackerSynths } from '@/lib/import/formats/SynTrackerParser';

export function exportSynTrackerFile(song: TrackerSong, warnings: string[] = []): Uint8Array {
  const original = song.uadeEditableFileData;
  if (!original) {
    throw new Error('SynTracker export requires the original file data (uadeEditableFileData)');
  }
  // Only the cells edited since load are written (patchModuleByLayout). Writing every position's cells would let a later
  // position that shares a pattern block with an edited one overwrite the edit with its unedited copy.
  const layout = song.uadePatternLayout ?? parseSynTrackerFile(original, 'song.synmod').uadePatternLayout;
  const source = new Uint8Array(original);
  if (!layout) return source.slice(); // too short to hold a pattern
  const { bytes, unplaced } = patchModuleByLayout(original, layout, song.patterns);
  if (unplaced.length > 0) warnings.push(`${unplaced.length} edit(s) on rows the module has no place for were not saved`);
  writeSynTrackerSynths(source, bytes, song.instruments);
  return bytes;
}

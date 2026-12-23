/**
 * UADEChipRAMPatternReader — Read pattern data from UADE's emulated chip RAM
 * after a song is loaded, and populate the TrackerStore with decoded cells.
 *
 * This is the key mechanism for displaying pattern data for packed/compiled
 * Amiga formats. The 68k replayer has already unpacked the data into chip RAM;
 * we read it back and decode it using the format's uadePatternLayout.
 *
 * Architecture:
 *   UADE loads packed module → unpacks into chip RAM → 68k replayer plays
 *   → this reader reads chip RAM → decodeCell() → TrackerStore patterns
 */

import type { UADEPatternLayout } from './UADEPatternEncoder';
import { getCellFileOffset, decodeModCell, playedNoteOf, transposesNotes } from './UADEPatternEncoder';
import type { UADEChipEditor } from './UADEChipEditor';
import { looksLikeRealPatternData, describeRejection } from './chipRamReadPlausibility';

/**
 * Read patterns from chip RAM and update the TrackerStore.
 * Call this after UADE has loaded a song that has stub patterns.
 */
export async function populatePatternsFromChipRAM(
  chipEditor: UADEChipEditor,
  layout: UADEPatternLayout,
  /**
   * How many instruments the song has. Used to tell a real pattern block from
   * arbitrary chip RAM that happens to decode — see `chipRamReadPlausibility`.
   * Omit only when genuinely unknown; the check then cannot run.
   */
  instrumentCount = 0,
): Promise<{ patternsRead: number; cellsDecoded: number; nonEmptyCells: number }> {
  // A layout that writes its own cells (writeCell) has no per-cell byte view
  // to decode: its parser's grid is the song.
  if (layout.writeCell) return { patternsRead: 0, cellsDecoded: 0, nonEmptyCells: 0 };
  // The MOD fallback decoder reads 4 bytes: a narrower cell (CustomMade's 1-byte note) decoded as MOD turned every note
  // byte into a bogus note and instrument ((byte & 15) << 8 as a period) 500 ms after play started.
  if (!layout.decodeCell && layout.bytesPerCell !== 4) return { patternsRead: 0, cellsDecoded: 0, nonEmptyCells: 0 };

  const moduleBase = await chipEditor.getModuleBase();
  if (!moduleBase || moduleBase === 0) {
    console.warn('[ChipRAMReader] No module base address — cannot read patterns');
    return { patternsRead: 0, cellsDecoded: 0, nonEmptyCells: 0 };
  }

  const decode = layout.decodeCell ?? decodeModCell;

  // Read entire pattern data block in one read for efficiency
  const totalPatternBytes = layout.numPatterns * layout.rowsPerPattern * layout.numChannels * layout.bytesPerCell;
  const allBytes = await chipEditor.readBytes(
    moduleBase + layout.patternDataFileOffset,
    totalPatternBytes,
  );

  if (allBytes.length === 0) {
    console.warn('[ChipRAMReader] Empty pattern data block');
    return { patternsRead: 0, cellsDecoded: 0, nonEmptyCells: 0 };
  }

  // Import TrackerStore dynamically to avoid circular deps
  const { useTrackerStore } = await import('@/stores/useTrackerStore');
  const store = useTrackerStore.getState();

  let cellsDecoded = 0;
  let nonEmptyCells = 0;
  let outOfRangeInstrumentCells = 0;

  // Build new pattern objects (store state is frozen/immutable)
  const updatedPatterns = store.patterns.map((pattern, pat) => {
    if (pat >= layout.numPatterns) return pattern;

    const newChannels = pattern.channels.map((channel, ch) => {
      if (ch >= layout.numChannels) return channel;

      const newRows = channel.rows.map((existingRow, row) => {
        if (row >= layout.rowsPerPattern) return existingRow;

        const fileOffset = getCellFileOffset(layout, pat, row, ch) - layout.patternDataFileOffset;
        if (fileOffset < 0 || fileOffset + layout.bytesPerCell > allBytes.length) return existingRow;

        const cellBytes = allBytes.slice(fileOffset, fileOffset + layout.bytesPerCell);
        const cell = decode(cellBytes, fileOffset + layout.patternDataFileOffset);
        cellsDecoded++;
        // decodeCell gives the stored note; the grid shows the played note (a rest, 97, has no transpose).
        if (transposesNotes(layout) && cell.note > 0 && cell.note < 97) {
          cell.note = playedNoteOf(layout, pat, row, ch, { note: cell.note }, cell.instrument || undefined) ?? existingRow.note;
        }

        if (cell.note > 0 || cell.instrument > 0 || cell.effTyp > 0) {
          nonEmptyCells++;
          if (instrumentCount > 0 && cell.instrument > instrumentCount) outOfRangeInstrumentCells++;
          // A decoder fills the fields its bytes hold; an empty decoded field never erases what the parser put
          // there (note-only decoders such as Future Composer BSI or Fred Gray leave instrument/effects empty).
          const merged = { ...existingRow, ...cell };
          if (!cell.note) merged.note = existingRow.note;
          if (!cell.instrument) merged.instrument = existingRow.instrument;
          if (!cell.volume) merged.volume = existingRow.volume;
          if (!cell.effTyp && !cell.eff) { merged.effTyp = existingRow.effTyp; merged.eff = existingRow.eff; }
          if (!cell.effTyp2 && !cell.eff2) { merged.effTyp2 = existingRow.effTyp2; merged.eff2 = existingRow.eff2; }
          return merged;
        }
        return existingRow;
      });

      return { ...channel, rows: newRows };
    });

    return { ...pattern, channels: newChannels };
  });

  // Publish only a read that can actually BE this song's patterns. Any four
  // bytes decode to something, so `nonEmptyCells > 0` used to pass on pure
  // noise and put it on screen as the score.
  const stats = { cellsDecoded, nonEmptyCells, outOfRangeInstrumentCells };
  if (looksLikeRealPatternData(stats, instrumentCount)) {
    store.loadPatterns(updatedPatterns);
    console.log(`[ChipRAMReader] Read ${layout.numPatterns} patterns, ${cellsDecoded} cells, ${nonEmptyCells} non-empty`);
  } else {
    console.warn(`[ChipRAMReader] Discarded the read: ${describeRejection(stats, instrumentCount)}.`
      + ' The grid stays empty rather than showing something that is not the song.');
    return { patternsRead: 0, cellsDecoded, nonEmptyCells: 0 };
  }
  return { patternsRead: layout.numPatterns, cellsDecoded, nonEmptyCells };
}

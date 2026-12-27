/**
 * The TFMX grid is a time grid: a row is a pattern tick, and a command sits on the tick it plays (TFMXParser,
 * tfmxCommandTicks). A grid edit that changes how many ticks a command holds the track (the wait of a Wait command
 * or of a note-with-wait) moves every later command of that voice. The
 * layout is not patched cell by cell: the grid is decoded again from the edited bytes by the same parse the import
 * runs (useFormatStore.reprojectTFMXGrid), so there is one layout path.
 */
import { encodeOverLoaded } from '@/engine/uade/UADEPatternEncoder';
import type { TrackerSong } from '../TrackerReplayer';
import type { LiveCellEdit } from '../replayer/liveCellEdits';
import { tfmxCommandTicks } from '@/lib/import/formats/TFMXParser';

/**
 * True when one of the edited cells gives a command a different number of ticks than the command it replaces.
 * Each command word is compared on its own: a delay edit (TFMX_DELAY_EFFTYP) takes ticks from one wait and gives
 * them to another, so the row's sum stays the same while its commands move.
 */
export function editChangesTfmxTicks(song: TrackerSong, edits: readonly LiveCellEdit[]): boolean {
  const layout = song.uadePatternLayout;
  const bytes = song.tfmxFileData ? new Uint8Array(song.tfmxFileData) : null;
  if (!layout?.encodeCell || !layout.getCellFileOffset || !bytes) return false;
  return edits.some(({ pattern, row, channel, cell }) => {
    const at = layout.getCellFileOffset!(pattern, row, channel);
    if (at < 0) return true; // splits the wait it lies in, or is refused: both show in the grid laid out again
    if (at + 4 > bytes.length) return false;
    const stored = bytes.slice(at, at + layout.bytesPerCell);
    // A stacked row encodes to several commands: compare the ticks of them all.
    const encoded = encodeOverLoaded(layout, cell, stored, channel, pattern, row);
    if (at + encoded.length > bytes.length) return false;
    for (let i = 0; i + 4 <= encoded.length; i += 4) if (tfmxCommandTicks(encoded, i) !== tfmxCommandTicks(bytes, at + i)) return true;
    for (const run of layout.extraCellRuns?.(pattern, row, channel, cell) ?? []) {
      if (run.offset + 4 > bytes.length) continue;
      if (tfmxCommandTicks(run.bytes, 0) !== tfmxCommandTicks(bytes, run.offset)) return true;
    }
    return false;
  });
}

/**
 * True when an edited cell holds a command the grid shows in more than one cell (TFMXNativeData.gridSharedOffsets:
 * the passes of a track loop, or one TFMX pattern in several steps). The copies are one stored command, so the
 * grid is laid out again from the edited bytes and every copy shows the edit.
 */
export async function editHitsSharedTfmxCommand(edits: readonly LiveCellEdit[]): Promise<boolean> {
  // The format store holds the grid as laid out last (reprojectTFMXGrid); the song handed to the edit route does not carry tfmxNative.
  const { useFormatStore } = await import('@stores/useFormatStore');
  const native = useFormatStore.getState().tfmxNative;
  const offsetOf = useFormatStore.getState().uadePatternLayout?.getCellFileOffset;
  if (!native?.gridSharedOffsets?.length || !offsetOf) return false;
  const shared = new Set(native.gridSharedOffsets);
  return edits.some(({ pattern, row, channel }) => {
    if (shared.has(offsetOf(pattern, row, channel))) return true;
    const stack = native.gridStackOffsets?.[pattern] ?? [];
    for (let i = 0; i + 2 < stack.length; i += 3) if (stack[i + 1] === channel && stack[i + 2] === row && shared.has(stack[i])) return true;
    return false;
  });
}

/** Lay the grid out again from the edited bytes (and hand the running tune the module). */
export async function relayoutTfmxGrid(): Promise<void> {
  const { useFormatStore } = await import('@stores/useFormatStore');
  await useFormatStore.getState().reprojectTFMXGrid();
}

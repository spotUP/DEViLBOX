/**
 * What a row does to a channel's volume, with or without a note on it.
 *
 * The channel volume belongs to the channel, not to a note (OpenMPT soundlib/Snd_fx.cpp ProcessEffects, `chn.nVolume`,
 * the same for MOD, XM, S3M and IT): an instrument number sets it to the instrument's default volume, also on a row
 * without a note; then the volume column sets it, then Cxx. A note without an instrument number plays at what is there.
 */
import { isPitchedNote } from '@/lib/tracker/noteValue';
import { decodeVolumeColumn, VOLUME_COLUMN_MAX } from '@/lib/tracker/volumeColumn';
import type { TrackerCell } from '@/types';
import { cellSetVolumeLevel } from './furnaceCellEffects';

/** The volume (0-64) the row itself writes: Cxx before the volume column. Null: neither. */
export function rowWrittenVolume(row: TrackerCell, editorMode: string | null | undefined): number | null {
  // `effect` is the old text form of the first effect column ("C20").
  const cell = row.effTyp === undefined && row.effect
    ? { ...row, effTyp: parseInt(row.effect[0], 16), eff: parseInt(row.effect.substring(1), 16) } : row;
  const level = cellSetVolumeLevel(cell) ?? decodeVolumeColumn(row.volume, editorMode);
  return level === null ? null : Math.round(level * VOLUME_COLUMN_MAX);
}

/** The channel volume (0-64) the row leaves behind, or null when it does not touch it. */
export function rowChannelVolume(row: TrackerCell, instrumentDefault: number, editorMode: string | null | undefined): number | null {
  const written = rowWrittenVolume(row, editorMode);
  if (written !== null) return written;
  return row.instrument && (!row.note || isPitchedNote(row.note)) ? instrumentDefault : null;
}

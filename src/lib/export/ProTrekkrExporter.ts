/**
 * ProTrekkr / NoiseTrekker export. The song file it was loaded from is opened in the ProTrekkr
 * module (protrekkr-wasm), every grid field that differs from what the importer read is written back
 * into the cell's raw bytes (ptk_set_cell), and ProTrekkr's own Save_Ptk + Pack_Data write the .ptk
 * (ptk_save). Bytes the grid does not show (extra note columns, raw notes above the grid range, panning
 * under a set volume) stay as they were. This file only maps grid fields to raw bytes.
 */

import type { TrackerSong } from '@/engine/TrackerReplayer';
import type { TrackerCell } from '@/types';
import { NOTE_OFF_VALUE, noteValueToPitch } from '@/lib/tracker/noteValue';
import { getColumnField } from '@/lib/tracker/noteColumns';
import { openProTrekkrSong } from '@/engine/protrekkr/protrekkrGridWasm';
import { PROTREKKR_PITCH_OFFSET, protrekkrNoteToCell, volumeColumn } from '@lib/import/formats/ProTrekkrParser';

const CELL_BYTES = 42;
const NOTE_PAIRS = 16;
const VOLUME = NOTE_PAIRS * 2;
const PANNING = VOLUME + 1;
const FX = VOLUME + 2;

function rawNote(note: number): number {
  if (note === 0) return 121;
  if (note === NOTE_OFF_VALUE) return 120;
  const pitch = noteValueToPitch(note) ?? note;
  return Math.max(0, Math.min(119, pitch + PROTREKKR_PITCH_OFFSET));
}

/** The cell's raw bytes: `base` with each grid field that decodes differently from it replaced. */
export function encodeProTrekkrCell(cell: TrackerCell, base: Uint8Array, noteCols: number, effectCols: number): Uint8Array {
  const b = base.slice(0, CELL_BYTES);
  for (let col = 0; col < Math.max(1, noteCols); col++) {
    const note = (col === 0 ? cell.note : getColumnField(cell, col, 'note')) ?? 0;
    const instrument = (col === 0 ? cell.instrument : getColumnField(cell, col, 'instrument')) ?? 0;
    if (note !== protrekkrNoteToCell(b[col * 2])) b[col * 2] = rawNote(note);
    if (instrument !== (b[col * 2 + 1] === 255 ? 0 : b[col * 2 + 1] + 1)) b[col * 2 + 1] = instrument === 0 ? 255 : instrument - 1;
  }
  const vol = cell.volume ?? 0;
  if (vol !== volumeColumn(b[VOLUME], b[PANNING])) {
    if (vol >= 0x10 && vol <= 0x50) b[VOLUME] = vol - 0x10;
    else if (vol >= 0xc0 && vol <= 0xcf) { b[VOLUME] = 255; b[PANNING] = (vol & 15) << 3; }
    else { b[VOLUME] = 255; b[PANNING] = 255; }
  }
  const fx: Array<[number | undefined, number | undefined]> = [[cell.effTyp, cell.eff], [cell.effTyp2, cell.eff2], [cell.effTyp3, cell.eff3], [cell.effTyp4, cell.eff4]];
  fx.slice(0, Math.max(1, effectCols)).forEach(([t, v], i) => { b[FX + i * 2] = t ?? 0; b[FX + i * 2 + 1] = v ?? 0; });
  return b;
}

/** The .ptk bytes of the song, with the grid's edits. */
export async function buildProTrekkrFile(song: TrackerSong): Promise<Uint8Array> {
  if (!song.protrekkrFileData) throw new Error('ProTrekkr export needs the song file it was loaded from');
  const m = await openProTrekkrSong(new Uint8Array(song.protrekkrFileData));
  const buf = m._malloc(CELL_BYTES);
  try {
    song.patterns.forEach((pattern, p) => {
      pattern.channels.forEach((channel, t) => {
        const noteCols = m._ptk_note_columns(t);
        const effectCols = m._ptk_effect_columns(t);
        channel.rows.forEach((cell, r) => {
          const at = m._ptk_cell(p, r, t);
          const base = m.HEAPU8.slice(at, at + CELL_BYTES);
          const bytes = encodeProTrekkrCell(cell, base, noteCols, effectCols);
          if (bytes.every((v, i) => v === base[i])) return;
          m.HEAPU8.set(bytes, buf);
          m._ptk_set_cell(p, r, t, buf);
        });
      });
    });
    const size = m._ptk_save();
    const out = m._ptk_saved();
    return m.HEAPU8.slice(out, out + size);
  } finally {
    m._free(buf);
  }
}

export async function exportProTrekkr(song: TrackerSong, baseName: string): Promise<{ data: Uint8Array; filename: string; warnings: string[] }> {
  return { data: await buildProTrekkrFile(song), filename: `${baseName}.ptk`, warnings: [] };
}

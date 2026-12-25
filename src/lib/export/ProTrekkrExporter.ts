/**
 * ProTrekkr / NoiseTrekker export. The song file it was loaded from is opened in the ProTrekkr
 * module (protrekkr-wasm), every grid field that differs from what the importer read is written back
 * into the cell's raw bytes (ptk_set_cell), and ProTrekkr's own Save_Ptk + Pack_Data write the .ptk
 * (ptk_save). The panning byte comes from cell.pan. Bytes the grid does not hold (raw notes above the
 * grid range) stay as they were. This file only maps grid fields to raw bytes.
 */

import type { TrackerSong } from '@/engine/TrackerReplayer';
import type { TrackerCell } from '@/types';
import type { PositionTable } from '@/types/tracker';
import { NOTE_OFF_VALUE, noteValueToPitch } from '@/lib/tracker/noteValue';
import { getColumnField } from '@/lib/tracker/noteColumns';
import { openProTrekkrSong, writeProTrekkrParams, type ProTrekkrModule } from '@/engine/protrekkr/protrekkrGridWasm';
import { applyProTrekkrFieldEdits } from '@/engine/protrekkr/protrekkrFieldEdits';
import { useFormatStore } from '@stores/useFormatStore';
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
  // Panning byte first (cell.pan, 0..128), then the volume column; both compare against the file's bytes.
  const shownVolume = volumeColumn(b[VOLUME], b[PANNING]);
  const pan = cell.pan ?? 255;
  if (pan !== (b[PANNING] <= 128 ? b[PANNING] : 255)) b[PANNING] = pan;
  const vol = cell.volume ?? 0;
  if (vol !== shownVolume) {
    if (vol >= 0x10 && vol <= 0x50) b[VOLUME] = vol - 0x10;
    else if (vol >= 0xc0 && vol <= 0xcf) { b[VOLUME] = 255; b[PANNING] = (vol & 15) << 3; }
    else {
      // shortcut: clearing a shown Cx clears the panning; clearing a set volume keeps the hidden panning,
      // so a reload then shows that panning as Cx. Fix when the grid gets a pan column.
      if (b[VOLUME] > 64) b[PANNING] = 255;
      b[VOLUME] = 255;
    }
  }
  const fx: Array<[number | undefined, number | undefined]> = [[cell.effTyp, cell.eff], [cell.effTyp2, cell.eff2], [cell.effTyp3, cell.eff3], [cell.effTyp4, cell.eff4]];
  fx.slice(0, Math.max(1, effectCols)).forEach(([t, v], i) => { b[FX + i * 2] = t ?? 0; b[FX + i * 2 + 1] = v ?? 0; });
  return b;
}

/** Song_Length is one byte in the file. */
const MAX_POSITIONS = 255;

/** The raw bytes of a grid cell against the song open in `m`, or null when they equal what the song holds. */
export function protrekkrCellBytes(m: ProTrekkrModule, cell: TrackerCell, pattern: number, row: number, track: number): Uint8Array | null {
  if (track >= m._ptk_tracks() || row >= m._ptk_pattern_rows(pattern)) return null;
  const at = m._ptk_cell(pattern, row, track);
  const base = m.HEAPU8.slice(at, at + CELL_BYTES);
  const bytes = encodeProTrekkrCell(cell, base, m._ptk_note_columns(track), m._ptk_effect_columns(track));
  return bytes.every((v, i) => v === base[i]) ? null : bytes;
}

/** The track on/off cells of the song's TRACK STATE table that differ from the opened file: [position, track, on]. */
export function protrekkrTrackStateEdits(m: ProTrekkrModule, table: PositionTable | undefined): Array<[number, number, boolean]> {
  const edits: Array<[number, number, boolean]> = [];
  const tracks = m._ptk_tracks();
  table?.voices.forEach((voice, t) => {
    if (t >= tracks) return;
    voice.rows.forEach((row, pos) => {
      const on = row[0] === 'On';
      if (on !== (m._ptk_active(pos, t) !== 0)) edits.push([pos, t, on]);
    });
  });
  return edits;
}

/**
 * Put the song's order into the song open in `m`. Track on/off stays with the position number, as the TRACK STATE table
 * shows it; a position past the table gets the states of the loaded position that plays the same pattern.
 * Returns why an order is refused.
 */
function writeProTrekkrOrder(m: ProTrekkrModule, order: readonly number[], buf: number): string | null {
  const loaded = Array.from({ length: m._ptk_song_length() }, (_, i) => m._ptk_sequence(i));
  if (order.length === 0 || (order.length === loaded.length && order.every((p, i) => p === loaded[i]))) return null;
  const refuse = (why: string): string => `The edited song order is not in the file, it has the loaded order: ${why}.`;
  if (order.length > MAX_POSITIONS) return refuse(`this file holds at most ${MAX_POSITIONS} positions, the order has ${order.length}`);
  const added = order.find((p) => !loaded.includes(p) && p > Math.max(...loaded));
  if (added !== undefined) return refuse(`the file has no pattern ${added}`);
  order.forEach((p, i) => {
    const from = loaded.indexOf(p);
    if (i < loaded.length || from < 0) return;
    for (let t = 0; t < m._ptk_tracks(); t++) m._ptk_set_active(i, t, m._ptk_active(from, t));
  });
  m.HEAPU8.set(order, buf);
  m._ptk_set_order(buf, order.length);
  return null;
}

/** The .ptk bytes of the song, with the grid's edits; what could not be saved goes to `warnings`. */
export async function buildProTrekkrFile(song: TrackerSong, warnings: string[] = []): Promise<Uint8Array> {
  if (!song.protrekkrFileData) throw new Error('ProTrekkr export needs the song file it was loaded from');
  const m = await openProTrekkrSong(new Uint8Array(song.protrekkrFileData));
  const buf = m._malloc(Math.max(CELL_BYTES, MAX_POSITIONS));
  try {
    song.patterns.forEach((pattern, p) => {
      pattern.channels.forEach((channel, t) => {
        channel.rows.forEach((cell, r) => {
          const bytes = protrekkrCellBytes(m, cell, p, r, t);
          if (!bytes) return;
          m.HEAPU8.set(bytes, buf);
          m._ptk_set_cell(p, r, t, buf);
        });
      });
    });
    const refused = writeProTrekkrOrder(m, song.songPositions, buf);
    if (refused) warnings.push(refused);
    for (const [pos, t, on] of protrekkrTrackStateEdits(m, song.positionTable)) m._ptk_set_active(pos, t, on ? 1 : 0);
    // Instrument id N is slot N-1; Save_Ptk writes the synth parameters from these slots.
    for (const inst of song.instruments) {
      if (inst.synthType !== 'ProTrekkrSynth' || inst.id < 1 || inst.id > 128) continue;
      if (inst.parameters) writeProTrekkrParams(m, inst.id - 1, inst.parameters);
      // Renamed slot: the name as 20 bytes. The importer trims and shows an empty name as `Instrument N`,
      // so an unedited name stays as the file holds it.
      const held = m.UTF8ToString(m._ptk_instrument_name(inst.id - 1)).trim();
      if (held ? inst.name !== held : inst.name !== `Instrument ${inst.id}`) {
        const name = new TextEncoder().encode(inst.name).slice(0, 20);
        m.HEAPU8.fill(0, buf, buf + CELL_BYTES);
        m.HEAPU8.set(name, buf);
        m._ptk_set_instrument_name(inst.id - 1, buf);
      }
    }
    // Song-field edits (MIDI map, ...) are held in the format store over the loaded file.
    applyProTrekkrFieldEdits(m, useFormatStore.getState().protrekkrFieldEdits);
    const size = m._ptk_save();
    const out = m._ptk_saved();
    return m.HEAPU8.slice(out, out + size);
  } finally {
    m._free(buf);
  }
}

export async function exportProTrekkr(song: TrackerSong, baseName: string): Promise<{ data: Uint8Array; filename: string; warnings: string[] }> {
  const warnings: string[] = [];
  return { data: await buildProTrekkrFile(song, warnings), filename: `${baseName}.ptk`, warnings };
}

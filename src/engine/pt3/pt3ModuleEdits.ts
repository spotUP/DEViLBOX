/**
 * Grid edits for a PT3 song playing on the aylet engine (the real Z80 player reads the module in Z80 memory).
 *
 * Every edit goes through the C++ encoder (pt3Apply -> pt3_apply): the channel streams whose cells changed are
 * re-encoded with the song's own opcodes, the rest of the module keeps its bytes. Note / sample / ornament changes
 * rewrite the line's own bytes in place; volume and effect changes (also in empty cells) re-encode the line, and a
 * stream that grows moves to the end of the module with its pattern table entry repointed. The live path and the
 * .pt3 export (Pt3Exporter) share this one encoder.
 *
 * Two layouts:
 * - .pt3 song: zxtuneFileData is the module; ayFileData is the S.V. Bulba wrapper ending with the module, loaded at
 *   the address the C++ wrapper build reports.
 * - .ay EMUL song with the module in a memory block (pt3ModuleAt): the module is a view into ayFileData and the
 *   tune's own player reads it at pt3ModuleAt.z80Addr.
 */
import type { TrackerCell } from '@/types';
import type { TrackerSong } from '../TrackerReplayer';
import type { LiveCellEdit } from '../replayer/liveCellEdits';
import { notify } from '@/stores/useNotificationStore';

/**
 * The module `file` with the song's grid plus `edits` encoded into it. Only the patterns the edits touch are sent,
 * so an unedited song (or edits that repeat what the module plays) returns `file` byte for byte. `lossy` counts
 * cells PT3 has no form for (unknown effect, note outside the note table, ...).
 */
export async function writePt3Edits(song: TrackerSong, file: Uint8Array, edits: readonly LiveCellEdit[]): Promise<{ bytes: Uint8Array; lossy: number; moduleAddr: number }> {
  const grid = new Map<number, TrackerCell[][]>();
  for (const { pattern, row, channel, cell } of edits) {
    const pat = song.patterns[pattern];
    if (!pat) continue;
    let rows = grid.get(pattern);
    if (!rows) {
      rows = Array.from({ length: pat.length }, (_, r) => pat.channels.slice(0, 3).map((c) => c.rows[r]));
      grid.set(pattern, rows);
    }
    if (rows[row] && channel < 3) rows[row][channel] = cell;
  }
  const { pt3Apply } = await import('./pt3EditWasm');
  return pt3Apply(file, grid);
}

const EFFECT_PAIRS = [['effTyp', 'eff'], ['effTyp2', 'eff2']] as const;

/**
 * What the edited cells hold that the written module does not play back, by name; null when all of it was written.
 * `lossy` counts every cell of the patterns, also ones lost earlier, so the edited cells are read back here. An effect
 * without a value is still being typed, and a volume goes to the nearest of the 16 PT3 levels: neither is a loss.
 */
async function unwrittenPart(bytes: Uint8Array, edits: readonly LiveCellEdit[]): Promise<string | null> {
  const { pt3Grid } = await import('./pt3EditWasm');
  const written = [...(await pt3Grid(bytes)).patterns.values()];
  for (const { pattern, row, channel, cell } of edits) {
    const now = written[pattern]?.[row]?.[channel];
    if (!now) continue;
    if ((cell.note ?? 0) !== now.note) return 'note';
    if (cell.instrument && cell.instrument !== now.instrument) return 'instrument';
    if (cell.ornament && cell.ornament !== now.ornament) return 'ornament';
    for (const [typ, par] of EFFECT_PAIRS) {
      if (cell[typ] && cell[par] && !EFFECT_PAIRS.some(([t, p]) => now[t] === cell[typ] && now[p] === cell[par])) return 'effect';
    }
  }
  return null;
}

export async function applyPt3ModuleEdits(song: TrackerSong, edits: readonly LiveCellEdit[]): Promise<void> {
  if (!song.ayFileData) return;
  const embedded = song.pt3ModuleAt;
  if (!embedded && !song.zxtuneFileData) return;
  const ay = new Uint8Array(song.ayFileData);
  const file = embedded
    ? ay.subarray(embedded.offset, embedded.offset + embedded.length)
    : new Uint8Array(song.zxtuneFileData!);
  const { bytes, lossy, moduleAddr } = await writePt3Edits(song, file, edits);
  const lost = lossy > 0 ? await unwrittenPart(bytes, edits) : null;
  if (lost) notify.warning(`ProTracker 3 cannot store this ${lost}: the edit was not written.`);
  const pokes: Array<[number, number]> = [];
  for (let off = 0; off < bytes.length; off++) if (off >= file.length || bytes[off] !== file[off]) pokes.push([off, bytes[off]]);
  if (pokes.length === 0) return;
  if (bytes.length === file.length) {
    file.set(bytes);  // embedded: `file` is the module inside the .ay file
    if (!embedded) ay.set(bytes, ay.length - file.length);
  } else if (embedded) {
    // shortcut: an .ay memory block cannot grow in place (the tune's own player and data sit around it); an edit that
    // moves a stream is not written. Upgrade by rebuilding the EMUL block list when such edits are needed.
    notify.warning('The tune inside this .ay file cannot grow: the edit was not written.');
    return;
  } else {
    const { pt3AyBuild } = await import('./pt3EditWasm');
    song.zxtuneFileData = bytes.slice().buffer;
    song.ayFileData = await pt3AyBuild(bytes);
  }
  const z80At = embedded ? embedded.z80Addr : moduleAddr;
  const { AyletEngine } = await import('../aylet/AyletEngine');
  if (AyletEngine.hasInstance()) AyletEngine.getInstance().poke(pokes.map(([off, b]) => [z80At + off, b]));
}

/** What a note edit does to the other bytes of each cell of a loaded song: used by noteEditKeepsTheCell.test.ts. */
import type { TrackerCell } from '@/types';
import type { TrackerSong } from '@/engine/TrackerReplayer';
import { encodeStoredCell, getCellFileOffset } from '../UADEPatternEncoder';

const hex = (b: Uint8Array): string => [...b].map((x) => x.toString(16).padStart(2, '0')).join(' ');
const isNote = (n: number): boolean => n >= 1 && n <= 96;

/**
 * `changed`: cells where a note edit changes bits that do not vary with the note. `stuck`: cells whose shown effect is still in the
 * bytes after it is deleted, where the format's encoder alone would have removed it.
 */
export function noteEditFaults(song: TrackerSong, raw: Uint8Array, maxCells = 6000): { cells: number; changed: string[]; stuck: string[] } {
  const l = song.uadePatternLayout!;
  const changed: string[] = [], stuck: string[] = [];
  let cells = 0;
  song.patterns.forEach((pat, p) => pat.channels.forEach((ch, c) => ch.rows.forEach((g, r) => {
    const off = getCellFileOffset(l, p, r, c);
    if (off <= 0 || off + l.bytesPerCell > raw.length || !isNote(g.note) || cells >= maxCells) return;
    if (l.effectPatches?.(p, r, c, { ...g, note: g.note + 1 })?.noteUnchanged) return; // the format patches single bytes itself
    const orig = raw.slice(off, off + l.bytesPerCell);
    const encode = (cell: TrackerCell): Uint8Array | null => encodeStoredCell(l, p, r, c, cell, orig.slice());
    const got = [1, -1, 2, -2, 12, -12].map((d) => g.note + d).filter(isNote).map((note) => encode({ ...g, note })).filter((b): b is Uint8Array => !!b);
    if (got.length === 0) return;
    cells++;
    const varies = orig.map((_, i) => got.reduce((m, a) => m | (a[i] ^ got[0][i]), (encode(g)?.[i] ?? got[0][i]) ^ got[0][i]));
    const at = `p${p} r${r} c${c} note ${g.note} effect ${g.effTyp.toString(16)}/${g.eff.toString(16)}: ${hex(orig)}`;
    const differs = (): boolean => orig.some((v, i) => ((v ^ got[0][i]) & ~varies[i]) !== 0);
    // Several note bytes can share a name (a table, a clamp): take the bits every note uses before a cell counts.
    if (differs()) for (let note = 1; note <= 96; note++) encode({ ...g, note })?.forEach((v, i) => { varies[i] |= v ^ got[0][i]; });
    if (differs()) changed.push(`${at} -> ${hex(got[0])}`);
    if (g.effTyp || g.eff) {
      const cleared = { ...g, effTyp: 0, eff: 0 };
      const now = encode(cleared), alone = encodeStoredCell(l, p, r, c, cleared);
      if (now && alone && !l.encodeOverStored && hex(now) === hex(orig) && hex(alone) !== hex(encodeStoredCell(l, p, r, c, g) ?? alone)) stuck.push(at);
    }
  })));
  return { cells, changed, stuck };
}

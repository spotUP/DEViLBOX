/**
 * Oktalyzer grids saved before 2026-12-23 show the file's sample number (from 0) as the instrument, so every note named
 * the sample before its own, and read the commands with a table that was not Oktalyzer's. Samples after an empty one had
 * the audio of a later one. A saved song keeps its module bytes, so the old cells are told from new ones by decoding
 * those bytes both ways: that makes the step idempotent.
 */
import { parseOktalyzerFile } from '@/lib/import/formats/OktalyzerParser';
import { hashCell } from '@/lib/song/gridBaseline';
import type { TrackerSong } from '@/engine/TrackerReplayer';
import type { InstrumentConfig } from '@/types/instrument';
import type { Pattern, TrackerCell } from '@/types/tracker';

const OLD_EFFECTS: Readonly<Record<number, number>> = { 1: 0x0F, 2: 0x0B, 10: 0x0C, 11: 0x01, 12: 0x02, 13: 0x03, 17: 0x0A };

/** What the old code showed for the stored cell. */
function oldCell(b: Uint8Array): Pick<TrackerCell, 'instrument' | 'effTyp' | 'eff'> {
  const [, instrument, cmd, data] = b;
  if (cmd === 30) return { instrument, effTyp: 0x0E, eff: 0xC0 | (data & 0x0F) };
  const effTyp = OLD_EFFECTS[cmd];
  return effTyp === undefined ? { instrument, effTyp: 0, eff: 0 } : { instrument, effTyp, eff: data };
}

/** Mutates its arguments. `baseline` (hashes of the unedited cells) moves along, or every cell would count as an edit. */
export function migrateOktalyzerCells(
  patterns: Pattern[], instruments: InstrumentConfig[], file: ArrayBuffer | Uint8Array | null | undefined, baseline?: number[][] | null,
): void {
  if (!file) return;
  const bytes = new Uint8Array(file).slice();
  let song: TrackerSong;
  try {
    song = parseOktalyzerFile(bytes.buffer, 'saved.okt');
  } catch (e) {
    console.warn('[migration] saved Oktalyzer module not readable, cells kept as saved', e);
    return;
  }
  const layout = song.uadePatternLayout!;
  const cells: Array<{ cell: TrackerCell; was: ReturnType<typeof oldCell>; fresh: TrackerCell; p: number; i: number }> = [];
  patterns.forEach((pat, p) => {
    let i = 0;
    pat.channels.forEach((ch, c) => ch.rows.forEach((cell, r) => {
      const fresh = song.patterns[p]?.channels[c]?.rows[r];
      if (fresh) {
        const at = layout.getCellFileOffset!(p, r, c);
        cells.push({ cell, was: oldCell(bytes.subarray(at, at + 4)), fresh, p, i });
      }
      i++;
    }));
  });

  let old = 0, now = 0;
  for (const { cell, was, fresh } of cells) {
    if (was.instrument === fresh.instrument) continue;
    if (cell.instrument === was.instrument) old++;
    else if (cell.instrument === fresh.instrument) now++;
  }
  if (old <= now) return;

  for (const { cell, was, fresh, p, i } of cells) {
    const unedited = baseline?.[p]?.[i] === hashCell(cell);
    // A number the user typed played the sample one higher; a note typed without one played the first sample.
    if (cell.instrument === was.instrument && cell.note === fresh.note) cell.instrument = fresh.instrument;
    else if (cell.instrument > 0 || cell.note > 0) cell.instrument += 1;
    if (cell.effTyp === was.effTyp && cell.eff === was.eff) { cell.effTyp = fresh.effTyp; cell.eff = fresh.eff; }
    if (unedited) baseline![p][i] = hashCell(cell);
  }

  // The old code gave sample n the n-th sample body; bodies exist only for samples with a length.
  const bodies = song.instruments.filter((inst) => (inst.sample?.loopEnd ?? 0) > 0);
  song.instruments.forEach((fresh, n) => {
    const saved = instruments.find((inst) => inst.id === fresh.id);
    if (!saved?.sample || !fresh.sample || bodies[n] === fresh) return;
    const given = (bodies[n] ?? fresh).sample;
    if (saved.synthType === 'Sampler' && saved.sample.url?.length === given?.url?.length) saved.sample = fresh.sample;
  });
}

/**
 * The song order was saved with the pattern count (SLEN) as its length, so most songs ended early. An order that is
 * exactly that cut becomes the module's own; any other order is the user's.
 */
export function migrateOktalyzerOrder(order: number[], file: ArrayBuffer | Uint8Array | null | undefined): number[] {
  if (!file) return order;
  try {
    const bytes = new Uint8Array(file).slice();
    const song = parseOktalyzerFile(bytes.buffer, 'saved.okt');
    const at = String.fromCharCode(...bytes.subarray(0, 4096)).indexOf('PATT');
    if (at < 0) return order;
    const cut = [...bytes.subarray(at + 8, at + 8 + Math.min(128, song.patterns.length))];
    return order.length === cut.length && order.every((v, i) => v === cut[i]) ? song.songPositions : order;
  } catch (e) {
    console.warn('[migration] saved Oktalyzer module not readable, song order kept as saved', e);
    return order;
  }
}

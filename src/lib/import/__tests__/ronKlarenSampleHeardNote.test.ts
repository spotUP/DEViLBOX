/**
 * Ron Klaren: a recorded sample's cell shows the note heard (stored period index + the position-list entry's transpose),
 * a looped wave keeps its typed note (docs/FORMAT_TYPED_NOTE_GRID.md). The expected names come from the file's instrument
 * type byte and the period the replayer reads, not from the parser's own shift. Also: a note the stream or the period table
 * cannot hold is refused, never stored as another note.
 */
import { describe, it, expect, vi, afterEach } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { parseRonKlarenFile } from '@/lib/import/formats/RonKlarenParser';
import { exportRonKlaren } from '@/lib/export/RonKlarenExporter';
import { getCellFileOffset } from '@/engine/uade/UADEPatternEncoder';
import { soundedGridNote } from '@/engine/uade/soundedGridNote';
import { writeCellToChipRam } from '@/engine/uade/writeCellToChipRam';
import { RonKlarenEngine } from '@/engine/ronklaren/RonKlarenEngine';
import { startWorklet, songBuffer } from '@/engine/__tests__/workletHarness';
import { baselineOf, setGridBaseline } from '@/lib/song/gridBaseline';
import { noteValueName, noteValueToPitch, pitchToNoteValue } from '@/lib/tracker/noteValue';
import { periodToPitch } from '@/lib/amiga/periodNotes';
import type { TrackerCell } from '@/types';

const PATH = 'public/data/songs/ron-klaren/rk.journey';
const raw = new Uint8Array(readFileSync(join(process.cwd(), PATH)));
const load = (bytes = raw) => parseRonKlarenFile(bytes.slice(), 'rk.journey')!;
type Song = ReturnType<typeof load>;
// The replayer's period of an index (rk_periods: 856 at 36, one semitone per index).
const pitchOfIndex = (index: number) => periodToPitch(856) + index - 36;
const isSample = (song: Song, cell: TrackerCell) => song.instruments[cell.instrument - 1]?.ronKlaren?.isSample === true;
const placed = (song: Song) => song.patterns.flatMap((p, pi) => p.channels.flatMap((c, ch) => c.rows.flatMap((cell, row) => {
  const at = getCellFileOffset(song.uadePatternLayout!, pi, row, ch);
  return cell.note !== 0 && at >= 0 ? [{ pi, ch, row, cell, at, transpose: song.uadePatternLayout!.entryTranspose!(pi, row, ch) }] : [];
})));
const drum = (song: Song) => placed(song).find((c) => c.ch === 3 && isSample(song, c.cell) && raw[c.at] === 24 && c.transpose === 24)!;
const diffAt = (a: Uint8Array, b: Uint8Array) => Array.from(a).flatMap((v, k) => (v !== b[k] ? [k] : []));
async function saveEdit(song: Song, c: { pi: number; ch: number; row: number }, edit: Partial<TrackerCell>) {
  setGridBaseline(baselineOf(song.patterns));
  const rows = song.patterns[c.pi].channels[c.ch].rows;
  rows[c.row] = { ...rows[c.row], ...edit };
  const res = await exportRonKlaren(song);
  return { out: new Uint8Array(res.data), warnings: res.warnings };
}

afterEach(() => { setGridBaseline(null); vi.restoreAllMocks(); });

describe('Ron Klaren recorded samples show the note heard', () => {
  it('channel 4 of rk.journey: stored C-0 with transpose +24 shows C-2', () => {
    const song = load();
    const c = drum(song);
    expect(noteValueName(pitchToNoteValue(pitchOfIndex(24)))).toBe('C-0');
    expect(noteValueName(c.cell.note)).toBe('C-2');
  });

  it('every sample cell names the period it plays at; every wave cell keeps one name for one stored byte', () => {
    const song = load();
    const waves = new Map<string, number>();
    let samples = 0;
    for (const c of placed(song)) {
      expect(raw[c.at] + c.transpose, 'inside the period table').toBeLessThan(70);
      if (isSample(song, c.cell)) {
        samples++;
        expect(noteValueToPitch(c.cell.note)).toBe(pitchOfIndex(raw[c.at] + c.transpose));
        expect(soundedGridNote(song.uadePatternLayout, c.cell.note, c.pi, c.row, c.ch), 'not transposed twice').toBe(c.cell.note);
      } else {
        const key = `${c.at}/${c.cell.instrument}`;
        expect(waves.get(key) ?? c.cell.note).toBe(c.cell.note);
        waves.set(key, c.cell.note);
        expect(song.uadePatternLayout!.playTranspose!(c.pi, c.row, c.ch)).toBe(c.transpose);
      }
    }
    console.log(`rk.journey: ${samples} sample notes, ${waves.size} wave note bytes; sample transposes ${[...new Set(placed(song).filter((c) => isSample(song, c.cell)).map((c) => c.transpose))]}`);
    expect(samples).toBeGreaterThan(0);
    expect(waves.size).toBeGreaterThan(0);
  });

  it('a changed position transpose moves the sample name and not the stored byte', () => {
    const song = load();
    const c = drum(song);
    const bytes = raw.slice();
    // Every position-list entry of the drum's track: u32 track address (from the hunk), u16, s16 transpose, u16, u16 repeats.
    const dv = new DataView(bytes.buffer);
    const starts = new Set<number>();
    for (let at = 32; at + 12 <= bytes.length; at += 2) {
      const track = dv.getUint32(at) + 32;
      if (track <= c.at && c.at - track < 512 && dv.getUint16(at + 4) === 0 && dv.getInt16(at + 6) === 24 && dv.getUint16(at + 8) === 0) starts.add(at);
    }
    expect(starts.size).toBeGreaterThan(0);
    for (const at of starts) dv.setInt16(at + 6, 12);
    const moved = load(bytes);
    expect(noteValueName(moved.patterns[c.pi].channels[c.ch].rows[c.row].note)).toBe('C-1');
    expect(moved.uadePatternLayout!.entryTranspose!(c.pi, c.row, c.ch)).toBe(12);
  });

  it('saves untouched byte-identical; a typed D-2 and C-2 store bytes 26 and 24 and read back', async () => {
    expect(diffAt(new Uint8Array((await exportRonKlaren(load())).data), raw)).toEqual([]);
    const song = load();
    const c = drum(song);
    const d2 = await saveEdit(song, c, { note: c.cell.note + 2 });
    expect(diffAt(d2.out, raw)).toEqual([c.at]);
    expect(d2.out[c.at]).toBe(26);
    const again = load(d2.out);
    expect(noteValueName(again.patterns[c.pi].channels[c.ch].rows[c.row].note)).toBe('D-2');
    const c2 = await saveEdit(again, c, { note: 25 });
    expect(diffAt(c2.out, raw)).toEqual([]);
    expect(noteValueName(load(c2.out).patterns[c.pi].channels[c.ch].rows[c.row].note)).toBe('C-2');
  });

  it('a C-2 typed inside a wait of channel 4 reads back C-2', async () => {
    const song = load();
    const c = placed(song).find((n) => n.ch === 3 && isSample(song, n.cell) && n.transpose === 24
      && getCellFileOffset(song.uadePatternLayout!, n.pi, n.row + 1, 3) === -1 && n.row < 60)!;
    const { out, warnings } = await saveEdit(song, { ...c, row: c.row + 1 }, { note: 25 });
    expect(warnings).toEqual([]);
    expect(load(out).patterns[c.pi].channels[3].rows[c.row + 1]).toMatchObject({ note: 25, instrument: c.cell.instrument });
  });

  it('a live edit to D-2 stores byte 26 in the replayer, the wait kept', async () => {
    const { proc, send } = await startWorklet('ronklaren', 'RonKlaren');
    await send({ type: 'loadModule', moduleData: songBuffer(PATH) });
    const engine = Object.create(RonKlarenEngine.prototype) as RonKlarenEngine;
    (engine as unknown as { workletNode: { port: { postMessage(m: unknown): void } } }).workletNode = { port: { postMessage: (m) => { void send(m); } } };
    vi.spyOn(RonKlarenEngine, 'hasInstance').mockReturnValue(true);
    vi.spyOn(RonKlarenEngine, 'getInstance').mockReturnValue(engine);
    const read = (at: number) => (proc.module as { _rk_get_cell(h: number, at: number): number })._rk_get_cell(proc.handle as number, at);
    const song = load();
    const c = drum(song);
    expect(read(c.at)).toBe((24 << 8) | raw[c.at + 1]);
    await writeCellToChipRam(song, c.pi, c.row, c.ch, { ...c.cell, note: c.cell.note + 2 });
    await new Promise((res) => setTimeout(res, 0));
    expect(read(c.at)).toBe((26 << 8) | raw[c.at + 1]);
    // A note the player cannot play is not sent.
    await writeCellToChipRam(song, c.pi, c.row, c.ch, { ...c.cell, note: 96 });
    await new Promise((res) => setTimeout(res, 0));
    expect(read(c.at)).toBe((26 << 8) | raw[c.at + 1]);
  });
});

describe('Ron Klaren refuses a note it cannot store', () => {
  it('a C-0 on a short looped wave is refused, not stored as another note', async () => {
    const song = load();
    const layout = song.uadePatternLayout!;
    const c = placed(song).find((n) => !isSample(song, n.cell))!;
    const low: TrackerCell = { ...c.cell, note: 1 };
    expect(layout.effectPatches!(c.pi, c.row, c.ch, low)).toMatchObject({ patches: [], refusal: expect.stringContaining('no such note') });
    expect(layout.effectPatches!(c.pi, c.row, c.ch, { ...c.cell, note: c.cell.note + 1 }).refusal ?? null).toBeNull();
    const { out, warnings } = await saveEdit(song, c, { note: 1 });
    expect(diffAt(out, raw)).toEqual([]);
    expect(warnings.length).toBeGreaterThan(0);
  });

  it('no unedited cell is refused', () => {
    const song = load();
    for (const c of placed(song)) expect(song.uadePatternLayout!.effectPatches!(c.pi, c.row, c.ch, { ...c.cell }).refusal ?? null).toBeNull();
  });
});

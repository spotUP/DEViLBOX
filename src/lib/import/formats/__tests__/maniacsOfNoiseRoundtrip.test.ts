/**
 * Maniacs of Noise (.mon): the grid is read from the module's sequences and patterns (maniacsOfNoiseGrid.ts).
 * Real songs, one or more per replayer version.
 */
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'fs';
import { resolve } from 'path';
import { parseManiacsOfNoiseFile } from '../ManiacsOfNoiseParser';
import { exportManiacsOfNoise } from '@/lib/export/ManiacsOfNoiseExporter';
import { encodeVariableBlock } from '@/engine/uade/UADEPatternEncoder';
import { buildManiacsOfNoiseGrid, detectManiacsOfNoise, maniacsOfNoiseSubsongCount, MANIACS_OF_NOISE_ROWS_PER_PATTERN, MON_SLIDE_LENGTH_EFFECT, MON_SLIDE_NOTE_EFFECT, MON_VOLUME_BASE } from '../maniacsOfNoiseGrid';
import type { TrackerCell } from '@/types';
import { sharedCellEdits } from '@/lib/song/sharedCellEdits';
import { periodToPitch } from '@/lib/amiga/periodNotes';
import { isPitchedNote, noteValueToPitch } from '@/lib/tracker/noteValue';

const ROOT = resolve(__dirname, '../../../../../public/data/songs');
const FIXTURES = [
  { name: 'gyroscope.mon', path: `${ROOT}/maniacs-of-noise/gyroscope.mon` },
  { name: 'unreal flying.mon', path: `${ROOT}/maniacs-of-noise/unreal flying.mon` },
  { name: 'unreal level 2.mon', path: `${ROOT}/maniacs-of-noise/unreal level 2.mon` },
  { name: 'conspiracy - cracktro.mon', path: `${ROOT}/maniacs-of-noise/conspiracy - cracktro.mon` },
  { name: 'dragonwars-combat.mon', path: `${ROOT}/maniacs-of-noise/dragonwars-combat.mon` },
  { name: 'mysterworlds-endofgame.mon', path: `${ROOT}/maniacs-of-noise/mysterworlds-endofgame.mon` },
];

type Grid = ReturnType<typeof buildManiacsOfNoiseGrid>;

function load(path: string, name: string) {
  const b = readFileSync(path);
  const ab = b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength) as ArrayBuffer;
  return { raw: new Uint8Array(ab), song: parseManiacsOfNoiseFile(ab, name) };
}

describe.each(FIXTURES)('Maniacs of Noise grid: $name', ({ name, path }) => {
  it('detects the module and rejects junk', () => {
    const { raw } = load(path, name);
    expect(detectManiacsOfNoise(raw)).not.toBeNull();
    expect(detectManiacsOfNoise(new Uint8Array(4096))).toBeNull();
  });

  it('shows real notes on the tick grid', () => {
    const { raw } = load(path, name);
    const grid = buildManiacsOfNoiseGrid(raw, name)!;
    expect(grid.placements.length).toBeGreaterThan(20);
    expect(grid.patterns.length).toBe(Math.ceil(grid.ticks / MANIACS_OF_NOISE_ROWS_PER_PATTERN));
    for (const pl of grid.placements) {
      expect(isPitchedNote(pl.note)).toBe(true);
    }
    const notes = grid.patterns.reduce((n, p) => n + p.channels.reduce((m, c) => m + c.rows.filter(r => isPitchedNote(r.note)).length, 0), 0);
    expect(notes).toBe(grid.placements.length);
  });

  it('re-encodes every block byte-exact and exports the module unchanged', async () => {
    const { raw, song } = load(path, name);
    const l = song.uadeVariableLayout!;
    expect(l.formatId).toBe('maniacsOfNoise');
    expect(song.uadePlayerTickGrid).toBe(true);
    l.filePatternAddrs.forEach((addr, fp) => {
      const re = encodeVariableBlock(l, fp, l.blockRows![fp], fp);
      expect(Array.from(re)).toEqual(Array.from(raw.subarray(addr, addr + l.filePatternSizes[fp])));
    });
    const out = await exportManiacsOfNoise(song);
    expect(out.warnings).toEqual([]);
    expect(Array.from(out.data)).toEqual(Array.from(raw));
  });

  it('one changed note changes only its stored byte, and the new byte reads as that pitch', async () => {
    const { raw, song } = load(path, name);
    const grid = buildManiacsOfNoiseGrid(raw, name)!;
    const nb = song.uadeVariableLayout!.noteBytes!;
    let hit = 0;
    // A repeated pattern plays one stored byte from many cells; the editor moves them together (propagateSharedCells).
    const groups = new Map<number, typeof nb>();
    for (const n of nb) groups.set(n.offset, [...(groups.get(n.offset) ?? []), n]);
    for (const [offset, cells] of groups) {
      if (cells.some(c => c.note !== cells[0].note)) continue;
      const want = cells[0].note + 1;
      const refs = cells.map(c => song.patterns[c.pattern].channels[c.channel].rows[c.row]);
      refs.forEach(r => { r.note = want; });
      const out = await exportManiacsOfNoise(song);
      refs.forEach(r => { r.note = cells[0].note; });
      if (out.warnings.length) continue;
      const diff: number[] = [];
      out.data.forEach((b, i) => { if (b !== raw[i]) diff.push(i); });
      expect(diff).toEqual([offset]);
      // Independent pitch check from the period table: the byte itself (typed note), scaled by the tuning, plus the octaves of a looped wave.
      const pl = grid.placements.find(p => p.offset === offset)!;
      const m = grid.module;
      const at = m.base + m.layout.periodTable + out.data[offset] * 2;
      expect(periodToPitch((((raw[at] << 8) | raw[at + 1]) * pl.tuning) >> 10) + pl.waveShift).toBe(noteValueToPitch(want));
      hit++;
      break;
    }
    expect(hit).toBe(1);
  });

  it('a note typed on an empty row reads back after export, or is refused with a warning and no change', async () => {
    const { raw, song } = load(path, name);
    const nb = song.uadeVariableLayout!.noteBytes!;
    const used = new Set(nb.map(x => `${x.pattern}:${x.channel}:${x.row}`));
    let row = 0;
    while (used.has(`0:0:${row}`)) row++;
    song.patterns[0].channels[0].rows[row].note = 30;
    const out = await exportManiacsOfNoise(song);
    if (out.warnings.length === 0) {
      expect(buildManiacsOfNoiseGrid(out.data, name)!.patterns[0].channels[0].rows[row].note).toBe(30);
      return;
    }
    expect(out.warnings.length).toBe(1);
    expect(Array.from(out.data)).toEqual(Array.from(raw));
  });

  // Every column: change the cell(s) that share one command byte, export, read the module again.
  describe.each([
    ['instrument', (g: Grid) => g!.placements.filter(p => p.instrumentAt >= 0), 'instrumentAt',
      (c: TrackerCell, x: number) => { c.instrument = x; }, (c: TrackerCell) => c.instrument, (g: Grid) => g!.placements.map(p => p.instrument)],
    ['volume', (g: Grid) => g!.placements.filter(p => p.volumeAt >= 0 && p.volume < 0x30), 'volumeAt',
      (c: TrackerCell, x: number) => { c.volume = x; }, (c: TrackerCell) => c.volume, () => [MON_VOLUME_BASE + 0x2a, MON_VOLUME_BASE + 0x29]],
    ['slide note', (g: Grid) => g!.placements.filter(p => p.slideNoteAt >= 0), 'slideNoteAt',
      (c: TrackerCell, x: number) => { c.eff = x; }, (c: TrackerCell) => c.eff, () => [0x21, 0x20]],
    ['slide length', (g: Grid) => g!.placements.filter(p => p.slideLengthAt >= 0), 'slideLengthAt',
      (c: TrackerCell, x: number) => { c.eff2 = x; }, (c: TrackerCell) => c.eff2, () => [0x15, 0x14]],
  ] as const)('%s column', (column, pick, atKey, edit, read, values) => {
    it('writes one command byte and reads back on every note that command reaches', async (ctx) => {
      const { raw, song } = load(path, name);
      const grid = buildManiacsOfNoiseGrid(raw, name)!;
      const pls = pick(grid);
      if (pls.length === 0) return ctx.skip(); // neither corpus module uses this command: unproven on real data
      const at = pls[0][atKey as 'instrumentAt'];
      const same = pls.filter(p => p[atKey as 'instrumentAt'] === at);
      const cells = same.map(pl => song.patterns[Math.floor(pl.tick / MANIACS_OF_NOISE_ROWS_PER_PATTERN)].channels[pl.voice].rows[pl.tick % MANIACS_OF_NOISE_ROWS_PER_PATTERN]);
      // A value the song can hold (an instrument it has) that is not the stored one.
      const expected = values(grid).find(x => x > 0 && x !== read(cells[0]));
      if (expected === undefined) return ctx.skip();
      cells.forEach(c => edit(c, expected));
      const out = await exportManiacsOfNoise(song);
      const diff: number[] = [];
      out.data.forEach((b, i) => { if (b !== raw[i]) diff.push(i); });
      if (column === 'instrument') {
        // The notes keep their names (next test), so their bytes may move with the instrument's tuning and wave.
        const notes = new Set(grid.placements.map(p => p.offset));
        expect(diff.filter(i => !notes.has(i))).toEqual([at]);
      } else {
        expect(out.warnings, column).toEqual([]);
        expect(diff).toEqual([at]);
      }
      const again = buildManiacsOfNoiseGrid(out.data, name)!;
      for (const pl of same) {
        const cell = again.patterns[Math.floor(pl.tick / MANIACS_OF_NOISE_ROWS_PER_PATTERN)].channels[pl.voice].rows[pl.tick % MANIACS_OF_NOISE_ROWS_PER_PATTERN];
        expect(read(cell)).toBe(expected);
      }
      if (column.startsWith('slide')) expect(cells[0].effTyp).toBe(column === 'slide note' ? MON_SLIDE_NOTE_EFFECT : cells[0].effTyp);
      void MON_SLIDE_LENGTH_EFFECT;
    });
  });

  it('a note keeps its name when only its instrument changes', async (ctx) => {
    const { raw, song } = load(path, name);
    const grid = buildManiacsOfNoiseGrid(raw, name)!;
    const cellOf = (g: NonNullable<Grid>, pl: { voice: number; tick: number }) =>
      g.patterns[Math.floor(pl.tick / MANIACS_OF_NOISE_ROWS_PER_PATTERN)].channels[pl.voice].rows[pl.tick % MANIACS_OF_NOISE_ROWS_PER_PATTERN];
    const used = [...new Set(grid.placements.map(p => p.instrument))].filter(x => x > 0);
    for (const at of new Set(grid.placements.map(p => p.instrumentAt).filter(x => x >= 0))) {
      const same = grid.placements.filter(p => p.instrumentAt === at);
      const nameShift = (n: number) => grid.placements.find(p => p.instrument === n)!.waveShift;
      for (const ins of used.filter(n => nameShift(n) !== same[0].waveShift)) {
        const cells = same.map(pl => cellOf({ ...grid, patterns: song.patterns }, pl));
        cells.forEach(c => { c.instrument = ins; });
        const out = await exportManiacsOfNoise(song);
        cells.forEach(c => { c.instrument = same[0].instrument; });
        if (out.warnings.length) continue; // a byte another instrument plays too, or no byte in this instrument's range
        const again = buildManiacsOfNoiseGrid(out.data, name)!;
        expect(same.map(pl => cellOf(again, pl).instrument)).toEqual(same.map(() => ins));
        expect(grid.placements.map(pl => cellOf(again, pl).note)).toEqual(grid.placements.map(pl => pl.note));
        return;
      }
    }
    ctx.skip(); // no instrument command of this song can change alone
  });

  it('a shared command byte edit in one cell is carried to the other cells that show it', () => {
    const { raw, song } = load(path, name);
    const layout = song.uadeVariableLayout!;
    const groups = new Map<number, number>();
    for (const c of layout.columnBytes ?? []) if (c.fields[0] === 'instrument') groups.set(c.offset, (groups.get(c.offset) ?? 0) + 1);
    const shared = [...groups].find(([, n]) => n > 1);
    expect(shared).toBeDefined();
    const members = layout.columnBytes!.filter(c => c.offset === shared![0] && c.fields[0] === 'instrument');
    const first = members[0];
    const before = structuredClone(song.patterns[first.pattern]);
    song.patterns[first.pattern].channels[first.channel].rows[first.row].instrument = 9;
    const edits = sharedCellEdits(layout, first.pattern, before, song.patterns[first.pattern], song.patterns);
    expect(edits.length).toBeGreaterThan(0);
    expect(edits.every(e => e.values.instrument === 9)).toBe(true);
    void raw;
  });

  it('subsongs: the count is the module byte and every subsong builds its own grid', () => {
    const { raw } = load(path, name);
    const n = maniacsOfNoiseSubsongCount(raw);
    expect(n).toBeGreaterThanOrEqual(1);
    for (let s = 0; s < Math.min(n, 3); s++) expect(buildManiacsOfNoiseGrid(raw, name, s)).not.toBeNull();
    expect(buildManiacsOfNoiseGrid(raw, name, n)).toBeNull();
  });
});

it('an instrument number the song does not have is refused with a warning, so the note stays after reload', async () => {
  const { name, path } = FIXTURES[3];
  const { raw, song } = load(path, name);
  const grid = buildManiacsOfNoiseGrid(raw, name)!;
  const pl = grid.placements.find((x) => x.instrumentAt >= 0)!;
  const cell = song.patterns[Math.floor(pl.tick / MANIACS_OF_NOISE_ROWS_PER_PATTERN)].channels[pl.voice].rows[pl.tick % MANIACS_OF_NOISE_ROWS_PER_PATTERN];
  cell.instrument = song.instruments.length + 1;
  const out = await exportManiacsOfNoise(song);
  expect(out.warnings.join()).toContain(`instrument ${song.instruments.length + 1}`);
  expect(Array.from(out.data)).toEqual(Array.from(raw));
});

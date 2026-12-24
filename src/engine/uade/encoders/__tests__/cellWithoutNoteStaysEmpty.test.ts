/**
 * A pattern cell without a note must not be written as a note, and a typed note must not be written as another one.
 * Every registered encoder with a fixture: the edit is refused, or the written bytes read back as the same note.
 */
import { describe, expect, it, afterAll, beforeAll } from 'vitest';
import type { Pattern, TrackerCell } from '@/types';
import { EMPTY_CELL } from '@/types/tracker';
import '@/engine/uade/encoders';
import { encodeStoredCell, getCellFileOffset, storedCellNote, getVariableEncoder, type UADEPatternLayout } from '@/engine/uade/UADEPatternEncoder';
import { encodeSoundFactoryCell } from '@/engine/uade/encoders/SoundFactoryEncoder';
import { ENCODER_FIXTURES } from '@/engine/uade/__tests__/fixtures.map';
import { parseFixture, readFixture } from '@/engine/uade/__tests__/parseFixture';
import { installWasmNodeFetches } from '@/lib/import/__tests__/helpers/dwNodeFetch';
import { cellStoreRefusal } from '@/lib/import/emptyRowRefusal';
import { daveLoweEncoderForStep } from '@/lib/import/formats/DaveLoweParser';
import { baselineOf, setGridBaseline } from '@/lib/song/gridBaseline';
import { patchModuleByVariableLayout } from '@/lib/export/layoutPatch';

let restore: () => void;
beforeAll(() => { restore = installWasmNodeFetches([['davidwhittaker', 'DavidWhittaker'], ['bd', 'Bd'], ['digmug', 'DigMugEdit'], ['quartet', 'Quartet']]); });
afterAll(() => restore());

const isNote = (n: number): boolean => n >= 1 && n <= 96;
interface Spot { p: number; c: number; r: number; cell: TrackerCell }

/**
 * Streams where the row exists only because of its note: Darius Zendeh and LME store a period-table index (0 is a note), an
 * Infogrames byte below 0x80 starts a note (their encoders' headers).
 */
const NOTE_CANNOT_BE_DELETED = new Set(['dariusZendeh', 'infogrames', 'lme']);

/** The first cells with different notes, and the first empty ones. */
function spots(patterns: Pattern[], usable: (p: number, c: number, r: number) => boolean): Spot[] {
  const notes = new Map<number, Spot>(); const empty: Spot[] = [];
  patterns.forEach((pt, p) => pt.channels.forEach((ch, c) => ch.rows.forEach((cell, r) => {
    if (!usable(p, c, r)) return;
    if (isNote(cell.note) && !notes.has(cell.note) && notes.size < 6) notes.set(cell.note, { p, c, r, cell });
    if (!cell.note && empty.length < 2) empty.push({ p, c, r, cell });
  })));
  return [...notes.values(), ...empty];
}

const noteless = (cell: TrackerCell): Array<[string, TrackerCell]> => [
  ['cleared', { ...EMPTY_CELL }],
  ['note deleted', { ...cell, note: 0 }],
  ['instrument alone', { ...EMPTY_CELL, instrument: cell.instrument || 1 }],
  ['effect alone', { ...EMPTY_CELL, effTyp: 0x0c, eff: 0x20 }],
];

describe('a cell without a note never becomes a note', () => {
  it.each(ENCODER_FIXTURES.filter((e) => e.kind === 'fixed').map((e) => [e.formatId, e] as const))('fixed cells: %s', async (_id, e) => {
    const raw = readFixture(e.fixture);
    const song = await parseFixture(e.fixture, raw, e.parser);
    const l: UADEPatternLayout | undefined = song.uadePatternLayout;
    if (!l?.decodeCell || l.writeCell || l.decodeCell.length > 1) return;
    const wrong: string[] = [];
    const inFile = (p: number, c: number, r: number): boolean => { const o = getCellFileOffset(l, p, r, c); return o > 0 && o + l.bytesPerCell <= raw.length; };
    for (const { p, c, r, cell } of spots(song.patterns, inFile)) {
      const o = getCellFileOffset(l, p, r, c); const stored = raw.slice(o, o + l.bytesPerCell);
      const read = (bytes: Uint8Array, instrument: number): number => storedCellNote(l, p, r, c, bytes, instrument || undefined);
      const tried = [...noteless(cell), ...Array.from({ length: 96 }, (_, i): [string, TrackerCell] => ['typed', { ...cell, note: i + 1, instrument: cell.instrument || 1 }])];
      for (const [what, next] of tried) {
        const f = l.effectPatches?.(p, r, c, next);
        if (f?.refusal || f?.noteUnchanged || cellStoreRefusal(l, null, p, c, r, next, cell, raw)) continue;
        const bytes = encodeStoredCell(l, p, r, c, next, stored);
        if (!bytes) continue; // placed by growing the module, or reported as unplaced
        const got = read(bytes, next.instrument);
        if (next.note ? got !== next.note && !(l.insertNote || l.growCell) : isNote(got)) wrong.push(`${p}:${c}:${r} ${what} ${next.note} reads back ${got}`);
      }
      // Deleting a note is a valid edit, except where every byte value is a note.
      const kept = isNote(cell.note) && !NOTE_CANNOT_BE_DELETED.has(e.formatId) ? cellStoreRefusal(l, null, p, c, r, { ...EMPTY_CELL }, cell, raw) : null;
      if (kept) wrong.push(`${p}:${c}:${r} deleting note ${cell.note} refused: ${kept}`);
      // The refusal must not hit a note the module itself holds.
      const again = isNote(cell.note) ? cellStoreRefusal(l, null, p, c, r, cell, { ...EMPTY_CELL }, raw) : null;
      if (again) wrong.push(`${p}:${c}:${r} loaded note ${cell.note} refused: ${again}`);
    }
    expect(wrong).toEqual([]);
  }, 60000);

  it.each(ENCODER_FIXTURES.filter((e) => e.kind === 'variable').map((e) => [e.formatId, e] as const))('packed blocks: %s', async (_id, e) => {
    const raw = readFixture(e.fixture);
    const song = await parseFixture(e.fixture, raw, e.parser);
    const v = song.uadeVariableLayout;
    if (!v) return;
    const wrong: string[] = [];
    const all = spots(song.patterns, (p, c) => (v.trackMap[p]?.[c] ?? -1) >= 0 || !!v.sectionTimeline);
    setGridBaseline(baselineOf(song.patterns));
    for (const { p, c, r, cell } of [...all.filter((s) => s.cell.note).slice(0, 2), ...all.filter((s) => !s.cell.note).slice(0, 1)]) {
      if (isNote(cell.note) && cellStoreRefusal(null, v, p, c, r, cell, undefined, raw)) wrong.push(`${p}:${c}:${r} loaded note ${cell.note} refused`);
      for (const [what, next] of [...noteless(cell), ['typed', { ...cell, note: 1 }], ['typed', { ...cell, note: 96 }]] as Array<[string, TrackerCell]>) {
        if (cellStoreRefusal(null, v, p, c, r, next, cell, raw)) continue;
        const edited = song.patterns.map((pt, pi) => pi !== p ? pt : { ...pt, channels: pt.channels.map((ch, ci) => ci !== c ? ch : { ...ch, rows: ch.rows.map((q, ri) => ri === r ? next : q) }) });
        const written = patchModuleByVariableLayout(raw, v, edited);
        if (written.refused.length || !written.patched) continue;
        const got = (await parseFixture(e.fixture, written.bytes, e.parser)).patterns[p]?.channels[c]?.rows[r]?.note ?? 0;
        if (isNote(got) && got !== next.note) wrong.push(`${p}:${c}:${r} ${what} ${next.note} reads back ${got}`);
      }
    }
    expect(wrong).toEqual([]);
  }, 60000);

  it('Dave Lowe takes the notes of its period table (13 to 48) only', () => {
    const at = (note: number): string | null => daveLoweEncoderForStep(1).refuseCell!({ ...EMPTY_CELL, note, instrument: 1 }, 0);
    expect([at(13), at(48), at(97), at(0)]).toEqual([null, null, null, null]);
    expect(at(12)).toBeTruthy();
    expect(at(49)).toBeTruthy();
  });

  // Ordinary notes: those the module itself plays, typed over each other.
  it.each(['dariusZendeh', 'soundMon', 'coreDesign', 'symphoniePro'])('%s stores the notes of its own song in other cells', async (id) => {
    const e = ENCODER_FIXTURES.find((f) => f.formatId === id)!;
    const raw = readFixture(e.fixture);
    const song = await parseFixture(e.fixture, raw, e.parser);
    const l = song.uadePatternLayout!;
    const held = spots(song.patterns, (p, c, r) => getCellFileOffset(l, p, r, c) > 0).filter((s) => isNote(s.cell.note));
    expect(held.length).toBeGreaterThan(1);
    for (const { p, c, r, cell } of held) for (const other of held) {
      const next = { ...cell, note: other.cell.note };
      expect(l.effectPatches?.(p, r, c, next)?.refusal ?? cellStoreRefusal(l, null, p, c, r, next, cell, raw), `${p}:${c}:${r} note ${next.note}`).toBeNull();
    }
  }, 60000);

  it('SMUS packs a row with an instrument or a note off and no note (it never ended)', () => {
    const smus = getVariableEncoder('iffSmus')!;
    expect(smus.encodePattern([{ ...EMPTY_CELL, instrument: 3 }, { ...EMPTY_CELL, note: 97 }], 0)[0]).toBe(128);
  });

  it.each(['ams', 'digiBoosterPro', 'gdm', 'it', 'ptm', 'rtm', 's3m', 'stx', 'xm'])('%s: one channel is not written over a pattern of all channels', (id) => {
    expect(getVariableEncoder(id)!.canEncode!([{ ...EMPTY_CELL, note: 49, instrument: 1 }])).toBe(false);
  });

  const instrumentAlone: TrackerCell = { ...EMPTY_CELL, instrument: 3 };
  const refusal = (formatId: string, cell: Partial<TrackerCell>, channel = 0): string | null | undefined =>
    getVariableEncoder(formatId)!.refuseCell?.({ ...EMPTY_CELL, ...cell }, channel);

  it('PSM16 writes no note for an instrument without one, and the edit is refused', () => {
    expect([...getVariableEncoder('psm')!.encodePattern([instrumentAlone], 0)]).toEqual([0]);
    expect(refusal('psm', instrumentAlone)).toBeTruthy();
    expect(refusal('psm', { note: 23, instrument: 3 })).toBeTruthy();
    expect(refusal('psm', { note: 24, instrument: 3 })).toBeNull();
  });

  it('CoSo does not pack a display grid, where an empty row has no byte', () => {
    expect(getVariableEncoder('hippelCoSo')!.canEncode!([{ ...EMPTY_CELL }])).toBe(false);
  });

  it('Sound Factory has no bytes for a note its instrument cannot play', () => {
    expect(encodeSoundFactoryCell({ ...EMPTY_CELL, note: 90 }, () => -1)).toHaveLength(0);
    expect(encodeSoundFactoryCell({ ...EMPTY_CELL, note: 40 }, () => 12)[0]).toBe(12);
  });

  it.each([['karlMorton', 37, 72], ['digitalSymphony', 13, 75], ['imf', 13, 96], ['amosMusicBank', 13, 48], ['speedySystem', 2, 49], ['c67', 25, 96], ['faceTheMusic', 13, 46]])('%s takes the notes %i to %i only', (id, first, last) => {
    expect(refusal(id, { note: first, instrument: 1 })).toBeNull();
    expect(refusal(id, { note: last, instrument: 1 })).toBeNull();
    expect(refusal(id, { note: first - 1, instrument: 1 })).toBeTruthy();
    if (last < 96) expect(refusal(id, { note: last + 1, instrument: 1 })).toBeTruthy();
  });
});

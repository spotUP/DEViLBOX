// MDX export (owner 2026-12-15, nativeExportRouter 'mdx'): unedited = the source file; a note edit rewrites the note byte in place.
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { parseModuleToSong } from '@/lib/import/parseModuleToSong';
import { exportNativeSong } from '@/lib/export/nativeExportRouter';
import { songCapabilities } from '@/lib/formats/songCapabilities';
import { FORMAT_LIMITS } from '@lib/formatCompatibility';
import { getBehaviorForScheme } from '@/engine/keyboard/EditorBehavior';
import { baselineOf, extraBaselineOf, setGridBaseline } from '@/lib/song/gridBaseline';

const FILE = path.resolve(__dirname, '../../../../public/data/songs/mdx/1943kaia.mdx');

async function load(bytes: Uint8Array, name = '1943kaia.mdx') {
  const song = await parseModuleToSong(new File([bytes.slice()], name));
  setGridBaseline(baselineOf(song.patterns), extraBaselineOf(song.patterns));
  return song;
}

describe('MDX 1943kaia.mdx', () => {
  const orig = new Uint8Array(readFileSync(FILE));

  it('unedited export is the source file', async () => {
    const r = await exportNativeSong(await load(orig));
    expect(r?.filename.endsWith('.mdx')).toBe(true);
    expect([...r!.data]).toEqual([...orig]);
  }, 60_000);

  it('a note edit round-trips and changes only its note byte', async () => {
    const song = await load(orig);
    // First note cell on channel 1 the layout has a byte for.
    let at: { p: number; row: number } | null = null;
    for (let p = 0; p < song.patterns.length && !at; p++) {
      const rows = song.patterns[p].channels[0].rows;
      for (let row = 0; row < rows.length; row++) {
        const n = rows[row].note;
        if (n > 36 && n < 96 && song.uadePatternLayout!.getCellFileOffset!(p, row, 0) >= 0) { at = { p, row }; break; }
      }
    }
    expect(at).not.toBeNull();
    const cell = song.patterns[at!.p].channels[0].rows[at!.row];
    const edited = cell.note + 1;
    const offset = song.uadePatternLayout!.getCellFileOffset!(at!.p, at!.row, 0);
    cell.note = edited;
    const r = await exportNativeSong(song);
    expect(r?.warnings).toEqual([]);
    const diff = [...r!.data].flatMap((b, i) => (b !== orig[i] ? [i] : []));
    expect(r!.data.length).toBe(orig.length);
    expect(diff).toEqual([offset]);
    const back = await load(new Uint8Array(r!.data));
    expect(back.patterns[at!.p].channels[0].rows[at!.row].note).toBe(edited);
  }, 60_000);

  // Parser fixes checked against MDXmini mdxfile.c / mdxmml_ym2151.c (vendored, wasm/chip-players/mdxmini-wasm/src).
  it('reads the big-endian header: track A first note is the 0xB4 at 0x68 (o3 g+, grid G#-3)', async () => {
    // 0x4C: voice offset 0x0BC8, track A offset 0x0014 -> 0x60: FF EF FB 80 FD 00 FD 01 B4 46. The old little-endian
    // read landed in the offset table and placed "notes" on non-note bytes.
    const song = await load(orig);
    const rows = song.patterns[0].channels[0].rows;
    const row = rows.findIndex((r) => r.note > 0 && r.note < 97);
    expect(song.uadePatternLayout!.getCellFileOffset!(0, row, 0)).toBe(0x68);
    expect(rows[row].note).toBe(0xB4 - 0x80 + 4);
    expect(song.numChannels).toBe(9);
  }, 60_000);

  it('every placed cell address is a note command byte (0x80-0xDF)', async () => {
    const song = await load(orig);
    const L = song.uadePatternLayout!;
    let placed = 0;
    song.patterns.forEach((p, pi) => p.channels.forEach((c, ci) => c.rows.forEach((_, ri) => {
      const o = L.getCellFileOffset!(pi, ri, ci);
      if (o < 0) return;
      placed++;
      expect(orig[o]).toBeGreaterThanOrEqual(0x80);
      expect(orig[o]).toBeLessThanOrEqual(0xDF);
    })));
    expect(placed).toBeGreaterThan(400);
  }, 60_000);

  it('0x80 is the note o0 d+ (not a rest) and the top grid note encodes to 0xDC (no clamp)', async () => {
    const L = (await load(orig)).uadePatternLayout!;
    expect(L.decodeCell!(new Uint8Array([0x80])).note).toBe(4); // D#-0
    expect(L.encodeCell!({ ...L.decodeCell!(new Uint8Array([0x80])), note: 4 }, new Uint8Array([0xB4]))[0]).toBe(0x80);
    expect(L.encodeCell!({ ...L.decodeCell!(new Uint8Array([0x80])), note: 96 }, new Uint8Array([0xB4]))[0]).toBe(0xDC);
    expect(L.decodeCell!(new Uint8Array([0xDC])).note).toBe(96);
  }, 60_000);

  // Stage 2: structural edits re-emit the edited track (rebuildMDXChannels); re-import must read back the edited grid.
  const grid = (song: Awaited<ReturnType<typeof load>>): number[][] =>
    Array.from({ length: song.numChannels }, (_, ch) => song.patterns.flatMap((p) => p.channels[ch].rows.map((r) => r.note)));
  const cellAt = (song: Awaited<ReturnType<typeof load>>, ch: number, row: number) => song.patterns[Math.floor(row / 64)].channels[ch].rows[row % 64];
  async function roundTrip(song: Awaited<ReturnType<typeof load>>) {
    const want = grid(song);
    const r = await exportNativeSong(song);
    expect(r?.warnings).toEqual([]);
    const back = await load(new Uint8Array(r!.data));
    expect(grid(back)).toEqual(want);
    expect(back.restartPosition).toBe(song.restartPosition);
    return r!.data;
  }
  // Rows of channel 1 with a note whose next non-empty row is a note at least `gap` rows on.
  function notesWithGap(song: Awaited<ReturnType<typeof load>>, gap: number): number[] {
    const g = grid(song)[0];
    const out: number[] = [];
    g.forEach((n, r) => {
      if (n < 1 || n > 96) return;
      const next = g.findIndex((m, k) => k > r && m !== 0);
      if (next > r + gap && g[next] <= 96) out.push(r);
    });
    return out;
  }

  it('a new note on an empty row saves and reads back', async () => {
    const song = await load(orig);
    const r = notesWithGap(song, 2)[0];
    cellAt(song, 0, r + 1).note = cellAt(song, 0, r).note + 2;
    const data = await roundTrip(song);
    expect(data.length).toBeGreaterThan(orig.length);
  }, 60_000);

  it('a deleted note saves and reads back (the note before sustains through it)', async () => {
    const song = await load(orig);
    const g = grid(song)[0];
    // A note directly preceded by a note (no note-off between), so the earlier note sustains over the deleted one.
    const r = g.findIndex((n, k) => k > 8 && n > 0 && n <= 96 && g.slice(0, k).reverse().find((m) => m !== 0)! <= 96);
    cellAt(song, 0, r).note = 0;
    await roundTrip(song);
  }, 60_000);

  it('a note-off added after a note shortens it, saves and reads back', async () => {
    const song = await load(orig);
    const r = notesWithGap(song, 2)[1];
    cellAt(song, 0, r + 1).note = 97;
    const data = await roundTrip(song);
    expect(data.length).toBeGreaterThan(orig.length); // the freed time is a rest byte
  }, 60_000);

  // Row 2854 follow-ups. Synthetic 9-track MDX (built as mdxVoices.test.ts does): track A is the one under test.
  function mdx(trackA: number[]): Uint8Array {
    const tracks = [trackA, ...Array.from({ length: 8 }, () => [0xF1, 0, 0])];
    const voice = [1, 0x3A, 0x0F, ...Array.from({ length: 24 }, (_, i) => (i >= 4 && i < 8 ? 0x10 : 0x1F))];
    const head = [0x54, 0x0D, 0x0A, 0x1A, 0x00];
    const table: number[] = [];
    const body: number[] = [];
    let at = 20; // table is 2 + 9*2 bytes, offsets relative to the table start
    for (const t of tracks) { table.push(at >> 8, at & 0xFF); body.push(...t); at += t.length; }
    return new Uint8Array([...head, at >> 8, at & 0xFF, ...table, ...body, ...voice]);
  }
  // Track A runs from the body start (table base 5 + 20) to track B's offset (table entry 1, bytes 9-10).
  const trackA = (bytes: Uint8Array): number[] => [...bytes.subarray(25, 5 + bytes[9] * 256 + bytes[10])];
  async function reExport(song: Awaited<ReturnType<typeof load>>, name: string) {
    const r = await exportNativeSong(song);
    return { r: r!, back: await load(new Uint8Array(r!.data), name) };
  }

  it('a second note inside 12 ticks gets its own row and its pitch edit saves', async () => {
    // Notes at ticks 0, 6, 12 (the last 12 ticks long, so its OFF is row 4): 12 ticks per row put two in row 0.
    const src = mdx([0xFD, 1, 0x90, 5, 0x92, 5, 0x94, 11, 0x17, 0xF1, 0, 0]);
    const song = await load(src, 'tick6.mdx');
    expect(grid(song)[0].slice(0, 5)).toEqual([0x90 - 0x80 + 4, 0x92 - 0x80 + 4, 0x94 - 0x80 + 4, 0, 97]);
    expect(song.initialSpeed).toBe(3); // 6 ticks per row: same row time as 12 ticks at speed 6
    expect([...(await exportNativeSong(song))!.data]).toEqual([...src]);
    cellAt(song, 0, 1).note += 3;
    const want = grid(song);
    const { r, back } = await reExport(song, 'tick6.mdx');
    expect(r.warnings).toEqual([]);
    expect(r.data[src.indexOf(0x92)]).toBe(0x95); // in place: the note byte has an address
    expect(grid(back)).toEqual(want);
  }, 60_000);

  it('1943kaia keeps 12 ticks per row (speed 6)', async () => {
    expect((await load(orig)).initialSpeed).toBe(6);
  }, 60_000);

  // Owner 2026-12-23: the grid follows the song's own step where every note then sits on a row; every other song keeps 12.
  const step25 = [0xFF, 239, 0xFD, 1, 0x90, 17, 0x06, 0x92, 24, 0x94, 49, 0x95, 9, 0x59, 0xF1, 0, 0]; // starts at 0, 25, 50, 100
  it('a song that steps 25 ticks has 25-tick rows, and its edits save at those rows', async () => {
    const src = mdx(step25);
    const song = await load(src, 'step25.mdx');
    const [a, b, c, d] = [0x90, 0x92, 0x94, 0x95].map((n) => n - 0x80 + 4);
    expect(grid(song)[0]).toEqual([a, b, c, 0, d, 0, 0, 0]); // 200 ticks
    // The row lasts 25 ticks of the player's timer (1024 * (256 - tempo) / 4 MHz), within the rounding of the BPM.
    const rowSeconds = song.initialSpeed * 2.5 / song.initialBPM;
    expect(Math.abs(rowSeconds / (25 * 1024 * (256 - 239) / 4e6) - 1)).toBeLessThan(0.004);
    expect(song.patterns[0].channels[0].rows[0].eff).toBe(song.initialBPM);
    expect([...(await exportNativeSong(song))!.data]).toEqual([...src]);
    cellAt(song, 0, 3).note = a;
    cellAt(song, 0, 1).note = b + 1;
    const want = grid(song);
    const { r, back } = await reExport(song, 'step25.mdx');
    expect(r.warnings).toEqual([]);
    expect(grid(back)).toEqual(want);
    // The new note starts at tick 75 (the one before it now lasts 25 ticks).
    expect(trackA(new Uint8Array(r.data)).slice(0, 13)).toEqual([0xFF, 239, 0xFD, 1, 0x90, 17, 0x06, 0x93, 24, 0x94, 24, 0x90, 24]);
  }, 60_000);

  it('one note beside the 25-tick step keeps 12-tick rows', async () => {
    const song = await load(mdx([...step25.slice(0, -3), 0x03, 0x90, 20, 0xF1, 0, 0]), 'beside.mdx');
    expect([song.initialSpeed, song.patterns[0].channels[0].rows.length]).toEqual([6, Math.ceil(225 / 12)]);
  }, 60_000);

  it('a note-off left behind by a deleted note is reported, not silently lost', async () => {
    const song = await load(orig);
    const g = grid(song)[0];
    // note, OFF, note (deleted), OFF: the second OFF then has no note to stop.
    const k = g.findIndex((n, i) => i > 8 && n > 0 && n <= 96 && g.slice(0, i).reverse().find((m) => m !== 0) === 97
      && g.slice(i + 1).find((m) => m !== 0) === 97);
    const off = g.findIndex((m, i) => i > k && m !== 0);
    cellAt(song, 0, k).note = 0;
    const want = grid(song);
    want[0][off] = 0; // MDX has no stand-alone key-off: the export cannot hold it
    const { r, back } = await reExport(song, '1943kaia.mdx');
    expect(r.warnings).toEqual(['1 note-off(s) with no sounding note before them were not saved (MDX has no stand-alone key-off)']);
    expect(grid(back)).toEqual(want);
  }, 60_000);

  it('a note longer than 256 ticks splits with F7 ties (also across a command) and reads back as one note', async () => {
    // One 256-tick note, rest, volume at tick 384, rest to 640.
    const src = mdx([0xFD, 1, 0x90, 0xFF, 0x7F, 0xFB, 0x08, 0x7F, 0x7F, 0xF1, 0, 0]);
    const song = await load(src, 'long.mdx');
    expect(grid(song)[0].slice(0, 22).filter((n) => n !== 0)).toEqual([0x90 - 0x80 + 4, 97]);
    cellAt(song, 0, 21).note = 0;
    cellAt(song, 0, 45).note = 97; // note now runs 540 ticks
    const want = grid(song);
    const { r, back } = await reExport(song, 'long.mdx');
    expect(r.warnings).toEqual([]);
    expect(trackA(new Uint8Array(r.data))).toEqual([0xFD, 1, 0xF7, 0x90, 0xFF, 0xF7, 0x90, 0x7F, 0xFB, 0x08, 0x90, 155, 99, 0xF1, 0, 0]);
    expect(grid(back)).toEqual(want);
  }, 60_000);

  it('F6/F5/F4 repeats read as unrolled rows; an edit in one pass re-emits the track unrolled', async () => {
    // F6 3: c, F4 (break on pass 3), d, F5 back. Plays c d c d c.
    const src = mdx([0xFD, 1, 0xF6, 3, 0, 0x90, 11, 0xF4, 0, 3, 0x92, 11, 0xF5, 0xFF, 0xF6, 0xF1, 0, 0]);
    const song = await load(src, 'repeat.mdx');
    const c = 0x90 - 0x80 + 4, d = 0x92 - 0x80 + 4;
    expect(grid(song)[0]).toEqual([c, d, c, d, c]); // 60 ticks = 5 rows; the song end stops the last note
    expect([...(await exportNativeSong(song))!.data]).toEqual([...src]);
    expect(song.uadePatternLayout!.getCellFileOffset!(0, 2, 0)).toBe(-1); // repeated byte: no single address
    cellAt(song, 0, 2).note = c + 7;
    const want = grid(song);
    const { r, back } = await reExport(song, 'repeat.mdx');
    expect(r.warnings).toEqual([]);
    expect(trackA(new Uint8Array(r.data))).toEqual([0xFD, 1, 0x90, 11, 0x92, 11, 0x97, 11, 0x92, 11, 0x90, 11, 0xF1, 0, 0]);
    expect(grid(back)).toEqual(want);
  }, 60_000);

  // Owner 2026-12-15 "caps-lock does not add note off in mdx": the ProTracker scheme had no note-off key (CapsLock was a
  // no-op key-repeat toggle), so useNoteInput never wrote 97 in any format. Every scheme must reach the note-off write.
  it('CapsLock / ` enters note-off for an MDX song under every key scheme', () => {
    expect(songCapabilities({ activeFormatId: 'mdx', songFormat: 'MDX', editorMode: 'classic' }, FORMAT_LIMITS).has('note-off')).toBe(true);
    for (const scheme of ['fasttracker2', 'protracker', 'impulse-tracker', 'renoise', 'openmpt', 'octamed']) {
      expect([scheme, getBehaviorForScheme(scheme).noteOff.noteOffKey]).not.toEqual([scheme, null]);
      const bound = JSON.parse(readFileSync(path.resolve(__dirname, `../../../../public/keyboard-schemes/${scheme}.json`), 'utf8'));
      const pc = bound.platform?.pc ?? {};
      const key = getBehaviorForScheme(scheme).noteOff.noteOffKey!;
      // A global command bound to the note-off key would consume it (markKeyHandled) before useNoteInput sees it.
      if (pc[key] !== undefined) expect([scheme, pc[key]]).toEqual([scheme, 'insert_note_off']);
    }
  });
});

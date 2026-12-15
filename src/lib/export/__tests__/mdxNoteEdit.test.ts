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

/**
 * BeRoTracker typed-note round trip (docs/FORMAT_TYPED_NOTE_GRID.md): a note typed in the grid is written by the
 * router's exporter (exportBeRoTracker) and reads back in its cell; every untouched cell reads back equal, and an
 * unedited save is byte-exact. The edited save differs only in the edited pattern's last PATT chunk (with its PAEX,
 * berotracker_wasm.cpp brt_export_build) and in the header's file-length field (bytes 4..7).
 */
import { describe, it, expect, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { parseBeRoTrackerFile } from '@/lib/import/formats/BeRoTrackerParser';
import { exportBeRoTracker } from '@/lib/export/BeRoTrackerExporter';
import type { BeRoTrackerEditModule } from '@/engine/berotracker/beRoTrackerEditWasm';

const ROOT = process.cwd();
// The browser build loads the edit wasm from BASE_URL; here its fetch is answered from public/berotracker.
const create = async (): Promise<BeRoTrackerEditModule> => {
  vi.stubGlobal('fetch', async (url: string) => {
    if (/berotracker\/BeRoTrackerEdit\.wasm$/.test(String(url))) return new Response(readFileSync(join(ROOT, 'public/berotracker/BeRoTrackerEdit.wasm')), { status: 200, headers: { 'Content-Type': 'application/wasm' } });
    throw new Error(`unexpected fetch in test: ${url}`);
  });
  return (await import('../../../../../public/berotracker/BeRoTrackerEdit.js')).default({ locateFile: (f: string) => join(ROOT, 'public/berotracker', f) });
};
vi.mock('@/engine/berotracker/beRoTrackerEditWasm', async (orig) => ({
  ...(await orig<typeof import('@/engine/berotracker/beRoTrackerEditWasm')>()),
  beRoTrackerEditModule: () => create(),
}));

const NAME = 'wonderful-dream-landscapes.brt';
const raw = new Uint8Array(readFileSync(join(ROOT, 'public/data/songs/berotracker', NAME)));
const load = async (b: Uint8Array) => (await parseBeRoTrackerFile(b.slice(), NAME, create))!;
type Song = Awaited<ReturnType<typeof load>>;
const save = async (s: Song) => {
  const res = await exportBeRoTracker(s);
  expect(res.warnings).toEqual([]);
  return new Uint8Array(await res.data.arrayBuffer());
};
const rows = (s: Song) => s.patterns.map((p) => p.channels.map((c) => c.rows));
const u32 = (b: Uint8Array, at: number) => new DataView(b.buffer, b.byteOffset).getUint32(at, true);
const tag = (b: Uint8Array, at: number) => String.fromCharCode(...b.subarray(at, at + 4));

/** Byte range of pattern p's last PATT chunk plus the PAEX chunks right after it. */
function pattRange(b: Uint8Array, p: number): { start: number; end: number } {
  let found: { start: number; end: number } | null = null;
  for (let pos = 8; pos + 8 <= b.length; pos += 8 + u32(b, pos + 4)) {
    if (tag(b, pos) === 'PATT' && b[pos + 8] === p) {
      let end = pos + 8 + u32(b, pos + 4);
      while (end + 8 <= b.length && tag(b, end) === 'PAEX') end += 8 + u32(b, end + 4);
      found = { start: pos, end };
    }
  }
  if (!found) throw new Error(`pattern ${p} has no PATT chunk`);
  return found;
}

describe('BeRoTracker typed note round trip', () => {
  it('saves an unedited song byte-exact', async () => {
    expect(await save(await load(raw))).toEqual(raw);
  });

  it('reloads a typed note in its cell, leaves every other cell, and changes only that pattern chunk', async () => {
    const song = await load(raw);
    const before = structuredClone(rows(song));
    const p = song.songPositions[0];
    let at: { ch: number; r: number } | null = null;
    song.patterns[p].channels.forEach((c, ch) => c.rows.forEach((cell, r) => {
      if (!at && cell.note > 1 && cell.note < 85) at = { ch, r };
    }));
    expect(at).not.toBeNull();
    const e = at!;
    const typed = before[p][e.ch][e.r].note + 1;
    song.patterns[p].channels[e.ch].rows[e.r].note = typed;

    const out = await save(song);
    const got = rows(await load(out));
    expect(got[p][e.ch][e.r].note).toBe(typed);
    got[p][e.ch][e.r].note = before[p][e.ch][e.r].note;
    expect(got).toEqual(before);

    // Expected byte differences: header length field, and pattern p's PATT(+PAEX) chunk.
    expect(u32(raw, 4)).toBe(raw.length);
    expect(u32(out, 4)).toBe(out.length);
    expect(out.subarray(0, 4)).toEqual(raw.subarray(0, 4));
    const { start, end } = pattRange(raw, p);
    expect(out.subarray(8, start)).toEqual(raw.subarray(8, start));
    const tail = raw.length - end;
    expect(out.subarray(out.length - tail)).toEqual(raw.subarray(end));
    expect(out.subarray(start, out.length - tail)).not.toEqual(raw.subarray(start, end));
  });
});

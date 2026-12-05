/**
 * EasyTrax typed-note round trip (docs/FORMAT_TYPED_NOTE_GRID.md): a note typed into an empty grid cell of a real .etx
 * song, with an instrument the song already uses, is saved by the product's native export (exportNativeSong ->
 * exportEasyTrax -> patchEasyTraxModule) and read back in its cell after a reload through libopenmpt (parseWithOpenMPT);
 * every other cell reads back equal and only that cell's 4 stored bytes change. An unedited save is byte-exact.
 * The songs live in test-data/easytrax (git-ignored), so the cases are skipped when it is absent, as in
 * src/lib/import/__tests__/easyTraxRoundTrip.test.ts.
 */
import { describe, it, expect } from 'vitest';
import { readFileSync, readdirSync, existsSync } from 'node:fs';
import path from 'node:path';
import { exportNativeSong } from '@/lib/export/nativeExportRouter';
import type { TrackerSong } from '@/engine/TrackerReplayer';

const DIR = path.resolve(process.cwd(), 'test-data/easytrax');
const FILES = existsSync(DIR) ? readdirSync(DIR).filter((f) => f.toLowerCase().endsWith('.etx')).sort().slice(0, 2) : [];
const NOTE = 49; // C-4, stored note byte 24

// libopenmpt loads through a script tag in the browser; node reads the vendored build directly.
function shimOpenMptScriptTag(): void {
  const dir = path.resolve(process.cwd(), 'public/openmpt');
  const realCreate = document.createElement.bind(document);
  document.createElement = ((tag: string) => (tag === 'script' ? ({} as HTMLScriptElement) : realCreate(tag))) as typeof document.createElement;
  document.head.appendChild = ((s: HTMLScriptElement) => {
    // eslint-disable-next-line no-new-func
    new Function(`${readFileSync(path.join(dir, 'OpenMPTSoundlib.js'), 'utf8')}\n;globalThis.createOpenMPTSoundlib = createOpenMPTSoundlib;`)();
    const g = globalThis as unknown as { createOpenMPTSoundlib: (o: object) => unknown };
    const factory = g.createOpenMPTSoundlib;
    g.createOpenMPTSoundlib = (o) => factory({ ...o, wasmBinary: readFileSync(path.join(dir, 'OpenMPTSoundlib.wasm')) });
    queueMicrotask(() => s.onload?.(new Event('load')));
    return s;
  }) as typeof document.head.appendChild;
}
if (FILES.length > 0) shimOpenMptScriptTag();

const load = async (b: Uint8Array, name: string) => {
  const { parseWithOpenMPT } = await import('@lib/import/wasm/OpenMPTConverter');
  return parseWithOpenMPT(b.slice().buffer, name);
};
const rows = (s: TrackerSong) => s.patterns.map((p) => p.channels.map((c) => c.rows.map((r) => ({ ...r }))));
const save = async (s: TrackerSong) => {
  const res = await exportNativeSong(s);
  expect(res).not.toBeNull();
  expect(res!.warnings).toEqual([]);
  return res!.data as Uint8Array;
};

// An empty .each() registers no suite (vitest: "No test suite found"), so a placeholder name keeps one skipped suite.
describe.skipIf(FILES.length === 0).each(FILES.length > 0 ? FILES : ['test-data/easytrax absent'])('EasyTrax typed note round trip: %s', (name) => {
  const raw = FILES.length > 0 ? new Uint8Array(readFileSync(path.join(DIR, name))) : new Uint8Array(); // skipIf skips the cases, not this body

  it('saves an unedited song byte-exact', async () => {
    const song = await load(raw, name);
    expect(song.uadePatternLayout?.formatId).toBe('etx');
    const out = await save(song);
    expect(Buffer.from(out).equals(Buffer.from(raw))).toBe(true);
    expect(rows(await load(out, name))).toEqual(rows(song));
  }, 60_000);

  it('reloads a note typed in an empty cell, leaving every other cell', async () => {
    const song = await load(raw, name);
    const before = rows(song);
    const off = song.uadePatternLayout!.getCellFileOffset!;
    const instrument = before.flat(2).find((c) => c.note > 0 && c.note < 97 && c.instrument > 0)?.instrument;
    expect(instrument).toBeDefined();
    // an empty cell whose stored bytes hold no volume-down (0xFE) or pattern break (0xFF), which a typed note would replace
    let hit: { p: number; ch: number; r: number; o: number } | null = null;
    before.forEach((pat, p) => pat.forEach((c, ch) => c.forEach((cell, r) => {
      const o = off(p, r, ch);
      if (!hit && o >= 0 && cell.note === 0 && cell.instrument === 0 && raw[o] < 0xFE) hit = { p, ch, r, o };
    })));
    expect(hit).not.toBeNull();
    const t = hit as unknown as { p: number; ch: number; r: number; o: number };
    const typed = { note: NOTE, instrument: instrument! };
    Object.assign(song.patterns[t.p].channels[t.ch].rows[t.r], typed);

    const out = await save(song);
    const changed = [...out.keys()].filter((i) => out[i] !== raw[i]);
    expect(changed.length).toBeGreaterThan(0);
    expect(changed.every((i) => i >= t.o && i < t.o + 4)).toBe(true);
    const after = rows(await load(out, name));
    expect(after[t.p][t.ch][t.r]).toMatchObject(typed);
    before.forEach((pat, p) => pat.forEach((c, ch) => c.forEach((was, r) => {
      if (p !== t.p || ch !== t.ch || r !== t.r) expect(after[p][ch][r]).toEqual(was);
    })));
  }, 60_000);
});

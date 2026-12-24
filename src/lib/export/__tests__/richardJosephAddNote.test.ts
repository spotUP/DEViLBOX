/**
 * Richard Joseph: a note on the first silent row after a voice's pattern list stops grows the pattern stream by one byte
 * before the last end-of-pattern byte (richardJosephEdits.ts); the corpus songs all loop, so the test song is
 * cannon fodder (intro).sng with each voice's list made to stop at its first end marker (the entry after it set to 0).
 * Reloaded, the note stands on that row; a row further down is refused with nothing written.
 * A note typed inside a held row cuts the hold: checked on the song as it ships, where every other cell must stay.
 */
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { parseChunks } from '@lib/import/formats/RichardJosephParser';

const NAME = 'cannon fodder (intro).sng';
const raw = stopEveryVoice(new Uint8Array(readFileSync(join(process.cwd(), 'public/data/songs/richard-joseph', NAME))));

/** The song with each voice's pattern list ending in a stop (the entry after its first 0 entry becomes 0), or only voice `only`, which stops after its first entry. */
function stopEveryVoice(file: Uint8Array, only?: number): Uint8Array {
  const out = file.slice();
  const c = parseChunks(out)!;
  const be32 = (o: number) => ((out[o] << 24) | (out[o + 1] << 16) | (out[o + 2] << 8) | out[o + 3]) >>> 0;
  const subsong = Array.from({ length: c.subsongs.size >>> 2 }, (_, s) => c.subsongs.offset + s * 4).find((o) => be32(o) !== 0)!;
  for (let ch = 0; ch < 4; ch++) {
    const seq = out[subsong + ch];
    if (seq === 0 || (only !== undefined && ch !== only)) continue;
    let list = c.stepData.offset + be32(c.stepPtrs.offset + seq * 4);
    if (only === undefined) while (out[list] !== 0) list++;
    else out[++list] = 0;
    out[list + 1] = 0;
  }
  return out;
}

const shipped = new Uint8Array(readFileSync(join(process.cwd(), 'public/data/songs/richard-joseph', NAME)));

async function load(bytes: Uint8Array) {
  const { parseModuleToSong } = await import('@lib/import/parseModuleToSong');
  const song = await parseModuleToSong(new File([new Uint8Array(bytes)], NAME));
  const { setGridBaseline, baselineOf } = await import('@/lib/song/gridBaseline');
  setGridBaseline(baselineOf(song.patterns)); // what the load path records: the edits are the cells that differ from it
  return song;
}
async function exportOf(song: Awaited<ReturnType<typeof load>>) {
  const { exportNativeSong } = await import('@lib/export/nativeExportRouter');
  const res = await exportNativeSong(song);
  if (!res) throw new Error('no native export');
  return res;
}

describe('Richard Joseph note on a blank row', () => {
  it('inserts the note byte, grows the file by one, and reloads it on that row', async () => {
    const base = await load(raw);
    const layout = base.uadePatternLayout as unknown as { appendSlot: (p: number, r: number, c: number) => unknown };
    let hit: { p: number; c: number; r: number } | null = null;
    for (let p = 0; p < base.patterns.length && !hit; p++) for (let c = 0; c < 4 && !hit; c++) {
      const rows = base.patterns[p].channels[c].rows;
      for (let r = 0; r < rows.length; r++) if (layout.appendSlot(p, r, c)) { hit = { p, c, r }; break; }
    }
    expect(hit, 'some voice has a silent row after its list stops').not.toBeNull();
    const { p, c, r } = hit!;
    const song = await load(raw);
    song.patterns[p].channels[c].rows[r].note = 30;
    const res = await exportOf(song);
    expect(res.warnings).toEqual([]);
    expect(res.data.length).toBe(raw.length + 1);
    const back = await load(res.data);
    expect(back.patterns[p].channels[c].rows[r].note).toBe(30);
  }, 120000);

  it('refuses a note two rows past the last event, writing nothing', async () => {
    // One voice stops and the others play on: the grid ends with the song, so only then are there rows past the voice's append row.
    let hit: { bytes: Uint8Array; p: number; c: number; r: number } | null = null;
    for (let c = 0; c < 4 && !hit; c++) {
      const bytes = stopEveryVoice(shipped, c);
      const base = await load(bytes);
      const layout = base.uadePatternLayout as unknown as { appendSlot: (p: number, r: number, c: number) => unknown };
      for (let p = 0; p < base.patterns.length && !hit; p++) for (let r = 0; r < base.patterns[p].length - 1; r++) {
        if (layout.appendSlot(p, r, c)) { hit = { bytes, p, c, r: r + 1 }; break; }
      }
    }
    expect(hit).not.toBeNull();
    const { bytes, p, c, r } = hit!;
    const song = await load(bytes);
    song.patterns[p].channels[c].rows[r].note = 30;
    const res = await exportOf(song);
    expect(res.warnings.join('\n')).toMatch(/not written/);
    expect(Array.from(res.data)).toEqual(Array.from(bytes));
  }, 120000);

  it('takes a note inside a held row of the song as it ships, and moves no other note', async () => {
    const base = await load(shipped);
    const before = base.patterns.map((p) => p.channels.map((c) => c.rows.map((cell) => cell.note)));
    const channels = base.patterns[0].channels;
    const c = channels.findIndex((ch) => ch.rows.some((cell, r) => r > 0 && cell.note === 0 && ch.rows[r - 1].note > 0 && ch.rows[r - 1].note < 97));
    const r = channels[c].rows.findIndex((cell, i) => i > 0 && cell.note === 0 && channels[c].rows[i - 1].note > 0 && channels[c].rows[i - 1].note < 97);
    channels[c].rows[r].note = 30;
    const res = await exportOf(base);
    expect(res.warnings).toEqual([]);
    const after = (await load(res.data)).patterns.map((p) => p.channels.map((ch) => ch.rows.map((cell) => cell.note)));
    expect(after[0][c][r]).toBe(30);
    expect(after.length).toBe(before.length);
    const changed = before.flatMap((p, pi) => p.flatMap((ch, ci) => ch.flatMap((n, ri) => (after[pi][ci][ri] !== n ? [{ was: n, now: after[pi][ci][ri] }] : []))));
    expect(changed.length).toBeGreaterThan(0);
    // The pattern is shared, so the note may show elsewhere too, but only ever as the new note on a blank row.
    expect(changed.every((x) => x.was === 0 && x.now === 30)).toBe(true);
  }, 120000);
});

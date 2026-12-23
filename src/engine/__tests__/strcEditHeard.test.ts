/**
 * ZXAY STRC (compiled Sound Tracker): grid edits are written as the format's own bytes and heard. The exported file runs
 * in the aylet wasm (bbmp's replayer) and its AY register log is compared, tick by tick, with the unedited song's.
 */
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { readFileSync, readdirSync } from 'node:fs';
import { resolve } from 'node:path';
import type { TrackerSong } from '../TrackerReplayer';
import type { TrackerCell } from '../../types';
import { installAyletNodeFetch } from '../../lib/import/__tests__/helpers/ayletNodeFetch';
import { extractAYRegisterFrames } from '../../lib/import/formats/AyletWasmExtractor';
import { applyStrcGridEdits } from '../../lib/import/formats/strcGrid';
import { STRC_FX_BASE } from '../../lib/import/formats/commandStreamEffectGlyphs';

const DIR = resolve(process.cwd(), 'public/data/songs/ay-strc');
const FILES = readdirSync(DIR).filter((f) => f.endsWith('.strc'));
const read = (name: string) => new Uint8Array(readFileSync(resolve(DIR, name)));
const parse = async (bytes: Uint8Array): Promise<TrackerSong> => {
  const { parseModuleToSong } = await import('../../lib/import/parseModuleToSong');
  return parseModuleToSong(new File([bytes.slice()], 'mega mix 1.strc'));
};
const save = async (song: TrackerSong) => {
  const { exportNativeSong, selectNativeExporter } = await import('../../lib/export/nativeExportRouter');
  expect(selectNativeExporter(song)?.id).toBe('strc');
  const out = (await exportNativeSong(song))!;
  return { ...out, data: new Uint8Array(await new Response(out.data as BodyInit).arrayBuffer()) };
};
const fields = (c: TrackerCell) => [c.note, c.instrument, c.ornament ?? -1, c.effTyp, c.eff];
const grid = (song: TrackerSong) => song.songPositions.map((p) => song.patterns[p].channels.map((ch) => ch.rows.map(fields)));

describe('STRC edits', { timeout: 120_000 }, () => {
  let restore: () => void;
  beforeAll(() => { restore = installAyletNodeFetch(); });
  afterAll(() => restore());

  it.each(FILES)('%s: an unedited song is saved byte for byte', async (name) => {
    const out = await save(await parse(read(name)));
    expect(out.warnings).toEqual([]);
    expect(out.filename).toMatch(/\.strc$/);
    expect(Buffer.compare(out.data, read(name))).toBe(0);
  });

  type Find = (c: TrackerCell, row: number, others: TrackerCell[]) => boolean;
  /** Edit one cell at a song position, save, run the real player on both files; the first tick each register set differs. */
  async function heard(find: Find, change: Partial<TrackerCell>) {
    const bytes = read(FILES[0]);
    const song = await parse(bytes);
    const p = song.songPositions[0];
    const { channels, length } = song.patterns[p];
    const others = (ch: number, row: number) => channels.filter((_, i) => i !== ch).map((c) => c.rows[row]);
    const ch = channels.findIndex((c, i) => c.rows.some((cell, r) => find(cell, r, others(i, r))));
    const row = channels[ch].rows.findIndex((cell, r) => find(cell, r, others(ch, r)));
    const before = { ...channels[ch].rows[row] };
    Object.assign(channels[ch].rows[row], change);
    const out = await save(song);
    expect(out.warnings).toEqual([]);
    const again = await parse(out.data);
    expect(grid(again), 'the saved file opens with the edited grid, every other cell as it was').toEqual(grid(song));
    const ticks = length * song.initialSpeed;
    const a = (await extractAYRegisterFrames(bytes.slice().buffer, -1, ticks)).frames;
    const b = (await extractAYRegisterFrames(out.data.slice().buffer, -1, ticks)).frames;
    expect(b.length).toBe(ticks);
    const first = a.findIndex((regs, t) => Array.from(regs).join() !== Array.from(b[t]).join());
    return { first, tick: row * song.initialSpeed, regs: b[row * song.initialSpeed], was: a[row * song.initialSpeed], ch, row, channel: channels[ch], before };
  }
  const period = (r: ArrayLike<number>, ch: number) => r[2 * ch] | (r[2 * ch + 1] << 8);

  it('plays a changed note an octave higher from its row on', async () => {
    // Ornament 1 and up shift the note by their table: a plain ornament-0 note reads its period straight from the player's.
    const tones = readFileSync(resolve(process.cwd(), 'third-party/bbmp/ay/stc_cr.cpp'), 'latin1')
      .match(/kNotes\[96\] = \{([^}]*)\}/)![1].split(',').map(Number);
    const plain = { ornament: 0, effTyp: 0, eff: 0 };
    const isNote: Find = (c, row) => row >= 8 && c.note > 24 && c.note < 60;
    const low = await heard(isNote, { ...plain, note: 40 });
    const high = await heard(isNote, { ...plain, note: 52 });
    expect(high.first).toBe(high.tick);
    expect(high.row).toBe(low.row);
    // Same sample, so the same tone offset on both.
    expect(period(low.regs, low.ch) - period(high.regs, high.ch)).toBe(tones[40 - 11] - tones[52 - 11]);
  });

  it('plays a note added on an empty row', async () => {
    const r = await heard((c, row) => row >= 8 && !c.note && !c.instrument, { note: 40, instrument: 1, ornament: 0 });
    expect(r.first).toBe(r.tick);
    expect(r.regs[8 + r.ch] & 31).toBeGreaterThan(0);
  });

  it('is silent from a typed rest on', async () => {
    const r = await heard((c, row) => row >= 8 && c.note > 0 && c.note < 97, { note: 97, instrument: 0, ornament: -1, effTyp: 0, eff: 0 });
    expect(r.first).toBe(r.tick);
    expect(r.regs[8 + r.ch] & 15).toBe(0);
  });

  it('lets the sound go on over a cleared note', async () => {
    const r = await heard((c, row) => row >= 8 && c.note > 0 && c.note < 97, { note: 0, instrument: 0, ornament: -1, effTyp: 0, eff: 0 });
    expect(r.first).toBeGreaterThanOrEqual(r.tick);
  });

  it('writes a typed envelope into the envelope registers', async () => {
    const r = await heard((c, row, others) => row >= 8 && c.effTyp > 0 && c.effTyp !== STRC_FX_BASE + 12 && others.every((o) => !o.effTyp), { ornament: -1, effTyp: STRC_FX_BASE + 12, eff: 0x37 });
    expect(r.first).toBe(r.tick);
    expect([r.regs[13], r.regs[11]]).toEqual([12, 0x37]);
  });

  it('edits one pattern and leaves the pattern that shares its channel data alone', async () => {
    const song = await parse(read(FILES[0]));
    const same = (p: number, q: number, ch: number) => JSON.stringify(song.patterns[p].channels[ch].rows.map(fields)) === JSON.stringify(song.patterns[q].channels[ch].rows.map(fields));
    let shared: [number, number, number] | null = null;
    for (let p = 0; p < 10; p++) for (let q = p + 1; q < 10; q++) for (let ch = 0; ch < 3; ch++) if (!shared && same(p, q, ch)) shared = [p, q, ch];
    const [p, , ch] = shared!;
    Object.assign(song.patterns[p].channels[ch].rows[5], { note: 33, instrument: 3, ornament: 2, effTyp: 0, eff: 0 });
    const out = await save(song);
    expect(out.warnings).toEqual([]);
    expect(grid(await parse(out.data))).toEqual(grid(song));
  });

  it('writes every row of every pattern full, or says there is no room', async () => {
    const song = await parse(read(FILES[0]));
    song.patterns.forEach((p) => p.channels.forEach((c, ch) => c.rows.forEach((cell, row) => Object.assign(cell, { note: 20 + ((row + ch) % 60), instrument: 1 + (row % 15), ornament: row % 16, effTyp: 0, eff: 0 }))));
    // Patterns that differ only in their notes stay apart.
    song.patterns.forEach((p, i) => { p.channels[0].rows[0].note = 30 + i; });
    const out = await save(song);
    expect(out.warnings).toEqual([]);
    expect(grid(await parse(out.data))).toEqual(grid(song));
    // The same edit with the memory above the song taken: refused as a whole, named per cell.
    const full = read(FILES[0]);
    const image = full.length - 4871;
    const padded = new Uint8Array(image + 0x10000 - 0xc67e);
    padded.set(full);
    const refused = applyStrcGridEdits(padded, song.patterns);
    expect(Buffer.compare(refused.bytes, padded)).toBe(0);
    expect(refused.warnings[0]).toMatch(/no free Spectrum memory left; the edit was not written$/);
  });

  it('saves a changed speed and says that a changed order is not saved', async () => {
    const song = await parse(read(FILES[0]));
    song.initialSpeed = 4;
    song.songPositions = song.songPositions.slice(1);
    const out = await save(song);
    expect(out.warnings).toEqual([expect.stringMatching(/pattern order was not written/)]);
    expect((await parse(out.data)).initialSpeed).toBe(4);
  });

  it.each([
    ['a note below A#0', { note: 5, instrument: 1 }, /lowest STRC note/],
    ['a sample above 15', { note: 40, instrument: 16 }, /samples 1 to 15/],
    ['an ornament with an envelope', { note: 40, ornament: 3, effTyp: STRC_FX_BASE + 8, eff: 9 }, /not both/],
    ['an effect the format does not have', { note: 40, effTyp: 10, eff: 9 }, /envelope commands 7 to E/],
    ['a sample without a note', { note: 0, instrument: 4 }, /needs a note/],
    ['a volume', { note: 40, volume: 0x30 }, /nothing else/],
  ])('refuses %s with the reason', async (_what, change, reason) => {
    const { exportedEditRefusal } = await import('../../lib/import/formats/exportedEditRefusal');
    const bytes = read(FILES[0]);
    const song = await parse(bytes);
    const isEmpty = (c: TrackerCell) => !c.note && !c.instrument;
    const pattern = song.patterns.findIndex((p) => p.channels[1].rows.slice(0, -1).some(isEmpty));
    const { rows } = song.patterns[pattern].channels[1];
    const row = rows.findIndex(isEmpty);
    Object.assign(rows[row], change);
    expect(exportedEditRefusal('ayStructured', bytes.slice().buffer, song.patterns, pattern, 1, row)).toMatch(reason);
    expect(exportedEditRefusal('ayStructured', bytes.slice().buffer, song.patterns, pattern, 1, row + 1)).toBeNull();
    expect(Buffer.compare((await save(song)).data, bytes)).toBe(0);
  });
});

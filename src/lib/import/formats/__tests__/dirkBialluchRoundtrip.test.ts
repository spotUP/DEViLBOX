/**
 * Dirk Bialluch: unedited save is byte-exact, and an edit changes only the bytes it should (real songs).
 */
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'fs';
import { join } from 'path';
import type { TrackerSong } from '@/engine/TrackerReplayer';
import { parseDirkBialluchFile, readDirkBialluch, isDirkBialluchFormat, type DbCellRef } from '../DirkBialluchParser';
import { exportDirkBialluch } from '@/lib/export/DirkBialluchExporter';

const DIR = 'public/data/songs/dirk-bialluch';
const SONGS = ['tpu.timelock loader', 'tpu.timelock title', 'tpu.timelock ingame'];

function load(name: string): { raw: Uint8Array; ab: ArrayBuffer } {
  const b = readFileSync(join(process.cwd(), DIR, name));
  const ab = b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength) as ArrayBuffer;
  return { raw: new Uint8Array(ab), ab };
}
const open = (name: string): { raw: Uint8Array; song: TrackerSong } => {
  const { raw, ab } = load(name);
  return { raw, song: parseDirkBialluchFile(ab, name)! };
};
type Hit = { pi: number; r: number; v: number; ref: DbCellRef };
function find(raw: Uint8Array, want: (ref: DbCellRef, raw: Uint8Array) => boolean): Hit {
  const m = readDirkBialluch(raw)!;
  for (let pi = 0; pi < m.steps.length; pi++) for (let r = 0; r < m.steps[pi].rows; r++) for (let v = 0; v < 4; v++) {
    const ref = m.steps[pi].refs[r][v];
    if (ref && want(ref, raw)) return { pi, r, v, ref };
  }
  throw new Error('no such cell in this song');
}
const diff = (a: Uint8Array, b: Uint8Array): number[] => { const d: number[] = []; for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) d.push(i); return d; };
const grid = (s: TrackerSong): string[][] => s.patterns.map((p) => p.channels.map((c) => c.rows.map((x) => `${x.note}/${x.instrument}/${x.volume}`).join(' ')));

describe('Dirk Bialluch round trip', () => {
  for (const name of SONGS) {
    it(`${name}: unedited save is byte-exact`, async () => {
      const { raw, song } = open(name);
      expect(isDirkBialluchFormat(raw)).toBe(true);
      expect(song.patterns.some((p) => p.channels.some((c) => c.rows.some((x) => x.note > 0)))).toBe(true);
      const out = await exportDirkBialluch(song);
      expect(out.warnings).toEqual([]);
      expect(Buffer.from(out.data).equals(Buffer.from(raw))).toBe(true);
    });
  }

  it('a changed note changes one byte', async () => {
    const { raw, song } = open(SONGS[0]);
    const h = find(raw, (ref, b) => ref.kind === 'note' && (b[ref.at] & 0x3f) < 0x30);
    song.patterns[h.pi].channels[h.v].rows[h.r].note += 1;
    const out = await exportDirkBialluch(song);
    expect(out.warnings).toEqual([]);
    expect(diff(raw, out.data)).toEqual([h.ref.at]);
    expect(out.data[h.ref.at]).toBe(raw[h.ref.at] + 1);
    expect(grid(parseDirkBialluchFile(out.data.buffer as ArrayBuffer, SONGS[0])!)[h.pi][h.v]).toBe(grid(song)[h.pi][h.v]);
  });

  it('a cleared note keeps the timing and touches only its event', async () => {
    const { raw, song } = open(SONGS[1]);
    const h = find(raw, (ref) => ref.kind === 'note');
    Object.assign(song.patterns[h.pi].channels[h.v].rows[h.r], { note: 0, instrument: 0, volume: 0 });
    const out = await exportDirkBialluch(song);
    expect(out.data.length).toBe(raw.length);
    const d = diff(raw, out.data);
    expect(d.length).toBeGreaterThan(0);
    expect(d.every((i) => i >= h.ref.at && i < h.ref.at + 3)).toBe(true);
    const back = parseDirkBialluchFile(out.data.buffer as ArrayBuffer, SONGS[1])!;
    expect(back.patterns.map((p) => p.length)).toEqual(song.patterns.map((p) => p.length));
    expect(back.patterns[h.pi].channels[h.v].rows[h.r].note).toBe(0);
  });

  for (const name of SONGS) {
    it(`${name}: a note typed inside a wait cuts the wait and reloads as typed`, async () => {
      const { raw, song } = open(name);
      const m = readDirkBialluch(raw)!;
      const h = find(raw, (ref) => ref.kind === 'hold' && ref.k >= 1);
      if (h.ref.kind !== 'hold') throw new Error('unreachable');
      const program = h.ref.program || 1;
      // the event may show in other steps too: every cell of the same wait row gets the note on reload
      m.steps.forEach((step, pi) => step.refs.forEach((row, r) => row.forEach((ref, v) => {
        if (ref?.kind === 'hold' && ref.at === h.ref.at && ref.k === (h.ref as { k: number }).k) {
          Object.assign(song.patterns[pi].channels[v].rows[r], { note: 25, instrument: program, volume: 0 });
        }
      })));
      const out = await exportDirkBialluch(song);
      expect(out.warnings).toEqual([]);
      expect(out.data.length).toBe(raw.length + 4); // one event + one pad byte
      const back = parseDirkBialluchFile(out.data.buffer as ArrayBuffer, name)!;
      expect(back.patterns.map((p) => p.length)).toEqual(song.patterns.map((p) => p.length));
      expect(grid(back)).toEqual(grid(song));
      // and the saved file is stable
      expect(Buffer.from((await exportDirkBialluch(back)).data).equals(Buffer.from(out.data))).toBe(true);
    });
  }

  it('notes typed where a voice idles are stored and reload as typed', async () => {
    const { raw, song } = open(SONGS[2]);
    const m = readDirkBialluch(raw)!;
    const want = new Set<number>(); // two idle events: one typed on its first row, one on a later row
    for (const k of [0, 1]) {
      const h = find(raw, (ref) => ref.kind === 'idle' && ref.k === k && !want.has(ref.at));
      want.add(h.ref.at);
      m.steps.forEach((step, pi) => step.refs.forEach((row, r) => row.forEach((ref, v) => {
        if (ref?.kind === 'idle' && ref.at === h.ref.at && ref.k === k) Object.assign(song.patterns[pi].channels[v].rows[r], { note: 25, instrument: 1, volume: 0 });
      })));
    }
    const out = await exportDirkBialluch(song);
    expect(out.warnings).toEqual([]);
    const back = parseDirkBialluchFile(out.data.buffer as ArrayBuffer, SONGS[2])!;
    // a step with no end event is as long as its last event, so one that shares the pattern gains the typed row
    const typedGrid = grid(song);
    back.patterns.forEach((p, pi) => { if (m.steps[pi].ended) expect(p.length, `step ${pi}`).toBe(song.patterns[pi].length); });
    const reloaded = back.patterns.map((p, pi) => p.channels.map((c) => c.rows.slice(0, song.patterns[pi].length).map((x) => `${x.note}/${x.instrument}/${x.volume}`).join(' ')));
    expect(reloaded).toEqual(typedGrid);
    expect(Buffer.from((await exportDirkBialluch(back)).data).equals(Buffer.from(out.data))).toBe(true);
  });

  it('a note typed on the first row of a wait event is stored in place', async () => {
    const { raw, song } = open(SONGS[2]);
    const h = find(raw, (ref, b) => ref.kind === 'hold' && ref.k === 0 && b[ref.at] === 0x80);
    Object.assign(song.patterns[h.pi].channels[h.v].rows[h.r], { note: 25, instrument: 1 });
    const out = await exportDirkBialluch(song);
    expect(out.data.length).toBe(raw.length);
    expect(diff(raw, out.data).every((i) => i >= h.ref.at && i < h.ref.at + 3)).toBe(true);
    expect([...out.data.subarray(h.ref.at, h.ref.at + 3)]).toEqual([0x40 + 13, raw[h.ref.at + 2], 1]);
  });
});

/** NerdTracker II .ned export (nedSaveSong in the fileops WASM): unedited songs come back byte-identical, edits read back. */
import { describe, it, expect, beforeAll } from 'vitest';
import fs from 'fs';
import path from 'path';
import { loadFurFileWasm, nedToFurWasm, saveNedFileWasm } from '@/lib/import/wasm/FurnaceFileOps';
import { installFurnaceFileOpsWasm, repoRoot } from '@/lib/import/__tests__/furnaceFileOpsWasmHarness';
import type { FurnaceNativeData } from '@/types/tracker';

beforeAll(() => installFurnaceFileOpsWasm());

const dir = path.join(repoRoot, 'public/data/songs/nerdtracker-2');
const songs = (fs.readdirSync(dir, { recursive: true }) as string[]).filter((f) => /\.ned$/i.test(f)).sort();
const read = (f: string) => new Uint8Array(fs.readFileSync(path.join(dir, f)));
const load = async (ned: Uint8Array): Promise<FurnaceNativeData> =>
  (await loadFurFileWasm(await nedToFurWasm(ned))).nativeData;

describe('saveNedFileWasm', () => {
  it('has real songs to test', () => expect(songs.length).toBeGreaterThan(20));

  it('every unedited song exports byte-identical, also with every pattern re-encoded', async () => {
    const bad: string[] = [];
    for (const f of songs) {
      const ned = read(f);
      const native = await load(ned);
      const plain = await saveNedFileWasm(ned, native);
      const forced = await saveNedFileWasm(ned, native, true);
      if (Buffer.compare(Buffer.from(plain.bytes), Buffer.from(ned)) !== 0) bad.push(`${f} (unedited)`);
      if (Buffer.compare(Buffer.from(forced.bytes), Buffer.from(ned)) !== 0) bad.push(`${f} (re-encoded)`);
    }
    expect(bad).toEqual([]);
  }, 120_000);

  it('a note, instrument-less effect and order edit read back after export', async () => {
    // first song whose pulse 1 opening pattern plays a note
    let ned = new Uint8Array(), native: FurnaceNativeData | null = null, r = -1;
    for (const f of songs) {
      ned = read(f);
      native = await load(ned);
      const s0 = native.subsongs[0];
      r = s0.channels[0].patterns.get(s0.orders[0][0])!.rows.findIndex((row) => row.note >= 0 && row.note < 252);
      if (r >= 0) break;
    }
    expect(r).toBeGreaterThanOrEqual(0);
    const sub = native!.subsongs[0];
    const pat = sub.channels[0].patterns.get(sub.orders[0][0])!;
    const newNote = pat.rows[r].note === 24 ? 26 : 24; // C-2 / D-2 grid notes
    pat.rows[r] = { ...pat.rows[r], note: newNote, effects: pat.rows[r].effects.map((e, i) => (i === 1 ? { cmd: -1, val: -1 } : e)) };
    const fxRow = (r + 1) % 64;
    pat.rows[fxRow] = { ...pat.rows[fxRow], effects: pat.rows[fxRow].effects.map((e, i) => (i === 0 ? { cmd: 0x0F, val: 0x05 } : e)) };
    const swapTo = [...sub.channels[1].patterns.keys()].find((p) => p !== sub.orders[1][0]) ?? sub.orders[1][0];
    sub.orders[1][0] = swapTo;

    const { bytes } = await saveNedFileWasm(ned, native!);
    expect(Buffer.compare(Buffer.from(bytes), Buffer.from(ned))).not.toBe(0);
    const back = (await load(bytes)).subsongs[0];
    const bp = back.channels[0].patterns.get(back.orders[0][0])!;
    expect(bp.rows[r].note).toBe(newNote);
    expect(bp.rows[fxRow].effects[0]).toEqual({ cmd: 0x0F, val: 0x05 });
    expect(back.orders[1][0]).toBe(swapTo);
  });
});

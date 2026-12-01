/** DefleMask .dmf export (DivEngine::saveDMF in the fileops WASM): a real Genesis .fur reads back through the .dmf import path. */
import { describe, it, expect, beforeAll } from 'vitest';
import fs from 'fs';
import path from 'path';
import { loadFurFileWasm, saveDmfFileWasm, saveFurFileWasm } from '@/lib/import/wasm/FurnaceFileOps';
import { installFurnaceFileOpsWasm, repoRoot } from '@/lib/import/__tests__/furnaceFileOpsWasmHarness';

beforeAll(() => installFurnaceFileOpsWasm());

const read = (rel: string): ArrayBuffer => new Uint8Array(fs.readFileSync(path.join(repoRoot, rel))).buffer;

describe('saveDmfFileWasm', () => {
  it('Genesis .fur -> .dmf -> import keeps orders, rows and cells', async () => {
    const fur = await loadFurFileWasm(read('public/data/songs/furnace/genesis/Shovel_Knight_Title.fur'));
    const { bytes } = await saveDmfFileWasm();
    expect(new TextDecoder().decode(new Uint8Array(bytes, 0, 16))).toBe('.DelekDefleMask.');
    const dmf = await loadFurFileWasm(bytes);
    const a = fur.nativeData.subsongs[0];
    const b = dmf.nativeData.subsongs[0];
    expect(b.ordersLen).toBe(a.ordersLen);
    expect(b.patLen).toBe(a.patLen);
    expect(dmf.numChannels).toBe(fur.numChannels);
    for (const ch of [0, 3, fur.numChannels - 1]) {
      expect(b.orders[ch]).toEqual(a.orders[ch]);
      const pa = a.channels[ch].patterns.get(a.orders[ch][0]);
      const pb = b.channels[ch].patterns.get(b.orders[ch][0]);
      expect(pb?.rows.slice(0, 16).map((r) => [r.note, r.ins])).toEqual(pa?.rows.slice(0, 16).map((r) => [r.note, r.ins]));
    }
  });

  it('a .dmf export leaves a later .fur save byte-identical (saveFur resets version/isDMF)', async () => {
    await loadFurFileWasm(read('public/data/songs/furnace/genesis/Shovel_Knight_Title.fur'));
    const before = new Uint8Array(await saveFurFileWasm());
    await saveDmfFileWasm();
    const after = new Uint8Array(await saveFurFileWasm());
    expect(after.length).toBe(before.length);
    expect(Buffer.compare(Buffer.from(after), Buffer.from(before))).toBe(0);
  });

  it('a song with two unrelated systems is refused with saveDMF\'s message', async () => {
    const fur = await loadFurFileWasm(read('public/data/songs/furnace/misc/Dreamliner_FMTowns.fur'));
    expect(fur.chipIds.length).toBeGreaterThan(1);
    await expect(saveDmfFileWasm()).rejects.toThrow(/DefleMask export failed: .+/);
  });
});

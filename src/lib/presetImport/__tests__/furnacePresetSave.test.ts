/**
 * Furnace .dmp and .fui instrument files go through the shared preset import: Furnace's own instrumentFromFile (WASM)
 * reads the file, the instrument is saved as a user preset under its chip, survives a JSON save/load, and loads into
 * any Furnace instrument. The .dmp and .fui inputs are made from a real library fixture (distslap.tfi) by the same WASM.
 */
import { beforeAll, describe, expect, it, vi } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { installFurnaceFileOpsWasm, repoRoot } from '@lib/import/__tests__/furnaceFileOpsWasmHarness';
import { instrumentsFromFileWasm } from '@lib/import/wasm/FurnaceFileOps';
import { importPresetFiles, presetFormatFor } from '../index';
import { usePresetStore } from '@stores/usePresetStore';
import type { InstrumentConfig } from '@typedefs/instrument';

const fixture = (): ArrayBuffer => {
  const b = fs.readFileSync(path.join(repoRoot, 'src/lib/import/__tests__/fixtures/furnace-instruments/distslap.tfi'));
  return b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength) as ArrayBuffer;
};

describe('Furnace instrument files through the preset import', () => {
  let dmp: Uint8Array<ArrayBuffer>;
  let fui: Uint8Array<ArrayBuffer>;
  beforeAll(async () => {
    installFurnaceFileOpsWasm();
    const [ins] = await instrumentsFromFileWasm(fixture(), 'distslap.tfi');
    dmp = ins.dmp!.slice();
    fui = ins.fui.slice();
  });

  it.each([['distslap.dmp'], ['distslap.fui']])('%s is saved as an FM preset and comes back from a saved song', async (fileName) => {
    usePresetStore.setState({ userPresets: [] });
    const bytes = fileName.endsWith('.dmp') ? dmp : fui;
    const result = await importPresetFiles([new File([bytes], fileName)]);
    expect(result.errors).toEqual([]);
    expect(result.presets[0].name).toBe('distslap');
    expect(result.savedIds).toHaveLength(1);
    expect(usePresetStore.getState().userPresets.find((p) => p.id === result.savedIds[0])?.synthType).toBe('FurnaceOPN');

    const restored = JSON.parse(JSON.stringify(result.presets[0].config)) as InstrumentConfig;
    expect(restored.furnace?.operators.length).toBeGreaterThan(0);
    expect(restored.furnace).toEqual(result.presets[0].config?.furnace);
  });

  it('loads into a Furnace instrument of the editor that asked, and not into another synth', async () => {
    const update = vi.fn();
    const result = await importPresetFiles([new File([dmp], 'distslap.dmp')], { synthType: 'FurnaceOPN', instrumentId: 1, update, save: false });
    expect(result.errors).toEqual([]);
    expect(update).toHaveBeenCalledWith(expect.objectContaining({ name: 'distslap', furnace: result.presets[0].config?.furnace }));
    expect(presetFormatFor(fui, 'distslap.fui', 'DX7')).toBeUndefined();
  });
});

/**
 * Save as .fui / .dmp: an instrument edited in the store representation goes through the editor's INS2 encoder,
 * Furnace's own readInsData and putInsData2 / saveDMP (real fileops WASM) and the edit survives a reload.
 */
import { beforeAll, describe, expect, it } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { installFurnaceFileOpsWasm, repoRoot } from './furnaceFileOpsWasmHarness';
import { instrumentsFromFileWasm } from '../wasm/FurnaceFileOps';
import { FurnaceParser } from '../formats/FurnaceParser';
import { furnaceInstrumentFile } from '@lib/export/furnaceInstrumentFiles';
import { getDefaultFurnaceConfig } from '@engine/factories/furnaceDefaultConfig';
import type { SynthType } from '@typedefs/instrument';

const load = async (rel: string) => {
  const b = fs.readFileSync(path.join(repoRoot, 'src/lib/import/__tests__/fixtures/furnace-instruments', rel));
  const [ins] = await instrumentsFromFileWasm(b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength) as ArrayBuffer, path.basename(rel));
  return FurnaceParser.parse(ins.fui.slice().buffer);
};

describe('saving the edited Furnace instrument', () => {
  beforeAll(installFurnaceFileOpsWasm);

  it('.fui carries the edit and reloads', async () => {
    const { config } = await load('distslap.tfi');
    const edited = { ...config, algorithm: (config.algorithm + 1) & 7, operators: config.operators.map((o, i) => (i === 0 ? { ...o, tl: (o.tl + 7) & 127 } : o)) };
    const file = await furnaceInstrumentFile('Edited Slap', edited);
    expect(file.name).toBe('Edited Slap');
    const [back] = await instrumentsFromFileWasm(file.fui.slice().buffer, 'x.fui');
    const parsed = FurnaceParser.parse(back.fui.slice().buffer);
    expect(parsed.name).toBe('Edited Slap');
    expect(parsed.config.algorithm).toBe(edited.algorithm);
    expect(parsed.config.operators[0].tl).toBe(edited.operators[0].tl);
    expect(parsed.config.operators[1].tl).toBe(config.operators[1].tl);
  });

  it('.dmp carries the edit and reloads', async () => {
    const { config } = await load('distslap.tfi');
    const edited = { ...config, operators: config.operators.map((o, i) => (i === 2 ? { ...o, tl: (o.tl + 5) & 127 } : o)) };
    const file = await furnaceInstrumentFile('Edited Slap', edited);
    expect(file.dmp).not.toBeNull();
    const [back] = await instrumentsFromFileWasm(file.dmp!.slice().buffer, 'x.dmp');
    const parsed = FurnaceParser.parse(back.fui.slice().buffer);
    expect(parsed.config.operators[2].tl).toBe(edited.operators[2].tl);
  });
});

/** The instrument type in a .fui: magic "FINS", version u16, type u16. */
const typeOf = (fui: Uint8Array) => fui[6] | (fui[7] << 8);

describe('the instrument type in a saved .fui', () => {
  beforeAll(installFurnaceFileOpsWasm);

  it('is the type of the .fui that was loaded, for every type Furnace has', async () => {
    const source = new Uint8Array(fs.readFileSync(path.join(repoRoot, 'public/data/instruments/furnace/GB/GB_Lead.fui')));
    const changed: string[] = [];
    for (let type = 0; type <= 67; type++) {
      const bytes = source.slice();
      bytes[6] = type;
      bytes[7] = 0;
      const [loaded] = await instrumentsFromFileWasm(bytes.buffer, 'x.fui');
      const { name, config } = FurnaceParser.parse(loaded.fui.slice().buffer);
      const saved = typeOf((await furnaceInstrumentFile(name, config)).fui);
      if (typeOf(loaded.fui) !== type || saved !== type) changed.push(`${type} -> ${typeOf(loaded.fui)} -> ${saved}`);
    }
    expect(changed).toEqual([]);
  }, 30_000);

  it.each<[SynthType, number]>([
    ['FurnaceOPN', 1], ['FurnaceOPM', 33], ['FurnaceOPL', 14], ['FurnaceOPLL', 13], ['FurnaceOPZ', 19], ['FurnaceESFM', 55],
    ['FurnaceGB', 2], ['FurnaceNES', 34], ['FurnacePSG', 0], ['FurnacePCE', 5], ['FurnaceAY', 6], ['FurnaceC64', 3],
    ['FurnaceSCC', 18], ['FurnaceN163', 17], ['FurnaceVRC6', 12], ['FurnaceTIA', 8], ['FurnaceFDS', 15], ['FurnaceSNES', 29],
    ['FurnaceSAA', 9], ['FurnaceVIC', 10], ['FurnaceVERA', 24], ['FurnaceVB', 16], ['FurnaceAMIGA', 4],
  ])('of a new %s instrument is %i', async (synthType, type) => {
    expect(typeOf((await furnaceInstrumentFile('New', getDefaultFurnaceConfig(synthType)!, synthType)).fui)).toBe(type);
  });
});

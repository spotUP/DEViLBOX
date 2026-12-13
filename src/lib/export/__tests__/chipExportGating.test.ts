/**
 * The chip export panel offers only formats whose writer covers the song's chips
 * (ChipExportPanel: formatsForChipTypes(captureChipTypesOf(furnaceNative.chipIds)) before a capture).
 */
import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { parseFurnaceSong, convertFurnaceToDevilbox } from '../../import/formats/FurnaceSongParser';
import { formatsForChipTypes } from '../ChipExporter';
import { captureChipTypesOf } from '../dispatchRegCapture';
import { FurnaceChipType } from '../../../engine/chips/FurnaceChipEngine';
import { FurnaceDispatchPlatform } from '../../../engine/furnace-dispatch/platforms';

const songs = join(__dirname, '../../../../public/data/songs/furnace');

async function songChipIds(rel: string): Promise<number[]> {
  const buf = readFileSync(join(songs, rel));
  const module = await parseFurnaceSong(buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength));
  return convertFurnaceToDevilbox(module, 0).furnaceNative?.chipIds ?? [];
}

describe('chip export gating', () => {
  it('a POKEY song lists SAP, not NSF or ZSM', async () => {
    const ids = await songChipIds('misc/combat_vehicle_pokey.fur');
    expect(ids).toContain(FurnaceDispatchPlatform.POKEY);
    const f = formatsForChipTypes(captureChipTypesOf(ids));
    expect(f).toContain('sap');
    expect(f).not.toContain('nsf');
    expect(f).not.toContain('zsm');
    // VGMExporter has no POKEY writer (getVGMCommand returns null), so VGM would come out empty
    expect(f).not.toContain('vgm');
  });

  it('a 2A03 chip lists NSF and VGM, not SAP', () => {
    const f = formatsForChipTypes([FurnaceChipType.NES]);
    expect(f).toEqual(expect.arrayContaining(['nsf', 'vgm']));
    expect(f).not.toContain('sap');
  });

  it('a native 2A03 .fur lists no register-log format: its dispatch capture drops NES writes', async () => {
    const ids = await songChipIds('nes/Byte-Sized Bop.fur');
    expect(ids).toContain(FurnaceDispatchPlatform.NES);
    expect(formatsForChipTypes(captureChipTypesOf(ids))).toEqual([]);
  });
});

/**
 * Furnace loadFur (fur.cpp:664-803) gives an older song the compat-flag values of the Furnace
 * version that wrote it; a flag stored in the file overrides that only from the version that
 * introduced it. The parser must not leave such flags at false/0 (salvaged stash 2026-12-01-26).
 */
import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { inflateSync } from 'node:zlib';
import { parseFurnaceSong } from '../FurnaceSongParser';

function load(path: string): ArrayBuffer {
  let b = readFileSync(path);
  if (b[0] === 0x78) b = inflateSync(b);
  return b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength) as ArrayBuffer;
}

describe('Furnace old-version compat defaults', () => {
  it('Fusion.fur (v99) carries the pre-v99 version defaults Furnace applies', async () => {
    const f = (await parseFurnaceSong(load('public/data/songs/furnace/multichip/Fusion.fur'))).compatFlags;
    expect(f).toMatchObject({
      snNoLowPeriods: true, // v<108
      delayBehavior: 1, // v<110
      jumpTreatment: 1, // v<113
      disableSampleMacro: true, // v<117
      oldArpStrategy: true, // v<130
      brokenPortaLegato: true, // v<138, block 2 absent
      brokenFMOff: true, // v<155
      preNoteNoEffect: true, // v<168
      oldDPCM: true, // v<183
      oldAlwaysSetVolume: true, // v<191
      oldSampleOffset: true, // v<200
      arpSpeedGlobal: true, // v<255
      oldCenterRate: true, // v<256
      brokenOutVol2: false, // v<121
      resetArpPhaseOnNewNote: false, // v<184
      ceilVolumeScaling: false, // v<188
    });
  });
});

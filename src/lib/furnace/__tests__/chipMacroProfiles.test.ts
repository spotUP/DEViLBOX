/** The macro lists of the SNES and the SID3 offer what their chip core reads, with the range it keeps. */
import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { FurnaceMacroType as T } from '@/types/instrument/furnace';
import { chipMacroProfile, listedMacros, OPERATOR_MACRO_CODES, SID3_NOISE_ARPEGGIO, storeListedMacros } from '../chipMacroProfiles';

const SLOTS: Readonly<Record<string, number>> = {
  vol: T.VOL, arp: T.ARP, duty: T.DUTY, wave: T.WAVE, pitch: T.PITCH, ex1: T.EX1, ex2: T.EX2, ex3: T.EX3, alg: T.ALG, fb: T.FB, fms: T.FMS, ams: T.AMS,
  panL: T.PAN_L, panR: T.PAN_R, phaseReset: T.PHASE_RESET, ex4: T.EX4, ex5: T.EX5, ex6: T.EX6, ex7: T.EX7, ex8: T.EX8,
};
const slotsRead = (file: string): number[] => {
  const source = readFileSync(resolve(__dirname, '../../../..', file), 'utf8');
  return [...new Set([...source.matchAll(/\bstd\.(\w+)\.had/g)].map((m) => SLOTS[m[1]]))].sort((a, b) => a - b);
};

describe('the macro list of a chip', () => {
  it.each([
    ['FurnaceSNES', 'third-party/furnace-master/src/engine/platform/snes.cpp'],
    ['FurnaceSID3', 'third-party/furnace-master/src/engine/platform/sid3.cpp'],
    ['FurnaceMSM5232', 'third-party/furnace-master/src/engine/platform/msm5232.cpp'],
  ])('%s offers exactly the macros %s reads', (synthType, file) => {
    const profile = chipMacroProfile(synthType);
    const codes = Object.keys(profile?.labels ?? {}).map(Number).filter((c) => c < OPERATOR_MACRO_CODES).sort((a, b) => a - b);
    expect(codes).toEqual(slotsRead(file));
    for (const code of codes) expect(profile!.ranges[code], `macro ${code}`).toBeDefined();
  });

  it('keeps the SID3 noise arpeggio in the operator slot the chip reads, beside operator macros it does not name', () => {
    const profile = chipMacroProfile('FurnaceSID3');
    const step = (type: number, value: number) => ({ type, code: type, data: [value], loop: -1, release: -1, mode: 0 });
    const config = { macros: [step(T.VOL, 9)], opMacroArrays: [[], [], [step(1, 3)], []] };
    const stored = storeListedMacros(config, profile, [...config.macros, { ...step(SID3_NOISE_ARPEGGIO, 12), code: undefined }]);
    expect(stored).toEqual({ macros: config.macros, opMacroArrays: [[], [], [step(1, 3)], [step(0, 12)]] });
    expect(listedMacros({ ...config, ...stored }, profile).map((m) => m.code)).toEqual([T.VOL, SID3_NOISE_ARPEGGIO]);
    expect(storeListedMacros(config, chipMacroProfile('FurnaceSNES'), [])).toEqual({ macros: [] });
  });

  it('reaches the full volume, width and envelope of the chip', () => {
    const sid3 = chipMacroProfile('FurnaceSID3')?.ranges, snes = chipMacroProfile('FurnaceSNES')?.ranges;
    expect([T.VOL, T.DUTY, T.EX2, T.EX4, T.PAN_L].map((c) => sid3?.[c]?.max)).toEqual([255, 65535, 255, 255, 255]);
    expect([T.VOL, T.DUTY, T.EX1, T.EX2, T.PAN_L].map((c) => snes?.[c]?.max)).toEqual([127, 31, 31, 255, 127]);
  });
});

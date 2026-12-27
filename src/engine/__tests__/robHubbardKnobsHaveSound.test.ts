/**
 * Vibrato and wobble knobs of a Rob Hubbard instrument changed nothing: every instrument, new or imported, had an
 * empty vibrato table, and the import never read the record the player reads (robhubbard/rh_module.c in nuade).
 */
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { ROOT } from './workletHarness';
import { chainedHeapTransform, previewRender, rmsPerTick } from './keyboardPreviewHarness';
import { parseRobHubbardFile } from '@/lib/import/formats/RobHubbardParser';
import { serializeRobHubbardConfig } from '@/engine/robhubbard/RobHubbardSynth';
import { DEFAULT_ROB_HUBBARD } from '@/types/instrument';
import type { RobHubbardConfig } from '@/types/instrument';

const load = async (name: string) => {
  const file = new Uint8Array(readFileSync(resolve(ROOT, 'public/data/songs/rob-hubbard', name)));
  return { file, song: await parseRobHubbardFile(file.slice().buffer as ArrayBuffer, name) };
};
const render = (cfg: RobHubbardConfig) => previewRender('robhubbard', 'RobHubbard', serializeRobHubbardConfig(cfg), 60, 50, 100, chainedHeapTransform);
const WAVE = [0, 1, 2, 1, 0, -1, -2, -1, -124];

describe('Rob Hubbard: the vibrato and wobble controls are heard', () => {
  it('a new instrument changes with Depth Divisor, Start Index and, with an Upper Bound, Lower Bound', { timeout: 60000 }, async () => {
    const plain = await render(DEFAULT_ROB_HUBBARD);
    const vibrato = await render({ ...DEFAULT_ROB_HUBBARD, divider: 30 });
    expect(vibrato).not.toEqual(plain);
    expect(await render({ ...DEFAULT_ROB_HUBBARD, divider: 30, vibratoIdx: 2 })).not.toEqual(vibrato);
    const wobble = await render({ ...DEFAULT_ROB_HUBBARD, hiPos: 20 });
    expect(wobble).not.toEqual(plain);
    expect(await render({ ...DEFAULT_ROB_HUBBARD, hiPos: 20, loPos: 10 })).not.toEqual(wobble);
  });

  it('the wave instruments of a song come in with the settings of their record', async () => {
    const budokan = (await load('budokan.rh')).song.instruments.map((i) => i.robHubbard!);
    expect(budokan[13]).toMatchObject({ sampleVolume: 30, divider: 50, vibratoIdx: 0, hiPos: 0, sampleLen: 32, loopOffset: 0 });
    expect(budokan[15]).toMatchObject({ sampleVolume: 40, divider: 80, hiPos: 15, loPos: 8, sampleLen: 16 });
    expect(budokan[13].vibTable.slice(0, 9)).toEqual(WAVE);
    // a sample's volume is in its record too, not in the frequency word before its data
    expect(budokan.slice(0, 4).map((i) => i.sampleVolume)).toEqual([63, 62, 62, 35]);
    const skate = (await load('skateordie.rh')).song.instruments.map((i) => i.robHubbard!);
    expect(skate[13]).toMatchObject({ sampleVolume: 40, divider: 120, vibratoIdx: 9, hiPos: 29, loPos: 16 });
    expect(skate[13].vibTable.at(-1)).toBe(-124);
    expect(skate[13].vibTable.length).toBeGreaterThan(10);
  });

  it('a wave instrument of silence sounds, because the wobble draws its wave', { timeout: 60000 }, async () => {
    const wave = (await load('budokan.rh')).song.instruments[15].robHubbard!;
    const levels = rmsPerTick(await render(wave), 50);
    expect(Math.max(...levels.slice(25))).toBeGreaterThan(0.005);
  });

  it('the running player is told where: the record and the waves of the module', async () => {
    const { file, song } = await load('budokan.rh');
    const { instrumentRecord, vibratoWaves, vibratoWavesEnd } = song.instruments[13].uadeChipRam!.sections;
    expect((file[instrumentRecord + 0x10] << 8) | file[instrumentRecord + 0x11]).toBe(50);
    expect(Array.from(file.subarray(vibratoWaves, vibratoWaves + 9), (b) => (b << 24) >> 24)).toEqual(WAVE);
    expect(file[vibratoWavesEnd - 1]).toBe(0x84);
  });
});

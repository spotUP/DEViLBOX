/**
 * ADSR and LFO macros of a SNES song reach the Terrific Audio Driver. Their data list holds parameters (bottom, top,
 * rates), and the export played that list as macro steps: an LFO vibrato became a few wrong pitch jumps.
 * envelopeMacroRows.json holds the output of Furnace's own DivMacroStruct::doMacro (macroInt.cpp), one value per tick,
 * null where the macro put out nothing.
 */
import { describe, expect, it } from 'vitest';
import { readFileSync } from 'fs';
import { resolve } from 'path';
import { parseFurnaceSong, toSequencerSamples, buildFurnaceNativeData } from '@/lib/import/formats/FurnaceSongParser';
import { macroValuesFromPre245 } from '@/lib/furnace/macroUnits';
import { buildTadProject, tadInstrumentFromFurnace } from '../tadProjectBuilder';
import type { CreateTadCompiler } from '../tadCompilerWasm';
import { runMacro } from '../tadSongWriter';
import rows from './envelopeMacroRows.json';

describe('ADSR and LFO macros in the SNES export', () => {
  it.each(rows.map((r) => [`${r.open & 2 ? 'ADSR' : `LFO shape ${r.d[12] & 3}`}, release ${r.rel}`, r] as const))('%s runs as in Furnace', (_, r) => {
    const had: boolean[] = [];
    const out = runMacro(r, r.d, r.out.length, r.rel < 0 ? Infinity : r.rel, had);
    expect(out.map((v, i) => (had[i] ? v : null))).toEqual(r.out);
  });

  it('a coarser update holds each value', () => {
    const lfo = { open: 4, speed: 1 }, d = [0, 100, 0, 0, 0, 0, 0, 0, 0, 0, 0, 4000, 0, 0, 0, 0];
    const fine = runMacro(lfo, d, 16, Infinity);
    expect(new Set(fine).size).toBeGreaterThan(4);
    expect(runMacro({ ...lfo, every: 4 }, d, 16, Infinity)).toEqual(fine.map((_, i) => fine[i - (i % 4)]));
  });

  it('64kb.fur: the panning LFOs go into the song and it still fits the Audio-RAM', async () => {
    const buf = readFileSync(resolve(__dirname, '../../../../../public/data/songs/furnace/snes/64kb.fur'));
    const module = await parseFurnaceSong(buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength));
    const instruments = module.instruments.map((i) => tadInstrumentFromFurnace(i.name, {
      ...i, macros: i.macros.map((m) => ({ ...m, data: module.version < 245 ? macroValuesFromPre245(m.data, m.type) : m.data, open: m.type & 15 })),
    }));
    // @ts-expect-error generated JS module
    const { default: create } = await import('../../../../../public/tad/tad-compiler.js');
    const r = await buildTadProject([{ title: '64kb', native: buildFurnaceNativeData(module), instruments, samples: toSequencerSamples(module), wavetables: module.wavetables }], create as CreateTadCompiler, (f) => resolve('public/tad', f));
    expect(r.ok, r.warnings.join('\n')).toBe(true);
    expect(r.warnings.join('\n')).toContain('ADSR and LFO macros update every 4 ticks');
    expect(r.ram!.songs[0].bytes).toBeGreaterThan(5000); // 4542 bytes with the parameters read as steps
  }, 240_000);
});

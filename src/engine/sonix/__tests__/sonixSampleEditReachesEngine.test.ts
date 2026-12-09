/**
 * A Sampler edit in a Sonix/SMUS song must reach the Sonix WASM: the engine plays the `.ss`
 * sidecar bytes it is handed at load (SonixEngine.loadTune applies the store edits to WASM_ENGINES Sonix getLoadArgs'
 * sidecars), not the store sample.
 * Before the fix getLoadArgs passed song.sonixSidecarFiles untouched, so the edit was lost.
 *
 * Fixture: public/data/songs/iff-smus/Ken Holland/Instruments/Saxophone.ss (octaves 3..7).
 */
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'fs';
import { join } from 'path';
import type { TrackerSong } from '@/engine/TrackerReplayer';
import { WASM_ENGINES } from '@engine/replayer/wasmEngineRegistry';
import { withStoreEdits } from '@engine/sonix/SonixEngine';
import { parseSonixSampleFile, sonixSampledVolume64, readSonixSampledParams } from '@lib/import/formats/IffSmusParser';
import { createSamplerInstrument } from '@lib/import/formats/AmigaUtils';

const SS = 'public/data/songs/iff-smus/Ken Holland/Instruments/Saxophone.ss';
const bytes = new Uint8Array(readFileSync(join(process.cwd(), SS)));
const sidecars = [{ path: 'sonix/Instruments/Saxophone.ss', data: bytes.slice().buffer as ArrayBuffer }];
const sonix = WASM_ENGINES.find((d) => d.key === 'Sonix')!;
/** The sidecars SonixEngine.loadTune posts to the WASM for the descriptor's load args. */
const engineSidecars = (song: Partial<TrackerSong>) => {
  const [sc, , insts] = sonix.getLoadArgs!(song as TrackerSong);
  return withStoreEdits(sc, insts);
};
const loadedSs = (song: Partial<TrackerSong>) => new Uint8Array(engineSidecars(song)[0].data);

describe('Sonix sample edit reaches the WASM load', () => {
  const parsed = parseSonixSampleFile(bytes)!;

  it('an unedited sample loads the original .ss bytes', () => {
    const inst = createSamplerInstrument(1, 'Saxophone', parsed.pcm, 64, parsed.sampleRate, parsed.loopStart, parsed.loopEnd);
    expect(Array.from(loadedSs({ sonixSidecarFiles: sidecars, instruments: [inst] }))).toEqual(Array.from(bytes));
  });

  it('an edited sample is written into every octave of the .ss the engine loads', () => {
    const edited = parsed.pcm.slice();
    edited.fill(0x40, 0, 64); // a loud block at the start
    const inst = createSamplerInstrument(1, 'Saxophone', edited, 64, parsed.sampleRate, parsed.loopStart, parsed.loopEnd);
    const out = loadedSs({ sonixSidecarFiles: sidecars, instruments: [inst] });
    expect(Array.from(out)).not.toEqual(Array.from(bytes));
    const reparsed = parseSonixSampleFile(out)!;
    expect(Array.from(reparsed.pcm)).toEqual(Array.from(edited)); // shown octave carries the edit
    expect(reparsed.loopStart).toBe(parsed.loopStart);
    expect(out[0x3E]).toBe(0x40); // lowest octave (3) is rebuilt from the edit too
  });

  it('a volume edit is written into the SampledSound .instr (0x68), an unedited one keeps its bytes', () => {
    const instr = new Uint8Array(readFileSync(join(process.cwd(), SS.replace(/\.ss$/, '.instr'))));
    const sc = [{ path: 'sonix/Instruments/Saxophone.instr', data: instr.slice().buffer as ArrayBuffer }];
    const load = (vol64: number) => new Uint8Array(engineSidecars({ sonixSidecarFiles: sc, instruments: [
      createSamplerInstrument(1, 'Saxophone', parsed.pcm, vol64, parsed.sampleRate, parsed.loopStart, parsed.loopEnd),
    ] })[0].data);
    expect(Array.from(load(sonixSampledVolume64(instr)))).toEqual(Array.from(instr));
    const half = load(32); // -6 dB
    expect([half[0x68], half[0x69], sonixSampledVolume64(half)]).toEqual([0, 128, (128 * 64) / 255]);
  });

  it('envelope and base period edits are written into the SampledSound .instr, unedited values keep its bytes', () => {
    const instr = new Uint8Array(readFileSync(join(process.cwd(), SS.replace(/\.ss$/, '.instr'))));
    const sc = [{ path: 'sonix/Instruments/Saxophone.instr', data: instr.slice().buffer as ArrayBuffer }];
    const orig = readSonixSampledParams(instr)!;
    expect(orig.egLevels).toHaveLength(4);
    const load = (sonixSampled: typeof orig) => {
      const inst = createSamplerInstrument(1, 'Saxophone', parsed.pcm, sonixSampledVolume64(instr), parsed.sampleRate, parsed.loopStart, parsed.loopEnd);
      inst.parameters = { ...inst.parameters, sonixSampled };
      return new Uint8Array(engineSidecars({ sonixSidecarFiles: sc, instruments: [inst] })[0].data);
    };
    expect(Array.from(load(orig))).toEqual(Array.from(instr));
    const edited = { basePeriod: 300, egLevels: [255, 200, 100, 0], egRates: [0x10, 0x20, 0x30, 0x40] };
    const out = load(edited);
    expect(readSonixSampledParams(out)).toEqual(edited);
    expect(out[0x23]).toBe(instr[0x23]); // period fraction byte kept
    expect(Array.from(out.slice(0x7A))).toEqual(Array.from(instr.slice(0x7A)));
  });
});

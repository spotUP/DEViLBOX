/**
 * A Sonix / IFF SMUS instrument edit made while the song plays reaches the playing engine through the
 * 'engine-swap' route (engineModuleSwap.ts): SonixEngine.swapModule gets the unedited SMUS bytes plus the
 * store's instruments (WASM_ENGINES Sonix getLoadArgs) and writes their edits into the sidecars, so no Stop/Play is needed.
 *
 * Fixture: public/data/songs/iff-smus/Ken Holland/Instruments/Saxophone.instr (SampledSound volume at 0x68).
 */
import { describe, it, expect, vi } from 'vitest';
import { readFileSync } from 'fs';
import { join } from 'path';
import type { TrackerSong } from '@/engine/TrackerReplayer';

const swapModule = vi.fn();
vi.mock('@/engine/sonix/SonixEngine', () => ({
  SonixEngine: { hasInstance: () => true, getInstance: () => ({ swapModule }) },
}));
vi.mock('@engine/replayer/editedModuleForPlay', () => ({ editedModuleForPlay: async () => null }));

describe('Sonix: an instrument edit is swapped into the playing engine', () => {
  it('SonixEngine has swapModule', async () => {
    const real = await vi.importActual<typeof import('@/engine/sonix/SonixEngine')>('@/engine/sonix/SonixEngine');
    expect(typeof real.SonixEngine.prototype.swapModule).toBe('function');
  });

  it('swapModule receives the song bytes and the rebuilt .instr sidecar', async () => {
    const { WASM_ENGINES } = await import('@engine/replayer/wasmEngineRegistry');
    const { applyEditedModuleToEngine } = await import('@engine/replayer/engineModuleSwap');
    const { parseSonixSampleFile } = await import('@lib/import/formats/IffSmusParser');
    const { createSamplerInstrument } = await import('@lib/import/formats/AmigaUtils');
    const base = join(process.cwd(), 'public/data/songs/iff-smus/Ken Holland/Instruments/Saxophone');
    const instr = new Uint8Array(readFileSync(`${base}.instr`));
    const parsed = parseSonixSampleFile(new Uint8Array(readFileSync(`${base}.ss`)))!;
    const smus = new Uint8Array([0x46, 0x4f, 0x52, 0x4d]);
    const song = {
      sonixFileData: smus.buffer,
      sonixSidecarFiles: [{ path: 'sonix/Instruments/Saxophone.instr', data: instr.slice().buffer as ArrayBuffer }],
      instruments: [createSamplerInstrument(1, 'Saxophone', parsed.pcm, 32, parsed.sampleRate, parsed.loopStart, parsed.loopEnd)],
    } as unknown as TrackerSong;

    const desc = WASM_ENGINES.find((d) => d.key === 'Sonix')!;
    expect(await applyEditedModuleToEngine(song, desc, smus.buffer)).toBe(true);
    expect(swapModule).toHaveBeenCalledTimes(1);
    const [module, raw, songPath, insts] = swapModule.mock.calls[0] as [ArrayBuffer, Array<{ path: string; data: ArrayBuffer }>, string, TrackerSong['instruments']];
    const { withStoreEdits } = await vi.importActual<typeof import('@/engine/sonix/SonixEngine')>('@/engine/sonix/SonixEngine');
    const sidecars = withStoreEdits(raw, insts); // what swapModule posts to the WASM
    expect(Array.from(new Uint8Array(module))).toEqual(Array.from(smus));
    expect(songPath).toBe('sonix/song');
    const sent = new Uint8Array(sidecars[0].data);
    expect(sidecars[0].path).toBe('sonix/Instruments/Saxophone.instr');
    expect([sent[0x68], sent[0x69]]).toEqual([0, 128]); // volume 32/64 written into the sidecar, not the loaded bytes
  });
});

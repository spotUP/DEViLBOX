/**
 * Owner, 2026-12-16: drax.ml at Position 3, Play Song -> "MusicLine could not start this song: instance.seekFrames is
 * not a function". GRID_FRAME_SEEK's startAt calls instance.seekFrames, which lived on WASMChannelOutputsEngine only;
 * MusicLine and MusicMaker extend WASMSingletonBase directly. gridFrameSeekStartsAtThePosition mocks the engine, so
 * this checks the real engine classes: every descriptor on the grid seek resolves to a class whose instances have it.
 */
import { describe, it, expect } from 'vitest';

describe('engines on GRID_FRAME_SEEK', () => {
  it('every opted-in descriptor resolves to an engine class with seekFrames', async () => {
    const { WASM_ENGINES } = await import('@/engine/replayer/wasmEngineRegistry');
    const opted = WASM_ENGINES.filter((d) => d.startFrames === 'grid' && d.startAt);
    expect(opted.map((d) => d.key)).toEqual(expect.arrayContaining(['MusicLine', 'MusicMaker']));
    const missing: string[] = [];
    for (const desc of opted) {
      const cls = desc.staticRef ?? (desc.dynamicResolver ? await desc.dynamicResolver() : null);
      expect(cls, desc.key).toBeTruthy();
      const proto = (cls as unknown as { prototype: Record<string, unknown> }).prototype;
      if (typeof proto.seekFrames !== 'function') missing.push(desc.key);
    }
    expect(missing).toEqual([]);
  }, 60000);
});

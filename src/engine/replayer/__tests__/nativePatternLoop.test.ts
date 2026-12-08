/**
 * Play Pattern on registry WASM replayers: the FC and MusicLine descriptors forward the Play Pattern range (or null
 * to clear it) to the engine instance, which posts it to the worklet's in-replayer loop.
 */
import { describe, it, expect, vi } from 'vitest';
import { WASM_ENGINES } from '../wasmEngineRegistry';
import type { WASMSingletonEngine } from '../wasmEngineRegistry';
import type { TrackerSong } from '@engine/TrackerReplayer';

describe('NativeEngineDescriptor.setPatternLoop', () => {
  it.each(['MusicLine', 'FutureComposerReplayer'])('%s forwards a range, then null', (key) => {
    const desc = WASM_ENGINES.find((d) => d.key === key);
    expect(desc?.setPatternLoop).toBeTypeOf('function');
    const instance = { setPatternLoop: vi.fn() };
    desc!.setPatternLoop!(instance as unknown as WASMSingletonEngine, { start: 3, end: 5 });
    desc!.setPatternLoop!(instance as unknown as WASMSingletonEngine, null);
    expect(instance.setPatternLoop.mock.calls).toEqual([[{ start: 3, end: 5 }], [null]]);
  });

  it('Nuade forwards a range with the song (to resolve output frames), then null', () => {
    const desc = WASM_ENGINES.find((d) => d.key === 'Nuade');
    expect(desc?.setPatternLoop).toBeTypeOf('function');
    const instance = { setPatternLoop: vi.fn() };
    const song = { name: 'x' } as unknown as TrackerSong;
    desc!.setPatternLoop!(instance as unknown as WASMSingletonEngine, { start: 3, end: 5 }, song);
    desc!.setPatternLoop!(instance as unknown as WASMSingletonEngine, null);
    expect(instance.setPatternLoop.mock.calls).toEqual([[{ start: 3, end: 5 }, song], [null, undefined]]);
  });
});

/**
 * A MusicLine song starts: the bytes the native start path hands the engine reach the worklet whole.
 *
 * startNativeEngines loads every registry engine with engineLoadArgs' `data`, an owned ArrayBuffer (N12i). MusicLine's
 * loadSong read it as a Uint8Array (`data.buffer.slice(...)`), so every play threw "Cannot read properties of undefined
 * (reading 'slice')" and the toast said "MusicLine could not start this song".
 */
import { describe, it, expect, vi } from 'vitest';
import { readFileSync } from 'fs';
import { resolve } from 'path';
import type { TrackerSong } from '@/engine/TrackerReplayer';
import type { MusicLineEngine as MusicLineEngineType } from '../MusicLineEngine';

vi.mock('@/engine/replayer/editedModuleForPlay', () => ({ editedModuleForPlay: async () => null }));

const SONG = resolve(__dirname, '../../../../public/data/songs/musicline-editor/drax.ml');

describe('a MusicLine song starts', () => {
  it('loads the bytes the start path hands loadSong into the worklet', async () => {
    const file = new Uint8Array(readFileSync(SONG));
    const song = { name: 'drax', format: 'ML', musiclineFileData: file } as unknown as TrackerSong;

    const { engineLoadArgs } = await import('@/engine/replayer/NativeEngineRouting');
    const { WASM_ENGINES } = await import('@/engine/replayer/wasmEngineRegistry');
    const { MusicLineEngine } = await import('../MusicLineEngine');
    const desc = WASM_ENGINES.find((d) => d.key === 'MusicLine')!;
    expect(desc.loadMethod).toBe('loadSong');

    const posted: ArrayBuffer[] = [];
    // The real engine's loadSong on a stand-in worklet port that answers the load like the worklet does.
    const engine = Object.create(MusicLineEngine.prototype) as MusicLineEngineType;
    const fields = engine as unknown as Record<string, unknown>;
    fields._initPromise = Promise.resolve();
    fields._loadChain = Promise.resolve();
    fields.workletNode = {
      port: {
        postMessage(msg: { type: string; buffer: ArrayBuffer }) {
          posted.push(msg.buffer);
          (fields._resolveLoad as (info: { title: string; author: string; subsongs: number }) => void)({ title: '', author: '', subsongs: 1 });
        },
      },
    };

    const { data } = await engineLoadArgs(song, desc, false);
    await engine.loadSong(data);

    expect(posted).toHaveLength(1);
    expect(Object.prototype.toString.call(posted[0])).toBe('[object ArrayBuffer]');
    expect(new Uint8Array(posted[0]!)).toEqual(file);
  }, 60_000);

  it('posts play only after every pending load is acknowledged (first Play after a song load)', async () => {
    const { MusicLineEngine } = await import('../MusicLineEngine');
    const engine = Object.create(MusicLineEngine.prototype) as MusicLineEngineType;
    const fields = engine as unknown as Record<string, unknown>;
    fields._initPromise = Promise.resolve();
    fields._loadChain = Promise.resolve();
    fields._transportGen = 0;
    const sent: string[] = [];
    fields.workletNode = { port: { postMessage(msg: { type: string }) { sent.push(msg.type); } } };
    const ack = () => {
      sent.push('loaded');
      (fields._resolveLoad as (info: { title: string; author: string; subsongs: number }) => void)({ title: '', author: '', subsongs: 1 });
    };
    const flush = () => new Promise((r) => setTimeout(r, 0));

    // The replayer's pre-init load and the native start's load overlap; Play comes right after the second.
    const preInit = engine.loadSong(new Uint8Array(8));
    const start = engine.loadSong(new Uint8Array(8));
    engine.play();
    await flush();
    expect(sent).toEqual(['load']);        // the second load waits for the first ack, play for both
    ack(); await preInit; await flush();
    expect(sent).toEqual(['load', 'loaded', 'load']);
    ack(); await start; await flush();
    expect(sent).toEqual(['load', 'loaded', 'load', 'loaded', 'play']);

    // A stop before the pending load lands cancels the queued play.
    sent.length = 0;
    const again = engine.loadSong(new Uint8Array(8));
    engine.play();
    engine.stop();
    await flush(); ack(); await again; await flush();
    expect(sent).toEqual(['stop', 'load', 'loaded']);   // no 'play'
  });
});

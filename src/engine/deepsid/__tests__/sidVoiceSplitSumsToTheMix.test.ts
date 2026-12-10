/**
 * Live channel isolation for C64 SID (websid): each voice leaves the main mix
 * on its own output (ISO-5, thoughts/spot/channel-isolation-audit.md sec 3).
 *
 * The live path reads WebSID's per-voice stems (emu_enable_stems) beside the
 * mix in the same emulation pass, queues them per emulator chunk
 * (SidStemFifo) and routes them in public/deepsid/SIDVoiceRouter.worklet.js:
 * main = mix minus the isolated voices, slot = the slot's voices.
 * This proves, on a real tune, that the per-voice stems sum to the mix (so the
 * main mix with a voice taken out is the other voices), and that the queue
 * hands each ScriptProcessor buffer exactly the stem frames of its mix frames.
 * Known limit: Galway's Wizball (public/data/songs/sid/galway-wizball.sid)
 * splits at only -23 dB, as its volume-register output is in no voice stem.
 */
import 'fake-indexeddb/auto';
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { installInProcessDJRenderWorker } from '@/test/audio/inProcessDJRenderWorker';
import { installRealWebAudio, resolveWorkletsFromPublic, servePublicToFetch } from '@/test/audio/realWebAudio';
import { decodeStemsFlac } from '@/engine/dj/channelStemCodec';
import type { ChannelScopeTrack } from '@/engine/dj/channelScopeTrack';
import { SidStemFifo } from '../sidStemFifo';

type Route = (input: Float32Array[], voices: number, slotMasks: number[], outputs: Float32Array[][], n: number) => void;

function loadRouter(): Route {
  const code = readFileSync(join(process.cwd(), 'public/deepsid/SIDVoiceRouter.worklet.js'), 'utf8');
  new Function(code)();
  return (globalThis as unknown as { sidVoiceRoute: Route }).sidVoiceRoute;
}

interface Rendered { left: Float32Array; channelScopes?: ChannelScopeTrack }

function render(path: string, seconds: number): Promise<Rendered> {
  const b = readFileSync(join(process.cwd(), path));
  const w = new Worker(new URL('@/workers/dj-render.worker.ts', import.meta.url));
  return new Promise((resolve, reject) => {
    w.onmessage = (e: MessageEvent) => {
      if (e.data.type === 'renderComplete') resolve(e.data);
      if (e.data.type === 'renderError') reject(new Error(e.data.error));
    };
    w.postMessage({ type: 'render', id: path, fileBuffer: b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength), filename: path.split('/').pop(), subsong: 0, maxSeconds: seconds, stems: true });
  });
}

const db = (err: number, sig: number) => 10 * Math.log10(err / sig);

describe('SID voice split: the isolated voice leaves the main mix, the rest stays', () => {
  let restore: () => void = () => {};
  beforeAll(async () => {
    installRealWebAudio(); resolveWorkletsFromPublic(); servePublicToFetch();
    await (await import('@/lib/export/audioEncoders')).encodeFlac([new Float32Array(16)], 44100);
    restore = installInProcessDJRenderWorker();
  });
  afterAll(() => restore());

  it('Tyne (JCH, CheeseCutter 2): main with voice 1 isolated is voices 2 + 3, slot 1 is voice 1, both within -40 dB', async () => {
    const r = await render('public/data/songs/sid/jch-tyne-cheesecutter2.sid', 10);
    const stems = await decodeStemsFlac(r.channelScopes?.flacStems ?? []);
    const gains = r.channelScopes?.stemGains ?? [];
    expect(stems.length).toBe(3);
    const n = r.left.length;
    const voice = (k: number) => Float32Array.from({ length: n }, (_, i) => (stems[k]?.[0][i] ?? 0) * gains[k][0]);
    const v = [voice(0), voice(1), voice(2)];
    const input = [r.left, r.left, v[0], v[0], v[1], v[1], v[2], v[2]];
    const outputs = Array.from({ length: 5 }, () => [new Float32Array(n), new Float32Array(n)]);
    loadRouter()(input, 3, [0b001, 0, 0, 0], outputs, n);

    let errMain = 0, errSlot = 0, sig = 0;
    for (let i = 0; i < n; i++) {
      errMain += (outputs[0][0][i] - (v[1][i] + v[2][i])) ** 2;
      errSlot += (outputs[1][0][i] - v[0][i]) ** 2;
      sig += r.left[i] ** 2;
    }
    expect(sig).toBeGreaterThan(0);
    expect(db(errMain, sig)).toBeLessThan(-40);
    expect(errSlot).toBe(0);
    expect(outputs[2][0].every((x) => x === 0)).toBe(true);
  }, 300_000);

  it('the stem queue hands each buffer the stem frames of its mix frames (882-frame chunks, 1024-frame buffers)', () => {
    const fifo = new SidStemFifo(2);
    const out = [new Float32Array(1024), new Float32Array(1024)];
    let produced = 0, pending = 0, played = 0;
    for (let b = 0; b < 40; b++) {
      while (pending < 1024) {
        const at = produced;
        fifo.push(882, (ch, i) => (at + i) * (ch ? -1 : 1));
        produced += 882; pending += 882;
      }
      pending -= 1024;
      fifo.take(out, 1024, pending);
      for (let i = 0; i < 1024; i++) {
        expect(out[0][i]).toBe(played + i);
        expect(out[1][i]).toBe(-(played + i));
      }
      played += 1024;
    }
  });
});

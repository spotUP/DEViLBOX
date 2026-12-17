/**
 * VibeCore's host side of vibe_host_request and the media ops (public/vibe/vibeCore.js): the request routing, the
 * "files" media source (sources, list, stat, read) and the IN 1 / IN 2 ring, on a core with plain memory and no firmware.
 * Design: thoughts/shared/research/vibe-host-request-design-2026-12-17.md.
 */
import { describe, it, expect } from 'vitest';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

interface Core {
  x: { memory: WebAssembly.Memory };
  media: Map<string, Uint8Array>; mediaAsked: boolean; inputOn: boolean; onRequest: (w: number | string) => void;
  event: (...a: number[]) => void; ioPtr: number; outRate: number; inL: Float32Array; inR: Float32Array; inW: number; inPos: number;
  request(what: number): void; addMedia(name: string, bytes: Uint8Array): void;
  mediaOp(op: number, path: string, dp: number, len: number): number;
  feedInput(a: Float32Array, b: Float32Array | undefined, n: number): void; fillInput(frames: number): void;
}
const root = resolve(__dirname, '../../../..');
const load = async () => (await import(/* @vite-ignore */ pathToFileURL(resolve(root, 'public/vibe/vibeCore.js')).href)) as {
  VibeCore: { prototype: object }; VIBE_EV_MEDIA: number;
};

async function fakeCore() {
  const mod = await load();
  const requests: (number | string)[] = [], events: number[][] = [];
  const core = Object.assign(Object.create(mod.VibeCore.prototype) as Core, {
    x: { memory: new WebAssembly.Memory({ initial: 2 }) }, media: new Map(), mediaAsked: false, inputOn: false,
    onRequest: (w: number | string) => requests.push(w), event: (...a: number[]) => events.push(a),
    ioPtr: 4096, outRate: 48000, inL: new Float32Array(16384), inR: new Float32Array(16384), inW: 0, inPos: 0,
  });
  const text = (dp: number, n: number) => new TextDecoder().decode(new Uint8Array(core.x.memory.buffer, dp, n));
  return { core, requests, events, text, mod };
}

describe('vibe_host_request and media ops', () => {
  it('AUDIO_INPUT turns IN 1 / IN 2 on and reaches onRequest', async () => {
    const { core, requests } = await fakeCore();
    core.request(2);
    expect(core.inputOn).toBe(true);
    expect(requests).toEqual([2]);
  });

  it('serves loaded files in the "files" source', async () => {
    const { core, requests, events, text, mod } = await fakeCore();
    const dp = 1024;
    let n = core.mediaOp(6, '', dp, 256);
    expect(text(dp, n)).toBe('files\t\tLoaded files\n');
    expect(requests).toEqual(['media']);
    core.addMedia('a/b.wav', new Uint8Array([1, 2, 3, 4, 5]));
    expect(events).toEqual([[mod.VIBE_EV_MEDIA, 0, 1, 1]]);
    new DataView(core.x.memory.buffer).setUint32(dp, 0, true);
    n = core.mediaOp(7, 'files', dp, 256);
    expect(text(dp, n)).toBe('f\t5\ta_b.wav\n');
    expect(core.mediaOp(8, 'files', dp, 16)).toBe(2);
    expect(core.mediaOp(8, 'files/a_b.wav', dp, 16)).toBe(1);
    expect(new DataView(core.x.memory.buffer).getBigUint64(dp, true)).toBe(5n);
    new DataView(core.x.memory.buffer).setBigUint64(dp, 3n, true);
    expect(core.mediaOp(9, 'files/a_b.wav', dp, 64)).toBe(2);
    expect([...new Uint8Array(core.x.memory.buffer, dp, 2)]).toEqual([4, 5]);
    expect(core.mediaOp(9, 'files/none.wav', dp, 64)).toBe(-1);
    expect(core.mediaOp(15, '', dp, 1)).toBe(1);
    expect(requests).toEqual(['media', 'media-add']);
    expect(core.mediaOp(10, 'files/x', dp, 0)).toBe(-1);
  });

  it('input ring fills io.in and io.in2 behind the writes', async () => {
    const { core } = await fakeCore();
    const a = new Float32Array(1024).map((_, i) => i), b = new Float32Array(1024).map((_, i) => -i);
    core.feedInput(a, b, 1024);
    core.inPos = 5000; // read ahead of the writes: resets to IN_LAG (384) behind
    core.fillInput(128);
    const io = new Float32Array(core.x.memory.buffer, core.ioPtr, 1024);
    expect(io[0]).toBe(1024 - 384);
    expect(io[127]).toBe(1024 - 384 + 127);
    expect(io[768]).toBe(-(1024 - 384));
  });
});

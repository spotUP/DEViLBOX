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
  midi(b0: number, b1?: number, b2?: number): void; transport(playing: boolean, bpm: number, fromTop?: boolean): void;
  fillTransport(frames: number): void;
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

describe('MIDI into the firmware (every message type, as on the hub page)', () => {
  const MIDI = 5, TRANSPORT = 8, PLAY = 0, TEMPO = 1, TABLE = 8192;
  async function midiCore() {
    const f = await fakeCore();
    Object.assign(f.core, {
      tr: { playing: false, bpm: 0, beat: 0, clockAt: -1, clockBpm: 0, ticks: 0 }, frames: 0,
      x: { memory: f.core.x.memory, vibe_wasm_transport: () => TABLE },
    });
    return f;
  }

  it('aftertouch (poly, channel) and program change reach vibe_wasm_event as VIBE_EV_MIDI', async () => {
    const { core, events } = await midiCore();
    core.midi(0xA3, 60, 90); core.midi(0xD3, 77); core.midi(0xC3, 5);
    expect(events).toEqual([
      [MIDI, 0, 1, 0, 0xA3 | 60 << 8 | 90 << 16],
      [MIDI, 0, 1, 0, 0xD3 | 77 << 8],
      [MIDI, 0, 1, 0, 0xC3 | 5 << 8],
    ]);
  });

  it('clock, START, STOP, CONTINUE drive VIBE_EV_TRANSPORT and the vibe_wasm_transport table', async () => {
    const { core, events } = await midiCore();
    const dv = () => new DataView(core.x.memory.buffer);
    core.midi(0xFA);
    expect(events).toEqual([[TRANSPORT, PLAY, 1]]);
    // 24 clocks per beat, 1000 frames apart at 48 kHz = 120 BPM; tempo goes in after one beat of clocks
    for (let i = 0; i < 24; i++) { core.midi(0xF8); core.fillTransport(1000); }
    expect(events[1]).toEqual([TRANSPORT, TEMPO, 1, 120]);
    expect(dv().getInt32(TABLE, true)).toBe(1);
    expect(dv().getInt32(TABLE + 4, true)).toBe(1);
    expect(dv().getFloat32(TABLE + 8, true)).toBe(120);
    core.midi(0xFC);
    expect(events[2]).toEqual([TRANSPORT, PLAY, 0]);
    core.midi(0xFB);
    expect(events[3]).toEqual([TRANSPORT, PLAY, 1]);
    // no clock for more than a second: the firmware gets its own tempo back
    core.fillTransport(48001); core.fillTransport(1);
    expect(events.slice(4)).toEqual([[TRANSPORT, TEMPO, 1, 0], [TRANSPORT, PLAY, 0]]);
    expect(dv().getInt32(TABLE, true)).toBe(0);
  });

  it('the tracker transport sends tempo before play, and stop hands the tempo back', async () => {
    const { core, events } = await midiCore();
    core.transport(true, 125, true); core.transport(true, 125); core.transport(false, 0);
    expect(events).toEqual([[TRANSPORT, TEMPO, 1, 125], [TRANSPORT, PLAY, 1], [TRANSPORT, TEMPO, 1, 0], [TRANSPORT, PLAY, 0]]);
  });

  it('armPlay presses Play once, 1024 frames after the first transport start, never on stop or later starts', async () => {
    const BUTTON = 3, BTN_PLAY = 23;
    const { core, events } = await midiCore();
    const presses = () => events.filter((e) => e[0] === BUTTON && e[1] === BTN_PLAY);
    Object.assign(core, { armPlay: true });
    core.fillTransport(128);
    expect(presses()).toEqual([]);
    // drumtonic drops a press 128 frames after the start 1 time in 10 (measured), so 128-frame pulls wait 1024 frames
    core.transport(true, 120, true);
    for (let i = 0; i < 8; i++) core.fillTransport(128);
    expect(presses()).toEqual([]);
    core.fillTransport(128);
    expect(presses()).toEqual([[BUTTON, BTN_PLAY, 1], [BUTTON, BTN_PLAY, 0]]);
    core.transport(false, 0); core.fillTransport(256); core.transport(true, 120, true);
    for (let i = 0; i < 8; i++) core.fillTransport(256);
    expect(presses()).toHaveLength(2);
  });

  it('armPlay is dropped when the user presses Play first, so the auto-press does not turn Play off again', async () => {
    const BUTTON = 3, BTN_PLAY = 23;
    const { core, events, mod } = await midiCore();
    // the faceplate press goes through the real VibeCore.event (fakeCore stubs it on the instance)
    const press = (mod.VibeCore.prototype as Core).event;
    Object.assign(core, { armPlay: true, x: { ...core.x, vibe_wasm_event: (...a: number[]) => events.push(a) } });
    press.call(core, BUTTON, BTN_PLAY, 1); press.call(core, BUTTON, BTN_PLAY, 0);
    core.transport(true, 120, true);
    for (let i = 0; i < 8; i++) core.fillTransport(256);
    expect(events.filter((e) => e[0] === BUTTON && e[1] === BTN_PLAY)).toEqual([[BUTTON, BTN_PLAY, 1, 0, 0], [BUTTON, BTN_PLAY, 0, 0, 0]]);
  });
});

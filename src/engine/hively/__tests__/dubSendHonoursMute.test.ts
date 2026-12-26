import { describe, it, expect, beforeAll } from 'vitest';

/**
 * A user-muted (or not soloed) Hively channel must feed no dub send.
 *
 * The dub pass rendered the target channel at gain 1 regardless of the user
 * mute, and the dub bus reaches the mix, so a muted channel came back through
 * the echo. The isolation-slot pass already gated on the mute; Nuade does the
 * same for both (MASTERFX-DRUM-TAP-REBUILD, 2026-12-09).
 */

interface Ring { ringL: Float32Array; ringR: Float32Array; ringWritePos: number; ringReadPos: number; ringAvailable: number }
interface Processor {
  initialized: boolean; playing: boolean; tuneLoaded: boolean; ringSize: number;
  channelGains: number[]; dubChannelEnabled: boolean[]; dubRings: (Ring | null)[];
  wasm: unknown; decodePtrL: number; decodePtrR: number;
  decodeAndFillRing(): void;
}

let Ctor: new () => Processor;

beforeAll(async () => {
  const g = globalThis as Record<string, unknown>;
  g.AudioWorkletProcessor = class { port = { postMessage: () => {}, onmessage: null }; };
  g.registerProcessor = (_n: string, c: new () => Processor) => { Ctor = c; };
  g.sampleRate = 48000;
  g.currentTime = 0;
  // @ts-expect-error plain JS worklet, no types
  await import('../../../../public/hively/Hively.worklet.js');
});

/** Fake engine: each render writes the sum of the channel gains into every frame. */
function fakeWasm(numChannels: number) {
  const gains = new Float32Array(numChannels).fill(1);
  const HEAPF32 = new Float32Array(1024);
  return {
    HEAPF32,
    _hively_is_song_end: () => 0,
    _hively_get_position: () => 0,
    _hively_get_row: () => 0,
    _hively_get_speed: () => 6,
    _hively_get_channels: () => numChannels,
    _hively_tick_frame: () => {},
    _hively_save_voice_positions: () => {},
    _hively_restore_voice_positions: () => {},
    _hively_set_channel_gain: (c: number, v: number) => { gains[c] = v; },
    _hively_render_frame: (pL: number, pR: number) => {
      const sum = gains.reduce((a, b) => a + b, 0);
      HEAPF32.fill(sum, pL >> 2, (pL >> 2) + 8);
      HEAPF32.fill(sum, pR >> 2, (pR >> 2) + 8);
      return 8;
    },
  };
}

function dubRing(size: number): Ring {
  return { ringL: new Float32Array(size), ringR: new Float32Array(size), ringWritePos: 0, ringReadPos: 0, ringAvailable: 0 };
}

describe('Hively dub send honours the user mute', () => {
  for (const muted of [false, true]) {
    it(`channel 1 ${muted ? 'muted feeds silence' : 'audible feeds itself'} into its dub ring`, () => {
      const p = new Ctor();
      Object.assign(p, { initialized: true, playing: true, tuneLoaded: true, wasm: fakeWasm(4), decodePtrL: 0, decodePtrR: 64 });
      p.channelGains[1] = muted ? 0 : 1;
      p.dubChannelEnabled[1] = true;
      const ring = dubRing(p.ringSize);
      p.dubRings[1] = ring;

      p.decodeAndFillRing();

      expect(ring.ringAvailable).toBe(8);
      expect(Array.from(ring.ringL.subarray(0, 8))).toEqual(new Array(8).fill(muted ? 0 : 1));
    });
  }
});

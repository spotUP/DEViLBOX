import { beforeAll, expect, it } from 'vitest';

/** A row report carries the audio time of the row's first sample: Render Pattern to Sample cuts on it. */

interface Report { type: string; row: number; position: number; audioTime?: number }
type Processor = Record<string, unknown> & { process(inputs: unknown[], outputs: Float32Array[][], params: unknown): boolean };

const g = globalThis as Record<string, unknown>;
const posted: Report[] = [];
let Ctor: new () => Processor;

beforeAll(async () => {
  g.AudioWorkletProcessor = class { port = { postMessage: (m: Report) => { posted.push(m); }, onmessage: null }; };
  g.registerProcessor = (_n: string, c: new () => Processor) => { Ctor = c; };
  g.sampleRate = 48000;
  g.currentTime = 0;
  // @ts-expect-error plain JS worklet, no types
  await import('../../../../public/hively/Hively.worklet.js');
});

it('stamps each row with the frame its sound starts on', () => {
  const FRAME = 960, TICKS = 3;
  let decoded = 0;
  const row = () => Math.floor(decoded / TICKS);
  const HEAPF32 = new Float32Array(FRAME * 2);
  const wasm = {
    HEAPF32,
    _hively_is_song_end: () => 0, _hively_get_position: () => 0, _hively_get_row: row, _hively_get_speed: () => TICKS,
    // The sound of a row is its number plus one, so its first sample can be found in the output.
    _hively_decode_frame: () => { HEAPF32.fill(row() + 1); decoded++; return FRAME; },
  };
  const p = new Ctor();
  Object.assign(p, { initialized: true, playing: true, tuneLoaded: true, wasm, frameSamples: FRAME, decodePtrL: 0, decodePtrR: FRAME * 4 });

  const heard: number[] = [];
  for (let block = 0; block < 120; block++) {
    g.currentTime = block * 128 / 48000;
    const outs = Array.from({ length: 38 }, () => [new Float32Array(128), new Float32Array(128)]);
    p.process([], outs, {});
    heard.push(...outs[0][0]);
  }

  for (const r of [0, 1, 2, 3, 4]) {
    const stamps = new Set(posted.filter((m) => m.type === 'position' && m.row === r).map((m) => Math.round(m.audioTime! * 48000)));
    expect([...stamps]).toEqual([heard.findIndex((v) => Math.abs(v - (r + 1)) < 1e-3)]);
  }
});

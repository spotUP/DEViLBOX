/**
 * The tracker schedules notes up to 0.25 s ahead and sends each with its `time`.
 * The Buzzmachine worklet (Aggressor 3o3 and every Buzz generator) used to apply
 * noteOn/noteOff on message arrival, so each note started and ended early by an
 * amount that followed main-thread load. A knob drag loads the main thread: notes
 * stuttered and some rang longer. Notes must key the machine at their own frame.
 */
import { describe, it, expect, beforeAll, vi } from 'vitest';

interface WorkletEvent { data: Record<string, unknown> }
interface Proc {
  isInitialized: boolean;
  isGenerator: boolean;
  machinePtr: number;
  audioBufferPtr: number;
  bufferSize: number;
  wasmAudioView: Float32Array;
  buzzModule: Record<string, unknown>;
  handleMessage(e: WorkletEvent): void;
  process(i: Float32Array[][], o: Float32Array[][], p: Record<string, Float32Array>): boolean;
  triggerGenerator(): void;
  releaseGenerator(): void;
  getWasmMemory(): ArrayBuffer;
}

const RATE = 48000;
const g = globalThis as Record<string, unknown>;
let Processor: new () => Proc;

beforeAll(async () => {
  g.sampleRate = RATE;
  g.currentTime = 0;
  g.AudioWorkletProcessor = class { port = { postMessage: () => {}, onmessage: null }; };
  g.registerProcessor = (_name: string, cls: new () => Proc) => { Processor = cls; };
  vi.spyOn(console, 'log').mockImplementation(() => {});
  // @ts-expect-error plain worklet script, no types
  await import('../../../../public/Buzzmachine.worklet.js');
});

function makeGenerator(log: string[]): Proc {
  const p = new Processor();
  const memory = new ArrayBuffer(4096 * 8);
  p.isInitialized = true;
  p.isGenerator = true;
  p.machinePtr = 1;
  p.audioBufferPtr = 0;
  p.bufferSize = 4096;
  p.wasmAudioView = new Float32Array(memory, 0, 4096 * 2);
  p.getWasmMemory = () => memory;
  p.buzzModule = { _buzz_work: (_m: number, ptr: number, len: number) => { log.push(`work@${ptr / 8}+${len}`); return true; } };
  p.triggerGenerator = () => log.push(`on@${(g.currentTime as number) * RATE}`);
  p.releaseGenerator = () => log.push('off');
  return p;
}

const block = (): Float32Array[][] => [[new Float32Array(128), new Float32Array(128)]];

describe('Buzzmachine worklet note timing', () => {
  it('holds a note sent ahead until its frame, then keys it mid-block', () => {
    const log: string[] = [];
    const p = makeGenerator(log);
    g.currentTime = 0;
    p.handleMessage({ data: { type: 'noteOn', frequency: 110, velocity: 100, time: 200 / RATE } });
    p.handleMessage({ data: { type: 'noteOff', time: 300 / RATE } });
    expect(log).toEqual([]); // nothing applied on arrival

    p.process([[]], block(), {}); // frames 0..127
    expect(log).toEqual(['work@0+128']);

    log.length = 0;
    g.currentTime = 128 / RATE;
    p.process([[]], block(), {}); // frames 128..255: note-on at frame 200 = offset 72
    expect(log[0]).toBe('work@0+72');
    expect(log).toContain('work@72+56');
    expect(log.filter((l) => l === 'off')).toHaveLength(0);

    log.length = 0;
    g.currentTime = 256 / RATE;
    p.process([[]], block(), {}); // note-off at frame 300 = offset 44
    expect(log).toEqual(['work@0+44', 'off', 'work@44+84']);
  });

  it('applies a note without a time at once, and stop drops queued notes', () => {
    const log: string[] = [];
    const p = makeGenerator(log);
    g.currentTime = 0;
    p.handleMessage({ data: { type: 'noteOn', frequency: 110 } });
    expect(log).toHaveLength(1);
    p.buzzModule._buzz_stop = () => log.push('stop');
    p.handleMessage({ data: { type: 'noteOff', time: 0.1 } });
    p.handleMessage({ data: { type: 'stop' } });
    log.length = 0;
    g.currentTime = 0.2;
    p.process([[]], block(), {});
    expect(log).toEqual(['work@0+128']);
  });
});

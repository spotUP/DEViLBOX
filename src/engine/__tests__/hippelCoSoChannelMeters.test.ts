/**
 * The channel VU meters of a Hippel CoSo song flash on its note starts.
 *
 * The TFMX/Hippel worklet reported no note starts or levels, so the meters ran
 * on waveform-peak onsets alone: a loud voice that retriggered near full peak
 * showed no flash, and envelope wobble flashed where no note began
 * (prehistoric_tale.hipc, 2026-12-09). The decoder now counts each Paula
 * DMA-on (one per note start) and the worklet posts `chLevels` like UADE's.
 */
import { describe, it, expect, beforeAll } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

const ROOT = resolve(__dirname, '../../..');
type Proc = {
  handleMessage(d: unknown): Promise<void>;
  process(i: Float32Array[][], o: Float32Array[][]): boolean;
};
type Msg = { type?: string; levels?: Float32Array; noteStarts?: number[] };
let Processor: new () => Proc;
const posted: Msg[] = [];

beforeAll(() => {
  const src = readFileSync(resolve(ROOT, 'public/tfmx/TFMX.worklet.js'), 'utf8');
  const scope: Record<string, unknown> = {
    AudioWorkletProcessor: class { port = { postMessage: (m: Msg) => posted.push(m), onmessage: null }; },
    registerProcessor: (_n: string, cls: new () => Proc) => { Processor = cls; },
    sampleRate: 44100,
    currentTime: 0,
  };
  new Function(readFileSync(resolve(ROOT, 'public/worklets/channel-stream.js'), 'utf8'))();
  new Function(...Object.keys(scope), src)(...Object.values(scope));
});

/** Play a module in the worklet for `secs` and return its chLevels reports. */
async function meterReports(mdat: ArrayBuffer, smpl: ArrayBuffer | null, secs: number): Promise<Msg[]> {
  posted.length = 0;
  const p = new Processor();
  const versions = Object.getOwnPropertyDescriptor(process, 'versions')!;
  Object.defineProperty(process, 'versions', { value: {}, configurable: true });
  try {
    await p.handleMessage({
      type: 'init', sampleRate: 44100,
      wasmBinary: readFileSync(resolve(ROOT, 'public/tfmx/TFMX.wasm')),
      jsCode: readFileSync(resolve(ROOT, 'public/tfmx/TFMX.js'), 'utf8'),
    });
  } finally { Object.defineProperty(process, 'versions', versions); }
  await p.handleMessage({ type: 'loadModule', mdatBuffer: mdat, smplBuffer: smpl });
  await p.handleMessage({ type: 'modulePlay' });
  for (let b = 0; b < (44100 * secs) / 128; b++) p.process([], [[new Float32Array(128), new Float32Array(128)]]);

  return posted.filter((m) => m.type === 'chLevels');
}

function expectCountsOnlyGrow(reports: Msg[]): void {
  for (let i = 1; i < reports.length; i++) {
    reports[i].noteStarts!.forEach((n, c) => expect(n).toBeGreaterThanOrEqual(reports[i - 1].noteStarts![c]));
  }
}

const bytes = (rel: string): ArrayBuffer => {
  const b = readFileSync(resolve(ROOT, rel));
  return b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength);
};

describe('Hippel CoSo channel meters', { timeout: 60000 }, () => {
  it('reports each channel\'s note starts and level from the decoder', async () => {
    const file = readFileSync(resolve(ROOT, 'public/data/songs/hippel-coso/prehistoric_tale.hipc'));
    const { parseHippelCoSoFile } = await import('@lib/import/formats/HippelCoSoParser');
    const song = await parseHippelCoSoFile(file.buffer.slice(file.byteOffset, file.byteOffset + file.byteLength), 'prehistoric_tale.hipc');

    const reports = await meterReports((song.hippelFileData as ArrayBuffer).slice(0), null, 12);
    expect(reports.length).toBeGreaterThan(200); // ~20 Hz plus one per note-start block
    const last = reports[reports.length - 1];
    expect(last.noteStarts!.length).toBe(4);
    // 12 s in: voices 1 and 2 play a note about every 0.5 s, voice 4 enters
    // late, voice 3 stays silent (level 0) and so must not flash.
    expect(last.noteStarts![0]).toBeGreaterThan(15);
    expect(last.noteStarts![1]).toBeGreaterThan(15);
    expect(last.noteStarts![2]).toBe(0);
    expect(last.noteStarts![3]).toBeGreaterThanOrEqual(1);
    expectCountsOnlyGrow(reports);
    expect(reports.some((m) => Array.from(m.levels!).some((v) => v > 0 && v <= 1))).toBe(true);
  });

  it('reports note starts for the sibling formats on the same decoder: Hippel TFMX (.hip) and Chris TFMX', async () => {
    for (const [mdat, smpl] of [
      [bytes('public/data/songs/hippel/warp (ingame 2).hip'), null],
      [bytes('public/data/songs/tfmx/mdat.hbtitle'), bytes('public/data/songs/tfmx/smpl.hbtitle')],
    ] as const) {
      const reports = await meterReports(mdat, smpl, 8);
      expect(reports.length).toBeGreaterThan(100);
      expectCountsOnlyGrow(reports);
      expect(reports[reports.length - 1].noteStarts!.reduce((a, n) => a + n, 0)).toBeGreaterThan(10);
    }
  });
});

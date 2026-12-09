/**
 * SCRATCH-NATIVE-1X: the tracker scratch (PatternScheduler.setScratchRate -> applyNativeEnginePitch) reached
 * LibOpenMPT, the C64 SID and Hively, but nuade had no rate control and played at 1x through forward and backward
 * nudges. Nuade now has a varispeed in its worklet: n output frames read n * rate song frames.
 */
import { describe, it, expect, beforeAll } from 'vitest';
import { loadSharedWorkletScripts, startWorklet, songBuffer, stereoOutputs, type WorkletMsg, type WorkletProc } from '../../__tests__/workletHarness';
import { WASM_ENGINES, type WASMSingletonEngine } from '../../replayer/wasmEngineRegistry';
import { applyNativeEnginePitch, registerPitchEngine, unregisterPitchEngine } from '../../replayer/nativeEnginePitch';

const MMDC = 'public/data/songs/octamed-mmdc/captain planet and the planeteers - title.mmdc';
const QUANTA = 100;

interface Rig { proc: WorkletProc; send: (m: unknown) => Promise<void>; posted: WorkletMsg[] }
const position = (rig: Rig): number => (rig.proc as unknown as { module: { _nw_position(): number } }).module._nw_position();

/** Song frames the worklet reads over QUANTA quanta, and the output peak. */
function advance(rig: Rig): { frames: number; peak: number } {
  const before = position(rig);
  let peak = 0;
  for (let q = 0; q < QUANTA; q++) {
    const out = stereoOutputs(9);
    rig.proc.process([], out);
    for (const v of out[0]![0]!) peak = Math.max(peak, Math.abs(v));
  }
  return { frames: position(rig) - before, peak };
}

describe('nuade follows the tracker scratch rate', () => {
  let rig: Rig;
  beforeAll(async () => {
    loadSharedWorkletScripts();
    rig = await startWorklet('nuade', 'Nuade');
    await rig.send({ type: 'loadModule', bytes: songBuffer(MMDC), playerId: 'mmdc', fileName: MMDC.split('/').pop(), subsong: undefined, companions: [] });
    await rig.send({ type: 'play' });
  });

  it('the scratch fan-out drives the nuade engine rate', () => {
    const desc = WASM_ENGINES.find((d) => d.key === 'Nuade')!;
    const rates: number[] = [];
    registerPitchEngine(desc, { setRate: (f: number) => rates.push(f) } as unknown as WASMSingletonEngine);
    applyNativeEnginePitch(1.8, 1.8);
    applyNativeEnginePitch(1, 1);
    unregisterPitchEngine('Nuade');
    expect(rates).toEqual([1, 1.8, 1, 1]);
  });

  it('the output frame advance scales with the rate, and the release is exactly 1x', async () => {
    const n = QUANTA * 128;
    expect(advance(rig).frames).toBe(n);
    await rig.send({ type: 'setRate', rate: 2.5 });
    const fast = advance(rig);
    expect(Math.abs(fast.frames - 2.5 * n)).toBeLessThanOrEqual(2);
    expect(fast.peak).toBeGreaterThan(0.01);
    await rig.send({ type: 'setRate', rate: 0.5 });
    expect(Math.abs(advance(rig).frames - 0.5 * n)).toBeLessThanOrEqual(2);
    await rig.send({ type: 'setRate', rate: 9 });
    expect(Math.abs(advance(rig).frames - 4 * n)).toBeLessThanOrEqual(2); // clamped to 4x
    await rig.send({ type: 'setRate', rate: Number.NaN });
    expect(advance(rig).frames).toBe(n);
    await rig.send({ type: 'setRate', rate: 1.7 });
    advance(rig);
    await rig.send({ type: 'setRate', rate: 1 });
    expect(advance(rig).frames).toBe(n);
  });
});

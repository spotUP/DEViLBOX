/**
 * SCRATCH-NATIVE-UADE: the tracker scratch (PatternScheduler.setScratchRate -> applyNativeEnginePitch) reached
 * LibOpenMPT, the C64 SID, Hively and nuade, but UADE had no rate control and played at 1x through forward and
 * backward nudges. UADE now has a varispeed in its worklet: n output frames read n * rate song frames.
 */
import { describe, it, expect, beforeAll } from 'vitest';
import { startWorklet, songBuffer, stereoOutputs, type WorkletProc } from '@/engine/__tests__/workletHarness';
import { WASM_ENGINES, type WASMSingletonEngine } from '@/engine/replayer/wasmEngineRegistry';
import { applyNativeEnginePitch, registerPitchEngine, unregisterPitchEngine } from '@/engine/replayer/nativeEnginePitch';

const SONG = 'public/data/songs/fashion-tracker/ivory tover ii.ex';
const QUANTA = 100;

interface Rig { proc: WorkletProc; send: (m: unknown) => Promise<void> }
const total = (rig: Rig): number => (rig.proc as unknown as { _wasm: { _uade_wasm_get_total_frames(): number } })._wasm._uade_wasm_get_total_frames();

/** Song frames the worklet reads over QUANTA quanta, and the output peak. */
function advance(rig: Rig): { frames: number; peak: number } {
  const before = total(rig);
  let peak = 0;
  for (let q = 0; q < QUANTA; q++) {
    (globalThis as { __workletClock?: number }).__workletClock = (q * 128) / 48000;
    const out = stereoOutputs(37);
    rig.proc.process([], out);
    for (const v of out[0]![0]!) peak = Math.max(peak, Math.abs(v));
  }
  return { frames: total(rig) - before, peak };
}

describe('UADE follows the tracker scratch rate', { timeout: 120_000 }, () => {
  let rig: Rig;
  beforeAll(async () => {
    rig = await startWorklet('uade', 'UADE', async (c) => (await import('@/engine/uade/UADEEngine')).uadeTransform(c), 'UADE', true);
    await rig.send({ type: 'load', buffer: songBuffer(SONG), filenameHint: 'ex.ivory tover ii', skipScan: true, subsong: 0 });
    await rig.send({ type: 'play' });
  });

  it('the scratch fan-out drives the UADE engine rate', () => {
    const desc = WASM_ENGINES.find((d) => d.key === 'UADEEditable')!;
    const rates: number[] = [];
    registerPitchEngine(desc, { setRate: (f: number) => rates.push(f) } as unknown as WASMSingletonEngine);
    applyNativeEnginePitch(1.8, 1.8);
    applyNativeEnginePitch(1, 1);
    unregisterPitchEngine('UADEEditable');
    expect(rates).toEqual([1, 1.8, 1, 1]);
  });

  it('the output frame advance scales with the rate, and the release is exactly 1x', async () => {
    const n = QUANTA * 128;
    advance(rig); // past the silent song start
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

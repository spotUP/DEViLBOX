/**
 * A new OPM instrument ("OPM Synth Lead") was about 22 dB quieter than the new instruments of the other FM chips: its
 * three carriers sat at total level 40, 35 and 25. "OPZ E.Piano" had the same fault (20 and 45).
 * "ESFM Lead" died away under a held key: no operator held its level, and only the fourth one reaches the output. Real dispatch worklet and WASM, no audio device.
 */
import { describe, it, expect, beforeAll, vi } from 'vitest';
import { startWorklet, stereoOutputs } from './workletHarness';
import { FurnaceDispatchSynth } from '../furnace-dispatch/FurnaceDispatchSynth';
import { SYNTH_TO_DISPATCH } from '../furnace-dispatch/synthPlatforms';
import { furnaceSlotOf } from '../furnace-dispatch/fmInstrument';
import { getInitialConfig } from '@/stores/instrument/presetOps';
import type { SynthType } from '@typedefs/instrument';

type Proc = { process(i: unknown[], o: Float32Array[][]): boolean };

let w: Awaited<ReturnType<typeof startWorklet>>;
beforeAll(async () => {
  vi.spyOn(console, 'log').mockImplementation(() => {});
  w = await startWorklet('furnace-dispatch', 'FurnaceDispatch');
}, 60000);

/** RMS in dB of one held note at full channel volume, played with the patch a new instrument of `synthType` gets. */
async function newInstrumentLevel(synthType: SynthType): Promise<{ rms: number; peak: number }> {
  const uploads: Array<{ slot: number; data: Uint8Array }> = [];
  const platformType = SYNTH_TO_DISPATCH[synthType];
  const slot = furnaceSlotOf({ id: 1 });
  const synth = Object.create(FurnaceDispatchSynth.prototype) as FurnaceDispatchSynth;
  Object.assign(synth, {
    platformType, furnaceInstrumentIndex: slot, currentChannel: 0, _isReady: true, _isReadyPromise: Promise.resolve(),
    engine: { uploadFurnaceInstrument: (s: number, data: Uint8Array) => uploads.push({ slot: s, data }), getChannelCount: () => 9, chipSpansOf: () => [], setInstrument() {}, loadIns2() {} },
  });
  const { furnace } = getInitialConfig(synthType);
  await synth.uploadInstrumentFromConfig(furnace as unknown as Record<string, unknown>, 'x');
  expect(uploads).toHaveLength(1);

  await w.send({ type: 'createChip', platformType, sampleRate: 48000 });
  await w.send({ type: 'setInstrumentFull', insIndex: slot, insData: uploads[0].data, platformType });
  await w.send({ type: 'dispatch', platformType, cmd: 4, chan: 0, val1: slot, val2: 1 });
  await w.send({ type: 'dispatch', platformType, cmd: 5, chan: 0, val1: 127, val2: 0 });
  await w.send({ type: 'dispatch', platformType, cmd: 0, chan: 0, val1: 108, val2: 0 });
  const outs = stereoOutputs(37);
  const blocks = 200;
  let sum = 0;
  let peak = 0;
  for (let b = 0; b < blocks; b++) {
    (w.proc as unknown as Proc).process([], outs);
    for (const side of [outs[0][0], outs[0][1]]) for (const v of side) { sum += v * v; peak = Math.max(peak, Math.abs(v)); }
  }
  // The worklet mixes every live chip, so this one must not sound into the next measurement.
  await w.send({ type: 'destroyChip', platformType });
  return { rms: 10 * Math.log10(sum / (blocks * 256) + 1e-18), peak: 20 * Math.log10(peak + 1e-9) };
}

describe('a new OPM, OPZ or ESFM instrument', () => {
  it('is as loud as the new instruments of the other FM chips', async () => {
    const level: Record<string, number> = {};
    for (const type of ['FurnaceOPM', 'FurnaceOPZ', 'FurnaceESFM', 'FurnaceOPN', 'FurnaceOPNA', 'FurnaceOPL'] as const) {
      const { rms, peak } = await newInstrumentLevel(type);
      level[type] = rms;
      expect(peak, type).toBeLessThan(0);
    }
    const { FurnaceOPM: opm, FurnaceOPZ: opz, FurnaceESFM: esfm, ...others } = level;
    const middle = Object.values(others).reduce((a, b) => a + b, 0) / 3;
    for (const [name, rms] of [['OPM', opm], ['OPZ', opz], ['ESFM', esfm]] as const) {
      expect(Math.abs(rms - middle), `${name} ${rms.toFixed(1)} dB, the others ${middle.toFixed(1)} dB`).toBeLessThan(6);
    }
  }, 60000);
});

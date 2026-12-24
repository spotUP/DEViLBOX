// @vitest-environment node
/**
 * An 8-bit sample in the SCSP was played as 16-bit noise: the synth sent `format`, the worklet read `is8bit`.
 * Measured on the real synth class, its real worklet and the shipped WASM.
 */
import { describe, expect, it, vi } from 'vitest';

vi.mock('@/utils/audio-context', () => ({
  getDevilboxAudioContext: () => ({ currentTime: 0, createGain: () => ({ connect: () => {}, gain: { value: 1 } }) }),
}));
import { startWorklet, stereoOutputs } from '@/engine/__tests__/workletHarness';
import { MAMEBaseSynth } from '@engine/mame/MAMEBaseSynth';
import { SCSPSynth } from '@engine/scsp/SCSPSynth';

vi.spyOn(MAMEBaseSynth.prototype as unknown as { initSynth(): void }, 'initSynth').mockImplementation(() => {});

const NOTE = 57; // 220 Hz: 256 samples of the sample are one cycle
const ADDRESS = 0x4000;
/** One cycle of a sine, then two cycles in the same time: only the second part is in the loop. */
const WAVE = Array.from({ length: 512 }, (_, i) => Math.sin((2 * Math.PI * i * (i < 256 ? 1 : 2)) / 256));

function bytesOf(format: 0 | 1): Uint8Array {
  const bytes = new Uint8Array(WAVE.length * (format === 1 ? 1 : 2));
  const view = new DataView(bytes.buffer);
  WAVE.forEach((v, i) => (format === 1 ? view.setInt8(i, Math.round(v * 127)) : view.setInt16(i * 2, Math.round(v * 127) * 256)));
  return bytes;
}

async function play(format: 0 | 1, sample = bytesOf(format)): Promise<Float32Array> {
  const { proc, send } = await startWorklet('mame', 'SCSP', (js) => js.replaceAll('import.meta.url', '"file:///chip.js"'));
  const sent: Promise<void>[] = [];
  const synth = Object.assign(new SCSPSynth(), {
    _isReady: true, workletNode: { port: { postMessage: (m: object) => { sent.push(send(m)); } } },
  });
  synth.loadSample(ADDRESS, sample);
  synth.configureSlot(0, ADDRESS, 256, 512, true, format);
  synth.triggerAttack(NOTE, 0, 1);
  await Promise.all(sent);
  const sound = new Float32Array(300 * 128);
  for (let b = 0; b < 300; b++) {
    const out = stereoOutputs(1);
    proc.process([], out);
    sound.set(out[0][0], b * 128);
  }
  return sound;
}

const rms = (s: Float32Array) => Math.sqrt(s.reduce((sum, v) => sum + v * v, 0) / s.length);
/** Share of the sound that is a sine at `hz`: 1 = nothing else is heard. */
function share(s: Float32Array, hz: number): number {
  let re = 0, im = 0;
  s.forEach((v, i) => { const a = (2 * Math.PI * hz * i) / 48000; re += v * Math.cos(a); im += v * Math.sin(a); });
  return (2 * Math.hypot(re, im)) / s.length / Math.SQRT2 / rms(s);
}

describe('a sample in the SCSP', () => {
  it.each([['8-bit', 1], ['16-bit', 0]] as const)('%s: plays its loop, and only its loop, at the pitch of the note', async (name, format) => {
    const sound = await play(format);
    const loop = sound.subarray(4800, 4800 + 24000); // 0.5 s, whole cycles of 440 Hz
    console.log('SCSP', name, JSON.stringify({ rms: rms(loop), at440: share(loop, 440), at220: share(loop, 220) }));
    expect(rms(loop)).toBeGreaterThan(0.05);
    expect(share(loop, 440)).toBeGreaterThan(0.99);
    expect(share(loop, 220)).toBeLessThan(0.01);
  });

  it('8-bit and 16-bit versions of one wave sound the same', async () => {
    const [eight, sixteen] = [await play(1), await play(0)];
    expect(rms(eight)).toBeGreaterThan(0.05);
    expect(Math.max(...eight.map((v, i) => Math.abs(v - sixteen[i])))).toBeLessThan(0.001);
  });

  it('is read from the given part of a larger buffer', async () => {
    const file = new Uint8Array(2048).fill(0x55);
    file.set(bytesOf(1), 100);
    const part = await play(1, file.subarray(100, 100 + 512));
    expect(part).toEqual(await play(1));
  });
});

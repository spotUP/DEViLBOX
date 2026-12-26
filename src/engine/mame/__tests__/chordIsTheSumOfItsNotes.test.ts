// @vitest-environment node
/**
 * Owner: "when pressing more keys than one it sounds... broken... brrrrrrrrrrr" (Fairlight CMI). Each CMI voice is its
 * own channel card with its own output; the mixer only adds them. So a chord is the sum of its notes played alone.
 * The engine cut the mix off at full scale, and one voice already reaches most of it: a chord became a clipped buzz.
 * Real worklet, shipped WASM.
 */
import { describe, expect, it, vi } from 'vitest';

const clock = globalThis as unknown as { __workletClock: number };
vi.mock('@/utils/audio-context', () => ({
  getDevilboxAudioContext: () => ({
    get currentTime() { return (globalThis as unknown as { __workletClock: number }).__workletClock; },
    createGain: () => ({ connect: () => {}, gain: { value: 1 } }),
  }),
}));
import { startWorklet, stereoOutputs } from '@/engine/__tests__/workletHarness';
import { MAMEBaseSynth } from '@engine/mame/MAMEBaseSynth';
import '@engine/registry/sdk/misc';
import { applyChipParameters } from '@engine/registry/sdk/mame';
import type { InstrumentConfig } from '@typedefs/instrument';
import { MAME_CHIP_PRESETS } from '@constants/mameChipPresets';
import { CMISynth } from '@engine/cmi/CMISynth';

vi.spyOn(MAMEBaseSynth.prototype as unknown as { initSynth(): void }, 'initSynth').mockImplementation(() => {});

const RATE = 48000;
const CHORD = ['C-3', 'E-3', 'G-3'];

async function play(parameters: Record<string, unknown>, notes: string[], seconds = 0.5) {
  clock.__workletClock = 0;
  const { proc, send } = await startWorklet('mame', 'CMI', (js) => js.replaceAll('import.meta.url', '"file:///chip.js"'), 'CMI', true);
  const synth = Object.assign(new CMISynth(), {
    _isReady: true, romLoaded: true, workletNode: { port: { postMessage: (m: unknown) => { void send(m); } } },
  });
  applyChipParameters(synth as unknown as Parameters<typeof applyChipParameters>[0],
    { id: 1, name: 'x', type: 'synth', synthType: 'MAMECMI', volume: 0, pan: 0, effects: [], parameters } as unknown as InstrumentConfig);
  for (const note of notes) synth.triggerAttack(note, 0, 1);
  const sound = new Float32Array(Math.round(seconds * RATE / 128) * 128);
  for (let i = 0; i < sound.length; i += 128) {
    const out = stereoOutputs(1);
    proc.process([], out);
    sound.set(out[0][0], i);
    clock.__workletClock += 128 / RATE;
  }
  return sound;
}

const peak = (s: Float32Array) => s.reduce((m, v) => Math.max(m, Math.abs(v)), 0);
const rms = (s: Float32Array) => Math.sqrt(s.reduce((sum, v) => sum + v * v, 0) / s.length);

describe('Fairlight CMI chord', () => {
  const cmi = MAME_CHIP_PRESETS.filter((p) => p.synthType === 'MAMECMI');
  it.each(cmi.map((p) => [p.name, p.parameters as Record<string, unknown>] as const))('%s: two and three keys sound as the notes added together', async (_name, parameters) => {
    const single = [];
    for (const note of CHORD) single.push(await play(parameters, [note]));
    for (const keys of [2, 3]) {
      const chord = await play(parameters, CHORD.slice(0, keys));
      const sum = new Float32Array(chord.length);
      for (const one of single.slice(0, keys)) one.forEach((v, i) => { sum[i] += v; });
      const error = rms(chord.map((v, i) => v - sum[i])) / rms(sum);
      console.log(`CHORD ${_name} keys=${keys} single peak=${peak(single[0]).toFixed(3)} chord peak=${peak(chord).toFixed(3)} sum peak=${peak(sum).toFixed(3)} error=${error.toFixed(4)}`);
      expect(error, `${keys} keys`).toBeLessThan(0.001);
    }
  });
});

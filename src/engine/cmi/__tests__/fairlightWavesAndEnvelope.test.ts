// @vitest-environment node
/**
 * Every Fairlight preset was the same 5 Hz thump that died within a second, whatever its name: the engine stored the
 * wave number and never fetched that wave. The unedited instrument (Wave RAM) kept that thump longer. Env Rate and Env Mode were stored too and changed nothing.
 * Measured on the real synth class, its real worklet and the shipped WASM.
 */
import { describe, expect, it, vi } from 'vitest';

vi.mock('@/utils/audio-context', () => ({
  getDevilboxAudioContext: () => ({ currentTime: 0, createGain: () => ({ connect: () => {}, gain: { value: 1 } }) }),
}));
import { CHIP_SYNTH_DEFS } from '@/constants/chipParameters';
import { MAME_CHIP_PRESETS } from '@/constants/mameChipPresets';
import { startWorklet, stereoOutputs } from '@/engine/__tests__/workletHarness';
import { CMISynth } from '@engine/cmi/CMISynth';
import { floatToUint8PCM, generateFromHarmonics } from '@engine/cmi/cmi-dsp-utils';
import { MAMEBaseSynth } from '@engine/mame/MAMEBaseSynth';

vi.spyOn(MAMEBaseSynth.prototype as unknown as { initSynth(): void }, 'initSynth').mockImplementation(() => {});

const RATE = 48000;
const DEFAULTS = Object.fromEntries(CHIP_SYNTH_DEFS.MAMECMI.parameters.map((p) => [p.key, Number(p.default)]));
// The one-cycle presets. Those with a wave of the whole wave RAM (9 and up): fairlightWholeRamPresets.test.ts
// The "Patch" presets are filter and envelope settings on a plain wave: their names promise no harmonics.
const PRESETS = MAME_CHIP_PRESETS.filter((p) => p.synthType === 'MAMECMI' && Number(p.parameters?.wave_select) <= 8 && !p.name?.endsWith(' Patch'));

/** A new instrument as the app makes it: the defaults, then the stored values, queued until the engine is ready. */
async function play(stored: Record<string, number>, { note = 60, on = 1, off = 0.5, loaded = undefined as Uint8Array | undefined } = {}): Promise<Float32Array> {
  const { proc, send } = await startWorklet('mame', 'CMI', (js) => js.replaceAll('import.meta.url', '"file:///chip.js"'));
  const sent: Promise<void>[] = [];
  const synth = Object.assign(new CMISynth(), { workletNode: { port: { postMessage: (m: unknown) => { sent.push(send(m)); } } } });
  for (const [key, value] of [...Object.entries(DEFAULTS), ...Object.entries(stored)]) synth.setParam(key, value);
  (synth as unknown as { handleWorkletMessage(m: object): void }).handleWorkletMessage({ type: 'ready' });
  if (loaded) synth.loadSampleAll(loaded);
  await Promise.all(sent);
  const blocks = Math.round(((on + off) * RATE) / 128);
  const sound = new Float32Array(blocks * 128);
  await send({ type: 'noteOn', note, velocity: 100 });
  for (let b = 0; b < blocks; b++) {
    if (b === Math.round((on * RATE) / 128)) await send({ type: 'noteOff', note });
    const out = stereoOutputs(1);
    proc.process([], out);
    sound.set(out[0][0], b * 128);
  }
  return sound;
}

function rms(sound: Float32Array, from: number, to: number): number {
  const part = sound.subarray(Math.round(from * RATE), Math.round(to * RATE));
  return Math.sqrt(part.reduce((sum, v) => sum + v * v, 0) / part.length);
}
const decibel = (v: number) => 20 * Math.log10(v + 1e-9);

/** Level of one frequency over half a second of the held note. */
function partial(sound: Float32Array, hz: number): number {
  let re = 0, im = 0;
  for (let i = 0; i < RATE / 2; i++) {
    const w = (0.5 - 0.5 * Math.cos((4 * Math.PI * i) / RATE)) * sound[RATE / 4 + i];
    re += w * Math.cos((2 * Math.PI * hz * i) / RATE);
    im += w * Math.sin((2 * Math.PI * hz * i) / RATE);
  }
  return (Math.hypot(re, im) * 8) / RATE;
}

const MIDDLE_C = 440 * 2 ** (-9 / 12);
/** Harmonics 2 to 5 of the wave each name promises, relative to the first (cmi-dsp-utils.ts getBuiltinHarmonics). */
const HARMONICS: Record<string, number[]> = {
  'CMI Sine Voice': [0, 0, 0, 0],
  'CMI Sawtooth Lead': [1 / 2, 1 / 3, 1 / 4, 1 / 5],
  'CMI Square Bass': [0, 1 / 3, 0, 1 / 5],
  'CMI Organ': [0, 0.5, 0, 0.3],
  'CMI Soft Square': [0, 0.33, 0, 0.2],
  'CMI Harmonic Pad': [0.7, 0.5, 0.3, 0.2],
};

describe('Fairlight CMI', () => {
  it('has a sound for each preset name', () => {
    expect(PRESETS.map((p) => p.name).sort()).toEqual(Object.keys(HARMONICS).sort());
  });

  it.each(PRESETS.map((p) => [p.name ?? '', p] as const))('%s sounds as its name says, at the played pitch, while the key is held', async (name, preset) => {
    const sound = await play(preset.parameters as Record<string, number>);
    const first = partial(sound, MIDDLE_C);
    expect(first).toBeGreaterThan(0.05);
    HARMONICS[name].forEach((level, i) => {
      expect(Math.abs(partial(sound, MIDDLE_C * (i + 2)) / first - level), `harmonic ${i + 2}`).toBeLessThan(0.04);
    });
    expect(Math.abs(decibel(rms(sound, 0.8, 1)) - decibel(rms(sound, 0.4, 0.6)))).toBeLessThan(0.5);
  });

  it('plays the presets within 6 dB of each other, on every octave', async () => {
    for (const note of [36, 60, 84]) {
      const levels: number[] = [];
      for (const preset of PRESETS) {
        levels.push(decibel(rms(await play(preset.parameters as Record<string, number>, { note }), 0.4, 0.9)) + (preset.volume ?? 0));
      }
      expect(Math.max(...levels) - Math.min(...levels), `note ${note}`).toBeLessThan(6);
    }
  });

  it('Env Rate speeds the attack and the release up and down', async () => {
    const [slow, rest, fast] = await Promise.all([0, 200, 255].map((envelope_rate) => play({ wave_select: 1, attack_time: 60, envelope_rate })));
    expect(decibel(rms(rest, 0, 0.1)) - decibel(rms(slow, 0, 0.1))).toBeGreaterThan(12);
    expect(decibel(rms(fast, 0, 0.1)) - decibel(rms(rest, 0, 0.1))).toBeGreaterThan(6);
    expect(rms(fast, 1.1, 1.2)).toBe(0);
    expect(rms(rest, 1.1, 1.2)).toBeGreaterThan(0.01);
  });

  it('Env Mode holds, falls by itself, or repeats while the key is held', async () => {
    const [gate, trigger, loop] = await Promise.all([0, 1, 2].map((env_mode) => play({ wave_select: 1, env_mode })));
    expect(rms(gate, 0.8, 0.9)).toBeGreaterThan(0.2);
    expect(rms(trigger, 0.05, 0.1)).toBeGreaterThan(0.1);
    expect(rms(trigger, 0.8, 0.9)).toBe(0);
    const levels = Array.from({ length: 45 }, (_, i) => rms(loop, 0.1 + i * 0.02, 0.12 + i * 0.02));
    expect(Math.min(...levels)).toBeLessThan(0.05);
    expect(rms(loop, 0.5, 1)).toBeGreaterThan(0.1);
    expect(rms(loop, 1.4, 1.5)).toBe(0);
  });

  it.each([36, 48, 57, 60, 72, 84])('an unedited instrument plays a sawtooth in tune while the key is held (note %i)', async (note) => {
    const sound = await play({}, { note });
    const hz = 440 * 2 ** ((note - 69) / 12);
    const first = partial(sound, hz);
    expect(first).toBeGreaterThan(0.05);
    // 25 cents beside the note is weaker than the note
    if (note >= 60) for (const cents of [-25, 25]) expect(partial(sound, hz * 2 ** (cents / 1200))).toBeLessThan(first);
    expect(Math.abs(partial(sound, hz * 2) / first - 1 / 2)).toBeLessThan(0.1);
    expect(Math.abs(partial(sound, hz * 3) / first - 1 / 3)).toBeLessThan(0.1);
    expect(Math.abs(decibel(rms(sound, 0.8, 1)) - decibel(rms(sound, 0.4, 0.6)))).toBeLessThan(0.5);
    expect(rms(sound, 1.4, 1.5)).toBe(0);
  });

  it('a drawn wave plays its own harmonics in tune', async () => {
    const drawn = floatToUint8PCM(generateFromHarmonics([1, 0, 0, 0.5]));
    const sound = await play({}, { loaded: drawn });
    const first = partial(sound, MIDDLE_C);
    expect(first).toBeGreaterThan(0.05);
    [0, 0, 0.5, 0].forEach((level, i) => {
      expect(Math.abs(partial(sound, MIDDLE_C * (i + 2)) / first - level), `harmonic ${i + 2}`).toBeLessThan(0.04);
    });
  });
});

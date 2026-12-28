/** Seven chip arpeggio presets and every Space Laser preset were silent on a pad: the preset names only some fields, and the engine read the missing ones. */
import { describe, it, expect, beforeAll, vi } from 'vitest';
import { resolveWorkletsFromPublic, servePublicToFetch } from '@/test/audio/realWebAudio';
import { startWorklet, stereoOutputs } from '@engine/__tests__/workletHarness';
import type { InstrumentConfig, SynthType, TB303Config } from '@typedefs/instrument';
import type { SynthPreset } from '@constants/synthPresets/types';
import { DEFAULT_CHIP_SYNTH, DEFAULT_SPACE_LASER, DEFAULT_TB303, DEFAULT_DUB_SIREN } from '@typedefs/instrument';
import { CHIPSYNTH_PRESETS } from '@constants/synthPresets/chipsynth';
import { DUB_SIREN_PRESETS } from '@constants/synthPresets/dubSiren';
import { SPACE_LASER_PRESETS } from '@constants/synthPresets/spaceLaser';
import { TB303_PRESETS } from '@constants/synthPresets/tb303';
import { getPresetsForSynthType } from '@constants/synthPresets/allPresets';
import { synthPresetToInstrumentFields } from '../synthPresetFields';

// Before every import: the config types can load Tone, which takes its audio constructors and the secure-context flag as it loads.
await vi.hoisted(async () => {
  Object.assign(window, { isSecureContext: true });
  (await import('@/test/audio/realWebAudio')).installRealWebAudio();
});

const pad = (synthType: SynthType, fields: Partial<InstrumentConfig>) =>
  ({ id: 1, type: 'synth', name: 'pad', synthType, effects: [], volume: -10, pan: 0, ...fields }) as InstrumentConfig;
const missing = (whole: object, part: unknown): string[] => Object.entries(whole).flatMap(([key, value]) => {
  const own = (part as Record<string, unknown> | undefined)?.[key];
  if (own === undefined) return [key];
  return value && typeof value === 'object' && !Array.isArray(value) ? missing(value, own).map((k) => `${key}.${k}`) : [];
});

describe('a preset on a pad has every field its engine reads', () => {
  it.each(CHIPSYNTH_PRESETS.map((p) => [p.name, p] as const))('ChipSynth %s', (_name, preset) => {
    const { chipSynth } = synthPresetToInstrumentFields('ChipSynth', preset.config);
    expect(missing(DEFAULT_CHIP_SYNTH, chipSynth)).toEqual([]);
    expect(chipSynth).toMatchObject(preset.config);
  });

  it.each(SPACE_LASER_PRESETS.map((p) => [p.name, p] as const))('SpaceLaser %s', (_name, preset) => {
    const { spaceLaser } = synthPresetToInstrumentFields('SpaceLaser', preset.config);
    expect(missing(DEFAULT_SPACE_LASER, spaceLaser)).toEqual([]);
    expect(spaceLaser).toMatchObject(preset.config);
  });

  it.each(DUB_SIREN_PRESETS.map((p) => [p.name, p] as const))('DubSiren %s', (_name, preset) => {
    const { dubSiren } = synthPresetToInstrumentFields('DubSiren', preset.config);
    expect(missing(DEFAULT_DUB_SIREN, dubSiren)).toEqual([]);
    expect(dubSiren).toMatchObject(preset.config);
  });

  it.each(TB303_PRESETS.map((p) => [p.name, p] as const))('TB303 %s', (_name, preset) => {
    const { tb303 } = synthPresetToInstrumentFields('TB303', preset.config);
    expect(missing(DEFAULT_TB303, tb303)).toEqual([]);
    expect(tb303).toMatchObject(preset.config);
    // The engine clamps to 0-1: a value in Hz, ms or percent becomes full scale
    const { filter, filterEnvelope, accent, slide, devilFish } = tb303!;
    for (const v of [filter.cutoff, filter.resonance, filterEnvelope.envMod, filterEnvelope.decay, accent.amount, slide.time, devilFish!.filterTracking]) {
      expect(v).toBeGreaterThanOrEqual(0);
      expect(v).toBeLessThanOrEqual(1);
    }
    expect(devilFish!.normalDecay, 'applied after the decay, on the same engine value').toBe(filterEnvelope.decay);
  });

  it('TB303 presets land on the knob positions of their Hz and ms', () => {
    const config = (name: string) => TB303_PRESETS.find((p) => p.name === name)!.config as unknown as TB303Config;
    expect(config('Classic Squelch').filter.cutoff).toBeCloseTo(Math.log(800 / 314) / Math.log(2394 / 314), 6);
    expect(config('Classic Squelch').filterEnvelope.decay).toBeCloseTo((300 - 30) / (3000 - 30), 6);
    expect(config('Classic Squelch').slide!.time).toBeCloseTo(DEFAULT_TB303.slide.time, 3); // both 60 ms
    expect(config('Dark Matter').filter.cutoff).toBe(0); // 250 Hz lies below the engine's lowest
    expect(config('Dirty Acid').overdrive!.amount).toBe(70); // percent is its config unit
    expect(new Set(TB303_PRESETS.map((p) => JSON.stringify([config(p.name).filter, config(p.name).filterEnvelope]))).size).toBe(TB303_PRESETS.length);
  });

  it('a whole block is handed on unchanged, and the drum machine keeps its own values for a missing field', () => {
    const whole = (config: object) => config as SynthPreset['config'];
    expect(synthPresetToInstrumentFields('ChipSynth', whole(DEFAULT_CHIP_SYNTH))).toEqual({ chipSynth: DEFAULT_CHIP_SYNTH });
    expect(synthPresetToInstrumentFields('SpaceLaser', whole(DEFAULT_SPACE_LASER))).toEqual({ spaceLaser: DEFAULT_SPACE_LASER });
    for (const { config } of getPresetsForSynthType('DrumMachine')) {
      expect(synthPresetToInstrumentFields('DrumMachine', config)).toEqual({ drumMachine: config });
    }
  });
});

describe('a pad saved with only the preset\'s own fields sounds', () => {
  beforeAll(() => { resolveWorkletsFromPublic(); servePublicToFetch(); });

  /** Highest sample of one note. `edited`: the same saved block arrives once more, as after a knob turn. */
  const peakOf = async (config: InstrumentConfig, edited: boolean): Promise<number> => {
    const Tone = await import('tone');
    const { InstrumentFactory } = await import('@engine/InstrumentFactory');
    const { setDevilboxAudioContext } = await import('@/utils/audio-context');
    const play = () => {
      const synth = InstrumentFactory.createInstrument(structuredClone(config)) as unknown as {
        output?: AudioNode; connect?(to: unknown): void; triggerAttack(note: string, time: number, velocity: number): void; applyConfig(block: unknown): void;
      };
      if (synth.connect) synth.connect(Tone.getDestination());
      else Tone.connect(synth.output!, Tone.getDestination());
      if (edited) synth.applyConfig(structuredClone(config.chipSynth ?? config.spaceLaser ?? config.dubSiren));
      synth.triggerAttack('C4', 0.01, 0.9);
    };
    let data: Float32Array;
    if (config.synthType === 'SpaceLaser' || config.synthType === 'DubSiren') { // its output is a native node, so the context is native too
      const raw = new OfflineAudioContext(1, 24000, 48000);
      const outer = Tone.getContext();
      const context = new Tone.OfflineContext(raw);
      Tone.setContext(context);
      setDevilboxAudioContext(raw as unknown as AudioContext);
      try { play(); data = (await context.render()).getChannelData(0) as Float32Array; } finally { Tone.setContext(outer); }
    } else data = (await Tone.Offline(play, 0.5)).getChannelData(0);
    return data.reduce((peak, v) => Math.max(peak, Number.isFinite(v) ? Math.abs(v) : Infinity), 0);
  };
  const sounds = async (config: InstrumentConfig, edited = false) => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    const peak = await peakOf(config, edited).catch((error: unknown) => String(error));
    expect(peak, 'peak').toEqual(expect.any(Number));
    expect(peak).toBeGreaterThan(0.001);
    expect(peak).toBeLessThan(20);
  };

  it.each(['Octave Arp', 'Power Chord', 'Diminished', 'Sus4 Arp', 'Major 7th Arp', 'Ping Pong Arp', 'Random Notes'])('ChipSynth %s', async (name) => {
    await sounds(pad('ChipSynth', { chipSynth: CHIPSYNTH_PRESETS.find((p) => p.name === name)!.config } as unknown as Partial<InstrumentConfig>));
  });
  it('ChipSynth after a live edit', async () => {
    await sounds(pad('ChipSynth', { chipSynth: CHIPSYNTH_PRESETS.find((p) => p.name === 'Octave Arp')!.config } as unknown as Partial<InstrumentConfig>), true);
  });
  it.each(SPACE_LASER_PRESETS.map((p) => [p.name, p] as const))('SpaceLaser %s', async (_name, preset) => {
    await sounds(pad('SpaceLaser', { spaceLaser: preset.config } as unknown as Partial<InstrumentConfig>), true);
  });
  it.each(DUB_SIREN_PRESETS.map((p) => [p.name, p] as const))('DubSiren %s after a live edit', async (_name, preset) => {
    await sounds(pad('DubSiren', { dubSiren: preset.config } as unknown as Partial<InstrumentConfig>), true);
  });
});

it('every TB303 preset sounds and no two sound the same, played by the real engine', async () => {
  const { DB303Synth } = await import('@engine/db303/DB303Synth');
  const glue = (DB303Synth as unknown as { transformDB303Glue(code: string): string }).transformDB303Glue;
  const heard: Array<{ name: string; data: Float32Array }> = [];
  for (const { name, config } of TB303_PRESETS) {
    const { proc, send } = await startWorklet('db303', 'DB303', glue);
    const pending: Promise<void>[] = [];
    const synth = Object.assign(Object.create(DB303Synth.prototype) as InstanceType<typeof DB303Synth>, {
      workletNode: { port: { postMessage: (m: unknown) => { pending.push(send(m)); } } }, _disposed: false, _pendingParams: [], _sentParams: new Map<string, number>(),
    } as object);
    synth.applyConfig(synthPresetToInstrumentFields('TB303', config).tb303!);
    await Promise.all(pending);
    await send({ type: 'noteOn', note: 36, velocity: 90, slide: false });
    const data = new Float32Array(200 * 128);
    for (let block = 0; block < 200; block++) { const out = stereoOutputs(1, 128); proc.process([], out); data.set(out[0][0], block * 128); }
    heard.push({ name, data });
  }
  const energy = (a: Float32Array) => a.reduce((sum, v) => sum + v * v, 0);
  for (const { name, data } of heard) expect(Math.sqrt(energy(data) / data.length), name).toBeGreaterThan(0.01); // NaN fails too
  const alike = heard.flatMap((a, i) => heard.slice(i + 1)
    .filter((b) => Math.sqrt(energy(a.data.map((v, k) => v - b.data[k])) / (energy(a.data) + energy(b.data))) < 0.05)
    .map((b) => `${a.name} / ${b.name}`));
  expect(alike).toEqual([]);
}, 120000);

/** Seven chip arpeggio presets and every Space Laser preset were silent on a pad: the preset names only some fields, and the engine read the missing ones. */
import { describe, it, expect, beforeAll, vi } from 'vitest';
import { installRealWebAudio, resolveWorkletsFromPublic, servePublicToFetch } from '@/test/audio/realWebAudio';
import type { InstrumentConfig, SynthType } from '@typedefs/instrument';
import type { SynthPreset } from '@constants/synthPresets/types';
import { DEFAULT_CHIP_SYNTH, DEFAULT_SPACE_LASER } from '@typedefs/instrument';
import { CHIPSYNTH_PRESETS } from '@constants/synthPresets/chipsynth';
import { SPACE_LASER_PRESETS } from '@constants/synthPresets/spaceLaser';
import { getPresetsForSynthType } from '@constants/synthPresets/allPresets';
import { synthPresetToInstrumentFields } from '../synthPresetFields';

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
  beforeAll(() => { installRealWebAudio(); Object.assign(window, { isSecureContext: true }); resolveWorkletsFromPublic(); servePublicToFetch(); });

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
      if (edited) synth.applyConfig(structuredClone(config.chipSynth ?? config.spaceLaser));
      synth.triggerAttack('C4', 0.01, 0.9);
    };
    let data: Float32Array;
    if (config.synthType === 'SpaceLaser') { // its output is a native node, so the context is native too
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
});

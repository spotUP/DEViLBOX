/**
 * DUB-BUS-PRESETS: every factory preset applied through setDubBus reads back
 * field for field, and a user preset survives save -> load -> delete.
 */
import { describe, it, expect, beforeEach } from 'vitest';
import { useDrumPadStore } from '@/stores/useDrumPadStore';
import { useDubBusPresetStore } from '@/stores/useDubBusPresetStore';
import { DEFAULT_DUB_BUS, DUB_CHARACTER_PRESETS } from '@/types/dub';
import {
  DUB_BUS_FACTORY_PRESETS, DUB_BUS_NON_SOUND_FIELDS, dubBusMatches, dubBusSoundOf, resolveDubBusPreset,
} from '@/constants/dubBusPresets';

function reset(characterPreset: 'custom' | 'perry' = 'custom') {
  useDrumPadStore.setState({ dubBus: { ...DEFAULT_DUB_BUS, characterPreset }, dubBusStash: null });
  useDubBusPresetStore.setState({ userPresets: [] });
}

describe('Dub Bus whole-bus presets', () => {
  beforeEach(() => reset());

  it('has distinct names and settings', () => {
    const names = DUB_BUS_FACTORY_PRESETS.map((p) => p.name);
    expect(new Set(names).size).toBe(names.length);
    const sounds = DUB_BUS_FACTORY_PRESETS.map((p) => JSON.stringify(resolveDubBusPreset(p.settings)));
    expect(new Set(sounds).size).toBe(sounds.length);
  });

  // From a custom bus and from a character voicing: a preset sounds the same whatever came before.
  for (const start of ['custom', 'perry'] as const) {
    it.each(DUB_BUS_FACTORY_PRESETS.map((p) => [p.name, p] as const))(`%s applies fully from a ${start} bus`, (_name, preset) => {
      reset(start);
      useDrumPadStore.setState({ dubBus: { ...useDrumPadStore.getState().dubBus, ...(start === 'perry' ? DUB_CHARACTER_PRESETS.perry.overrides : {}), enabled: true, sidechainChannelIndex: 3 } });
      const sound = resolveDubBusPreset(preset.settings);
      useDrumPadStore.getState().setDubBus(sound);
      const bus = useDrumPadStore.getState().dubBus;
      expect(dubBusSoundOf(bus)).toEqual(sound);
      expect(dubBusMatches(bus, sound)).toBe(true);
      // Routing and performance fields are not sound: a preset leaves them alone.
      expect(bus.enabled).toBe(true);
      expect(bus.sidechainChannelIndex).toBe(3);
    });
  }

  it('never carries a non-sound field', () => {
    for (const p of DUB_BUS_FACTORY_PRESETS) {
      const sound = resolveDubBusPreset(p.settings) as unknown as Record<string, unknown>;
      for (const field of DUB_BUS_NON_SOUND_FIELDS) expect(sound).not.toHaveProperty(field);
    }
  });

  it('saves, loads and deletes a user preset', () => {
    const store = () => useDubBusPresetStore.getState();
    useDrumPadStore.getState().setDubBus({ echoIntensity: 0.33, springWet: 0.77, stereoWidth: 1.4 });
    const saved = dubBusSoundOf(useDrumPadStore.getState().dubBus);
    const id = store().savePreset('  My Bus  ', saved);
    expect(store().userPresets).toHaveLength(1);
    expect(store().userPresets[0].name).toBe('My Bus');

    useDrumPadStore.getState().setDubBus(resolveDubBusPreset(DUB_BUS_FACTORY_PRESETS[0].settings));
    expect(dubBusMatches(useDrumPadStore.getState().dubBus, saved)).toBe(false);

    const preset = store().userPresets.find((p) => p.id === id);
    expect(preset).toBeDefined();
    useDrumPadStore.getState().setDubBus(resolveDubBusPreset(preset!.settings));
    expect(dubBusSoundOf(useDrumPadStore.getState().dubBus)).toEqual(saved);

    // Persisted under its own versioned key.
    const raw = JSON.parse(localStorage.getItem('devilbox-dub-bus-presets') ?? '{}');
    expect(raw.version).toBe(1);
    expect(raw.state.userPresets[0].settings.springWet).toBe(0.77);

    store().deletePreset(id);
    expect(store().userPresets).toHaveLength(0);
  });
});

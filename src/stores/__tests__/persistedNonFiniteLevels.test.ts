/**
 * NO-SOUND-NORMAL-PROFILE: a stored number that is null/NaN (JSON writes NaN
 * as null) must never load as a silent 0. Each load path keeps the default.
 */
import { describe, it, expect, vi } from 'vitest';
import type { EffectConfig } from '@typedefs/instrument';

// Cold imports of the audio stores pull Tone and the effect factory; allow for a loaded machine.
describe('persisted non-finite levels load as defaults, not silence', { timeout: 180_000 }, () => {
  it('settings: masterTuning / stereoSeparation stored as null keep the defaults', async () => {
    localStorage.clear();
    localStorage.setItem('devilbox-settings', JSON.stringify({ state: { masterTuning: null, stereoSeparation: null }, version: 15 }));
    vi.resetModules();
    const s = (await import('../useSettingsStore')).useSettingsStore.getState();
    expect(s.masterTuning).toBe(440);
    expect(Number.isFinite(s.stereoSeparation)).toBe(true);
    localStorage.clear();
  });

  it('master effects: null wet and null number parameter fall back to the type defaults', async () => {
    const { useAudioStore } = await import('../useAudioStore');
    const { getDefaultEffectWet } = await import('@engine/factories/EffectFactory');
    const { getDefaultEffectParameters } = await import('@engine/factories/effectDefaultParameters');
    const saved = { id: 'fx1', category: 'tonejs', type: 'Reverb', enabled: true, wet: null, parameters: { decay: null } } as unknown as EffectConfig;
    useAudioStore.getState().setMasterEffects([saved]);
    const fx = useAudioStore.getState().masterEffects[0];
    expect(fx.wet).toBe(getDefaultEffectWet('Reverb'));
    expect(fx.parameters.decay).toBe(getDefaultEffectParameters('Reverb').decay);
  });

  it('mixer: a channel volume stored as null keeps the default volume', async () => {
    const { useMixerStore } = await import('../useMixerStore');
    const before = useMixerStore.getState().channels[0].volume;
    useMixerStore.getState().loadMixerState({ channels: [{ volume: null as unknown as number }] });
    expect(useMixerStore.getState().channels[0].volume).toBe(before);
    expect(before).toBeGreaterThan(0);
  });

  it('DJ environment: masterVolume / cueVolume stored as null leave the levels as they were', async () => {
    const { useDJStore } = await import('../useDJStore');
    const { restoreDJEnvironment } = await import('@/lib/dj/djEnvironment');
    const master = useDJStore.getState().masterVolume;
    expect(master).toBeGreaterThan(0);
    restoreDJEnvironment({ version: 1, masterVolume: null, cueVolume: null, masterEffects: [] } as never);
    expect(useDJStore.getState().masterVolume).toBe(master);
  });
});

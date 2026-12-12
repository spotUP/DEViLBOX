import { describe, it, expect, beforeEach, vi } from 'vitest';
import type { EffectConfig } from '@typedefs/instrument';

vi.mock('@/engine/tone/sidechainKey', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/engine/tone/sidechainKey')>()),
  classifyLoadedSong: vi.fn(async () => [{ role: 'bass' }, { role: 'lead' }, { role: 'percussion' }, { role: 'empty' }]),
  onSongChange: vi.fn(() => () => {}),
}));
vi.mock('@/engine/ChannelEffectsManager', () => ({
  getChannelEffectsManager: () => ({ getEffects: () => [], addEffect: () => {}, removeEffect: () => {} }),
}));

import { useAutoFxStore, applyAutoFx } from '../useAutoFxStore';
import { useAudioStore } from '../useAudioStore';
import { useMixerStore } from '../useMixerStore';
import { useFormatStore } from '../useFormatStore';

const fx = (id: string, type: string): EffectConfig =>
  ({ id, category: 'tonejs', type, enabled: true, wet: 42, parameters: { amount: 0.5 } }) as EffectConfig;

const flush = () => new Promise((r) => setTimeout(r, 0));
const types = (chain: EffectConfig[]) => chain.map((e) => e.type);

describe('useAutoFxStore', () => {
  beforeEach(() => {
    useAutoFxStore.setState({ enabled: false, saved: null });
    useMixerStore.setState(useMixerStore.getState().getInitialState());
    useAudioStore.getState().setMasterEffects([fx('user-master', 'Chorus')], 2.5);
    useAudioStore.getState().setMasterLimiterEnabled(false);
    useMixerStore.getState().loadChannelInsertPreset(3, [fx('user-ch3', 'Phaser')]);
    useFormatStore.setState({ sourceFileName: 'song.mod', songFormat: 'MOD', editorMode: 'classic' });
  });

  it('on: sets the song chains; off: puts the previous chains back exactly', async () => {
    const masterBefore = useAudioStore.getState().masterEffects;
    const ch3Before = useMixerStore.getState().channels[3].insertEffects;

    useAutoFxStore.getState().setEnabled(true);
    await flush();

    const audio = useAudioStore.getState();
    expect(types(audio.masterEffects)).toContain('Maximizer');
    expect(types(audio.masterEffects)).not.toContain('Chorus');
    expect(audio.masterLimiterEnabled).toBe(true);
    // Each role chain is master effects aimed at that role's channels (one
    // isolation slot per role), never per-channel inserts.
    const aimedAt = (chs: number[]) =>
      types(audio.masterEffects.filter((e) => JSON.stringify(e.selectedChannels) === JSON.stringify(chs)));
    expect(aimedAt([0])).toEqual(['EQ8Band', 'TapeSaturation', 'Compressor']);
    expect(aimedAt([1])).toEqual(['EQ8Band', 'PingPongDelay']);
    expect(aimedAt([2])).toEqual(['Compressor', 'EQ8Band']);
    expect(aimedAt([3])).toEqual([]);
    // Role effects carry the role name so the master list can say what they are for.
    expect(audio.masterEffects.filter((e) => e.selectedChannels).every((e) => e.label && e.label.length > 0)).toBe(true);
    expect(audio.masterEffects.filter((e) => !e.selectedChannels).every((e) => e.label === undefined)).toBe(true);
    const channels = useMixerStore.getState().channels;
    expect(channels[0].insertEffects).toEqual([]);
    expect(types(channels[3].insertEffects)).toEqual(['Phaser']);
    expect(new Set(audio.masterEffects.map((e) => e.id)).size).toBe(audio.masterEffects.length);

    useAutoFxStore.getState().setEnabled(false);

    const after = useAudioStore.getState();
    expect(after.masterEffects).toEqual(masterBefore);
    expect(after.presetGainCompensationDb).toBe(2.5);
    expect(after.masterLimiterEnabled).toBe(false);
    const restored = useMixerStore.getState().channels;
    expect(restored[3].insertEffects).toEqual(ch3Before);
    expect(restored[0].insertEffects).toEqual([]);
    expect(restored[1].insertEffects).toEqual([]);
    expect(useAutoFxStore.getState().saved).toBeNull();
  });

  it('a re-analysis of the same song keeps the tweaks made to an auto chain', async () => {
    useAutoFxStore.getState().setEnabled(true);
    await flush();
    const id = useAudioStore.getState().masterEffects[0].id;
    useAudioStore.getState().removeMasterEffect(id);
    const count = useAudioStore.getState().masterEffects.length;

    await applyAutoFx(); // what a pattern edit triggers
    expect(useAudioStore.getState().masterEffects).toHaveLength(count);

    useFormatStore.setState({ sourceFileName: 'other.xm', songFormat: 'XM' });
    await applyAutoFx(); // another song
    const xm = useAudioStore.getState().masterEffects;
    expect(types(xm.filter((e) => !e.selectedChannels))).toEqual(['EQ8Band', 'EQ8Band', 'Exciter', 'Compressor', 'Clipper', 'Maximizer']);
    expect(xm.filter((e) => e.selectedChannels).length).toBeGreaterThan(0);
  });

  it('re-plans once the song family arrives after the patterns (reload with Auto on)', async () => {
    // Session restore: patterns first, format store still empty -> family 'other'.
    useFormatStore.setState({ sourceFileName: null, songFormat: null, editorMode: 'classic' });
    useAutoFxStore.getState().setEnabled(true);
    await flush();
    const early = types(useAudioStore.getState().masterEffects);
    const setSpy = vi.spyOn(useAudioStore.getState(), 'setMasterEffects');

    // The format store fills in later: Amiga MOD. One apply, for the new family.
    useFormatStore.setState({ sourceFileName: 'song.mod' });
    useFormatStore.setState({ songFormat: 'MOD' });
    await new Promise((r) => setTimeout(r, 600));
    const late = types(useAudioStore.getState().masterEffects);
    const applies = setSpy.mock.calls.length;
    useAutoFxStore.getState().setEnabled(false);

    const { planAutoFx } = await import('@/lib/autoFx/autoFxPlan');
    const roles = ['bass', 'lead', 'percussion', 'empty'] as never;
    const masterOf = (family: 'amiga' | 'other') => types(planAutoFx({ family, bpm: 125, roles, subroles: [] }).master as EffectConfig[]);
    expect(masterOf('amiga')).not.toEqual(masterOf('other'));
    expect(early.slice(-masterOf('other').length)).toEqual(masterOf('other'));
    expect(late.slice(-masterOf('amiga').length)).toEqual(masterOf('amiga'));
    expect(applies).toBe(1);
    setSpy.mockRestore();
  });

  it('does nothing when turned off before the analysis ends', async () => {
    useAutoFxStore.getState().setEnabled(true);
    useAutoFxStore.getState().setEnabled(false);
    await flush();
    expect(types(useAudioStore.getState().masterEffects)).toEqual(['Chorus']);
  });
});

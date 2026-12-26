/**
 * MASTER-FX-AUTOFX-ORPHAN: a Global lane on a user master effect must drive
 * that same effect again after Auto FX is turned on and off. Plan D6 rebinds
 * a lane whose effect left the chain to the first effect of the same type,
 * which on the way back picked the wrong user effect when the chain held two
 * of one type (and on the way in, an auto role effect aimed at some channels).
 */
import { describe, it, expect, beforeEach, vi } from 'vitest';
import type { EffectConfig } from '@typedefs/instrument';

vi.mock('@/engine/tone/sidechainKey', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/engine/tone/sidechainKey')>()),
  classifyLoadedSong: vi.fn(async () => [{ role: 'bass' }, { role: 'lead' }, { role: 'percussion' }, { role: 'empty' }]),
  onSongChange: vi.fn(() => () => {}),
}));
vi.mock('@/engine/tone/ChannelRoutedEffects', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/engine/tone/ChannelRoutedEffects')>()),
  refreshChannelIsolation: vi.fn(async () => ({ engine: {}, reason: null })),
}));
vi.mock('@/engine/ChannelEffectsManager', () => ({
  getChannelEffectsManager: () => ({ getEffects: () => [], addEffect: () => {}, removeEffect: () => {} }),
}));

import { useAutoFxStore } from '../useAutoFxStore';
import { useAudioStore } from '../useAudioStore';
import { useAutomationStore } from '../useAutomationStore';
import { useFormatStore } from '../useFormatStore';
import { targetsChannels } from '@/engine/tone/sidechainKey';
import { updateMasterEffect } from '@/bridge/handlers/writeHandlers';

const fx = (id: string, type: string): EffectConfig =>
  ({ id, category: 'tonejs', type, enabled: true, wet: 100, parameters: {} }) as EffectConfig;
const flush = () => new Promise((r) => setTimeout(r, 0));

describe('Auto FX keeps Global lane bindings', () => {
  beforeEach(() => {
    useAutoFxStore.setState({ enabled: false, saved: null });
    useAutomationStore.getState().reset();
    useAudioStore.getState().setMasterEffects([fx('user-comp-a', 'Compressor'), fx('user-comp-b', 'Compressor')], 0);
    useFormatStore.setState({ sourceFileName: 'song.mod', songFormat: 'MOD', editorMode: 'classic' });
  });

  it('a lane on the second of two same-type user effects drives it again after Auto off', async () => {
    const id = useAutomationStore.getState().addCurve('p0', -1, 'masterFx.user-comp-b.threshold');
    const param = () => useAutomationStore.getState().curves.find((c) => c.id === id)?.parameter;

    useAutoFxStore.getState().setEnabled(true);
    await flush();
    // While Auto is on the lane follows the plan D6 rebind into the auto chain.
    expect(param()).toMatch(/^masterFx\.auto-fx-/);

    useAutoFxStore.getState().setEnabled(false);
    expect(param()).toBe('masterFx.user-comp-b.threshold');
  });

  it('a lane whose type the auto chain lacks stays on the user effect and works after Auto off', async () => {
    useAudioStore.getState().setMasterEffects([fx('user-chorus', 'Chorus')], 0);
    const id = useAutomationStore.getState().addCurve('p0', -1, 'masterFx.user-chorus.depth');
    useAutoFxStore.getState().setEnabled(true);
    await flush();
    useAutoFxStore.getState().setEnabled(false);
    expect(useAutomationStore.getState().curves.find((c) => c.id === id)?.parameter).toBe('masterFx.user-chorus.depth');
  });

  it('an MCP null channelRole (JSON has no undefined) leaves the effect on the whole mix', async () => {
    updateMasterEffect({ effectId: 'user-comp-a', updates: { channelRole: null } });
    await new Promise((r) => setTimeout(r, 50)); // the store write lands on the next frame
    const comp = useAudioStore.getState().masterEffects.find((e) => e.id === 'user-comp-a');
    expect(comp && targetsChannels(comp)).toBe(false);
  });
});

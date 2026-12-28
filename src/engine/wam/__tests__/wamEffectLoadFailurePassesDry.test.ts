/**
 * A WAM master effect whose plugin fails to load (network, CDN, bad module) at
 * wet 100% left dry gain at 0 with no plugin on the wet path: the whole master
 * chain went silent while the console claimed "dry passthrough".
 */
import { describe, it, expect, vi } from 'vitest';

vi.mock('tone', () => {
  class Gain {
    gain: { value: number };
    constructor(v = 1) { this.gain = { value: v }; }
    connect() { return this; }
    disconnect() { return this; }
    dispose() { return this; }
  }
  class ToneAudioNode {}
  return { Gain, ToneAudioNode };
});
vi.mock('@/utils/audio-context', () => ({
  getDevilboxAudioContext: () => ({}),
  getNativeAudioNode: (n: unknown) => n,
}));
vi.mock('../WAMSynth', () => ({
  WAMSynth: { initializeHost: () => Promise.reject(new Error('host unreachable')) },
}));

import { WAMEffectNode } from '../WAMEffectNode';
import { usePluginPermissionStore } from '@/stores/usePluginPermissionStore';

type Gains = { dryGain: { gain: { value: number } }; wetGain: { gain: { value: number } } };

describe('WAM effect whose plugin fails to load', () => {
  it('passes the dry signal at wet 100% and stays dry when wet is set again', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    usePluginPermissionStore.getState().allow('https://example.invalid/plugin/dist/index.js');
    const node = new WAMEffectNode({ moduleUrl: 'https://example.invalid/plugin/dist/index.js', wet: 1 });
    await node.ensureInitialized();
    const g = node as unknown as Gains;
    expect(node.isInitialized).toBe(false);
    expect(g.dryGain.gain.value).toBe(1);
    expect(g.wetGain.gain.value).toBe(0);
    node.setWet(1);
    expect(g.dryGain.gain.value).toBe(1);
    expect(g.wetGain.gain.value).toBe(0);
    expect(warn.mock.calls[0]?.[1]).toBeInstanceOf(Error);
    warn.mockRestore();
  });
});

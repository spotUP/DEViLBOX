/**
 * A routed sidechain effect taps its key channel ONCE per rebuild.
 *
 * Owner report (2026-12-09): AHX song, Chip Metal with the Drums channel
 * deselected on every effect - only the drums were heard. The rebuild re-tapped
 * every consumer channel after wireMasterSidechain had already tapped it; the
 * second tap overwrote the first in the map and leaked it, still feeding the
 * drums into the mix and the compressor key. Every rebuild added one more copy:
 * the drums grew louder and ducked the routed channels away.
 */
import { describe, it, expect, vi } from 'vitest';
import * as Tone from 'tone';
import { ChannelRoutedEffectsManager, setPlayingIsolationEngine } from '../ChannelRoutedEffects';

const scInput = {} as AudioNode;
let mgrRef: ChannelRoutedEffectsManager | null = null;
const wireMasterSidechain = vi.fn(async () => { await mgrRef!.addSidechainTap(0, scInput); });
vi.mock('../MasterEffectsChain', () => ({
  wireMasterSidechain, releaseSidechainTap: vi.fn(), getPostEffectsInput: () => null,
}));
const scNode = { getSidechainInput: () => ({}), input: {}, output: {}, connect: vi.fn(), disconnect: vi.fn(), dispose: vi.fn() };
vi.mock('../../factories/EffectFactory', () => ({ createEffect: vi.fn(async () => scNode) }));
vi.mock('../connectAudio', () => ({ connectAudio: vi.fn() }));
vi.mock('../masterFxGraph', () => ({
  assembleMasterFxGraph: vi.fn(() => ({ input: {}, output: {}, chain: [], bassLocked: [], owned: [] })),
}));

describe('routed sidechain key tap', () => {
  it('takes one isolation slot for the key channel per rebuild, never a leaked second', async () => {
    const mgr = new ChannelRoutedEffectsManager({} as unknown as Tone.Gain);
    mgrRef = mgr;
    const live = new Set<number>();
    const engine = {
      isAvailable: () => true,
      getWorkletNode: () => worklet,
      getAudioContext: () => ({ createGain: () => ({ gain: { value: 1 }, connect: vi.fn(), disconnect: vi.fn() }) }),
      addIsolation: vi.fn((slot: number) => { live.add(slot); }),
      removeIsolation: vi.fn((slot: number) => { live.delete(slot); }),
    };
    const worklet = { connect: vi.fn(), disconnect: vi.fn(), port: { postMessage: vi.fn() } };
    const cfg = { id: 'sc', category: 'tonejs', type: 'SidechainCompressor', enabled: true, wet: 100, parameters: { sidechainSource: 0 } };
    setPlayingIsolationEngine(engine as never);
    const routed = new Map([1, 2, 3].map(c => [c, [cfg as never]]));
    for (let i = 0; i < 3; i++) await mgr.rebuild(new Map(), engine as never, routed);
    // One effect slot (ch2-4) + one key tap (ch1): any more is a leaked tap.
    expect([...live].sort()).toEqual([0, 1]);
  });
});

/**
 * LEAKS-3-SITES (2026-11-29): owners that dropped a worklet without the full
 * disconnect() that frees its keepalive (see workletKeepalive.ts).
 *
 * - FurnaceChipEngine: the singleton is replaced when the AudioContext changes;
 *   the old instance's worklet stayed wired to the old destination.
 * - VSTBridgeSynth: dispose() during the WASM fetch, then the node was built
 *   after dispose and never disconnected.
 * MAMEBaseSynth already checks _disposed after its fetch and disconnects in dispose().
 */
import { describe, it, expect, beforeAll, vi } from 'vitest';
import { installRealWebAudio } from '@/test/audio/realWebAudio';
import { installDestinationFeeders, destinationFeeders } from '../destinationFeeders';
import { connectKeepalive } from '../workletKeepalive';

const h = vi.hoisted(() => ({
  current: null as BaseAudioContext | null,
  release: null as ((v: { wasmBinary: ArrayBuffer; jsCode: string }) => void) | null,
  createNode: vi.fn(),
}));

vi.mock('@/utils/audio-context', async (orig) => ({
  ...(await orig<Record<string, unknown>>()),
  getDevilboxAudioContext: () => h.current,
  getNativeContext: (c: unknown) => c,
}));

vi.mock('../../vstbridge/vstbridge-loader', () => ({
  ensureVSTBridgeLoaded: () => new Promise((r) => { h.release = r; }),
  createVSTBridgeNode: h.createNode,
}));

const feedersOf = (ctx: BaseAudioContext): AudioNode[] =>
  destinationFeeders().find((g) => g.destination === ctx.destination)?.nodes.map((n) => n.node) ?? [];

describe('worklet owners free their keepalive', () => {
  beforeAll(() => {
    installRealWebAudio();
    installDestinationFeeders(AudioNode.prototype as unknown as Record<string, unknown>);
  });

  it('FurnaceChipEngine unwires the old worklet when the AudioContext changes', async () => {
    const { FurnaceChipEngine } = await import('@engine/chips/FurnaceChipEngine');
    const ctxA = new OfflineAudioContext(2, 128, 48000);
    const ctxB = new OfflineAudioContext(2, 128, 48000);
    h.current = ctxA;
    const engine = FurnaceChipEngine.getInstance() as unknown as {
      nativeContext: BaseAudioContext | null; workletNode: AudioNode | null;
    };
    const node = ctxA.createGain(); // stands in for the worklet node
    connectKeepalive(node, ctxA);
    engine.nativeContext = ctxA;
    engine.workletNode = node;
    expect(feedersOf(ctxA).length).toBe(1);

    h.current = ctxB;
    expect(FurnaceChipEngine.getInstance()).not.toBe(engine);
    expect(feedersOf(ctxA)).toEqual([]);
  });

  it('VSTBridgeSynth disposed during load never builds its worklet', async () => {
    const { VSTBridgeSynth } = await import('../../vstbridge/VSTBridgeSynth');
    h.current = new OfflineAudioContext(2, 128, 48000);
    const synth = new VSTBridgeSynth({ id: 'Test' } as never);
    synth.dispose();
    h.release!({ wasmBinary: new ArrayBuffer(0), jsCode: '' });
    await synth.ensureInitialized();
    expect(h.createNode).not.toHaveBeenCalled();
  });
});

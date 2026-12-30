/**
 * GIG-DJ-LPF (2026-11-28): the deck filter knob on the low-pass side had no
 * effect (filterLPF.frequency read 288 Hz, band levels unchanged); the
 * high-pass side worked. The scratch capture is wired inline after the LPF
 * through getNativeAudioNode(filter), which unwraps a Tone node's INPUT first:
 * it tapped the LPF's input and disconnected the LPF's output, so every deck
 * source skipped the low-pass. Renders a real DeckEngine offline (scratch
 * buffer loaded) and measures the bands at knob +0.8.
 */
import { describe, it, expect, vi } from 'vitest';

vi.mock('@/engine/ToneEngine', () => ({
  getToneEngine: () => ({ setInstrumentOutputOverride: () => {}, preloadInstruments: async () => {}, ensureWASMSynthsReady: async () => {}, rerouteNativeEngine: () => {} }),
}));

import { installRealWebAudio, resolveWorkletsFromPublic, servePublicToFetch, audioLoadsSettled } from '@/test/audio/realWebAudio';
import { rmsDb, SR } from '@/test/audio/masterChainRig';

const BANDS = [100, 2500, 8000];
const SEGMENT = Math.round(SR * 0.6);

async function gains(position: number): Promise<Record<number, number>> {
  installRealWebAudio(); resolveWorkletsFromPublic(); servePublicToFetch();
  const Tone = await import('tone');
  const n = SEGMENT * BANDS.length;
  const ctx = new OfflineAudioContext(2, n, SR);
  Tone.setContext(ctx as never);
  const { DeckEngine } = await import('../DeckEngine');
  const out = new Tone.Gain(1);
  out.connect(Tone.getDestination().input as never);
  const deck = new DeckEngine({ id: 'A', outputNode: out });
  // The player is started here without deck.play(), so the deck counts as stopped: silent for 2.5 s, it would leave the mixer.
  // On a loaded machine the loads below take longer than that and the render was silence.
  (await import('@/engine/audio/signalPresence'))._setSoundingForTest(true);
  await audioLoadsSettled(400, 20000);
  // the bug lived in the scratch capture's wiring: it must be in the chain
  expect((deck as unknown as { scratchBufferReady: boolean }).scratchBufferReady).toBe(true);
  deck.setFilterPosition(position);
  const dry = new Float32Array(n);
  const a = 10 ** (-30 / 20);
  BANDS.forEach((hz, b) => { for (let i = 0; i < SEGMENT; i++) dry[b * SEGMENT + i] = a * Math.sin(2 * Math.PI * hz * i / SR); });
  const buf = ctx.createBuffer(2, n, SR);
  buf.copyToChannel(dry, 0); buf.copyToChannel(dry, 1);
  const player = (deck.audioPlayer as unknown as { player: InstanceType<typeof Tone.Player> }).player;
  player.buffer = new Tone.ToneAudioBuffer(buf as never);
  player.start(0);
  const wet = (await ctx.startRendering()).getChannelData(0);
  const g: Record<number, number> = {};
  BANDS.forEach((hz, b) => {
    const from = b * SEGMENT + Math.round(SR * 0.2), to = (b + 1) * SEGMENT;
    g[hz] = rmsDb(wet, from, to) - rmsDb(dry, from, to);
  });
  return g;
}

describe('the DJ deck filter knob on the low-pass side', () => {
  it('at +0.8 cuts 2.5 kHz and 8 kHz hard and keeps 100 Hz', async () => {
    const lp = await gains(0.8);
    expect(lp[8000], JSON.stringify(lp)).toBeLessThan(-20);
    expect(lp[2500], JSON.stringify(lp)).toBeLessThan(-10);
    expect(Math.abs(lp[100]), JSON.stringify(lp)).toBeLessThan(3);
  }, 600_000);
});

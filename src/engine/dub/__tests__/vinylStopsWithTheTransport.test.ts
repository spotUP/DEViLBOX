import { describe, it, expect, vi, beforeAll, afterAll } from 'vitest';
import { loadDubBus, makeDubBusRig, rmsBetween, toDb, releaseDubBusRigClock } from '@/test/audio/dubBusRig';

/**
 * "the vinyl noise should stop when the song is not playing" (2026-12-05).
 *
 * The real bus, rendered offline, with nothing fed in: everything on the
 * vinyl output is the record's own surface noise. It must sound while the
 * transport plays and fall silent (after a short fade) once it stops.
 */
vi.mock('@/hooks/drumpad/useMIDIPadRouting', () => ({ getDrumPadEngine: () => null }));

// Imported after the rig installs real Web Audio: the store pulls in Tone.
let useTransportStore: typeof import('@/stores/useTransportStore').useTransportStore;
beforeAll(async () => {
  await loadDubBus();
  ({ useTransportStore } = await import('@/stores/useTransportStore'));
}, 120_000);
afterAll(() => {
  releaseDubBusRigClock();
  useTransportStore.setState({ isPlaying: false });
});

const SECONDS = 3;
const STOP_AT = 1.5;

describe('dub bus vinyl follows the transport', () => {
  it('makes surface noise while playing and none once stopped', async () => {
    useTransportStore.setState({ isPlaying: false });
    const rig = await makeDubBusRig(SECONDS);
    rig.node<GainNode>('vinylOutputNode').connect(rig.ctx.destination);
    const out = await rig.render([
      { at: 0, run: () => { rig.bus.setSettings({ ...rig.bus.getSettings(), enabled: true }); rig.bus.setVinylLevel(8); } },
      { at: 0.05, run: () => useTransportStore.setState({ isPlaying: true }) },
      { at: STOP_AT, run: () => useTransportStore.setState({ isPlaying: false }) },
    ]);
    const playingDb = toDb(rmsBetween(out, 0.4, STOP_AT));
    const stoppedDb = toDb(rmsBetween(out, STOP_AT + 0.3, SECONDS));
    // Measured 2026-12-05: playing -51.5 dB, stopped -110.2 dB.
    expect(playingDb).toBeGreaterThan(-70);
    expect(stoppedDb).toBeLessThan(-100);
    rig.bus.dispose();
  }, 120_000);
});

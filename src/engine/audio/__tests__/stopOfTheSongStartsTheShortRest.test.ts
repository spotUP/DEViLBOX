/**
 * Owner, 2026-12-29: after Stop the effects rest "until it is silent", not for a minute. The short window holds
 * only if nothing on the way through Stop asks for the long one again: the real transport store and the real
 * ToneEngine run a Play and a Stop here, and the window in force is read afterwards.
 */
import { beforeAll, describe, it, expect, vi } from 'vitest';
import { warmEngineModules, WARM_ENGINE_TIMEOUT_MS } from '@engine/__tests__/offlineEngineRender';
import { installRealWebAudio, resolveWorkletsFromPublic, servePublicToFetch, audioLoadsSettled, realDelay } from '@/test/audio/realWebAudio';
import type { InstrumentConfig } from '@typedefs/instrument';

beforeAll(warmEngineModules, WARM_ENGINE_TIMEOUT_MS);

describe('Stop of the song', () => {
  it('leaves the master on the short rest window; a key puts the minute back; Stop again shortens it again', async () => {
    vi.resetModules();
    installRealWebAudio(); resolveWorkletsFromPublic(); servePublicToFetch();
    const { getInitialConfig } = await import('@stores/instrument/presetOps');
    const { useInstrumentStore } = await import('@stores/useInstrumentStore');
    const { useTransportStore } = await import('@stores/useTransportStore');
    const { getToneEngine } = await import('@engine/ToneEngine');
    const idle = await import('@engine/audio/masterIdle');
    const engine = getToneEngine();
    vi.spyOn(engine as unknown as { isContextActuallyRunning(): boolean }, 'isContextActuallyRunning').mockReturnValue(true);
    const cfg = { ...getInitialConfig('Synth'), id: 1, name: 'Synth' } as InstrumentConfig;
    useInstrumentStore.setState({ instruments: [cfg] });
    await engine.preloadInstruments([cfg]);
    await audioLoadsSettled();
    expect(idle.masterIdleWindowMs(), 'before any Stop: the minute').toBe(idle.MASTER_IDLE_MS);

    const playAndStop = async () => {
      useTransportStore.setState({ isPlaying: true });
      await realDelay(50);
      engine.triggerNote(cfg.id, 'C3', 0.1, 0, 1, cfg, false, false, 0);
      expect(idle.masterIdleWindowMs(), 'while it plays').toBe(idle.MASTER_IDLE_MS);
      useTransportStore.setState({ isPlaying: false });
      engine.stop();
      await realDelay(300); // the release fades and their timers
    };
    await playAndStop();
    expect(idle.masterIdleWindowMs(), 'after Stop').toBe(idle.MASTER_REST_MS);

    // Settings that the mixer and the editors write after Stop keep the short window.
    engine.setMasterVolume(-3);
    engine.setChannelVolume(0, -6);
    expect(idle.masterIdleWindowMs(), 'after settings were written').toBe(idle.MASTER_REST_MS);

    engine.triggerNote(cfg.id, 'E3', 0.1, 0, 1, cfg, false, false, 0); // a key
    expect(idle.masterIdleWindowMs(), 'after a key').toBe(idle.MASTER_IDLE_MS);

    await playAndStop();
    expect(idle.masterIdleWindowMs(), 'after the second Stop').toBe(idle.MASTER_REST_MS);
    engine.releaseAll();
  }, 120_000);
});

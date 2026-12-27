/**
 * MASTER-FX-ALWAYS-ON (owner, 2026-12-27: "why is master fx always flicked on?"): the quick switch was
 * not remembered, so a reload turned it on over the chain Auto effects makes for every song.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';

const slots = vi.hoisted(() => ({ routed: [] as Map<number, unknown[]>[] }));

vi.mock('@/engine/ToneEngine', () => {
  const engine = {
    releaseAll: vi.fn(), disposeAllInstruments: vi.fn(), preloadInstruments: vi.fn(async () => {}),
    invalidateInstrument: vi.fn(), setBPM: vi.fn(), ensureInstrumentReady: vi.fn(),
    masterEffectsInput: {}, setChannelStripDestination: vi.fn(), updateMasterEffectParams: vi.fn(),
  };
  return { getToneEngine: () => engine };
});
vi.mock('@/stores/useNotificationStore', () => ({ notify: { success: vi.fn(), error: vi.fn(), warning: vi.fn(), info: vi.fn() } }));
vi.mock('@/engine/tone/sidechainKey', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/engine/tone/sidechainKey')>()),
  classifyLoadedSong: vi.fn(async () => [{ role: 'bass' }, { role: 'lead' }]),
}));
vi.mock('@/engine/tone/ChannelRoutedEffects', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/engine/tone/ChannelRoutedEffects')>()),
  refreshChannelIsolation: async () => ({ engine: {}, reason: null }),
  getChannelRoutedEffectsManager: () => ({
    setStripRouter: () => {},
    rebuild: async (_inserts: unknown, _engine: unknown, routed: Map<number, unknown[]>) => { slots.routed.push(routed); },
  }),
}));

/** A page load: every module starts again, the browser's storage stays. */
async function loadPage() {
  vi.resetModules();
  const { setDevilboxAudioContext } = await import('@/utils/audio-context');
  setDevilboxAudioContext({ sampleRate: 44100, currentTime: 0 } as unknown as AudioContext);
  const { useAudioStore, selectMasterFxSwitchOn } = await import('@/stores/useAudioStore');
  const { useAutoFxStore, applyAutoFx } = await import('@/stores/useAutoFxStore');
  const { applySong } = await import('@/lib/song/applySong');
  const { rebuildWasmEffectsNow } = await import('@/stores/useMixerStore');
  return {
    audio: useAudioStore, autoFx: useAutoFxStore,
    switchOn: () => selectMasterFxSwitchOn(useAudioStore.getState()),
    openSong: async () => {
      await applySong({
        instruments: [], patterns: [], order: [], bpm: 125, speed: 6, metadata: { name: 'song' },
        originalModuleData: null, engine: {} as never, preload: false,
      }, 'import');
      await applyAutoFx();
    },
    /** Effects the engine is given for the channels. */
    heard: async () => {
      await rebuildWasmEffectsNow();
      return [...slots.routed.at(-1)!.values()].flat().length;
    },
  };
}

describe('the Master FX switch', () => {
  beforeEach(() => { localStorage.clear(); slots.routed.length = 0; });

  it('stays off over a reload and new songs with Auto on, and is heard again once turned on', async () => {
    const before = await loadPage();
    before.autoFx.getState().setEnabled(true);
    await before.openSong();
    expect(before.switchOn()).toBe(true);
    before.audio.getState().setMasterEffectsBypassed(true);

    const page = await loadPage();
    expect(page.autoFx.getState().enabled).toBe(true);
    for (let i = 0; i < 2; i++) {
      await page.openSong();
      expect(page.audio.getState().masterEffects.length).toBeGreaterThan(0);
      expect(page.switchOn()).toBe(false);
      expect(await page.heard()).toBe(0);
    }

    page.audio.getState().setMasterEffectsBypassed(false);
    expect(page.switchOn()).toBe(true);
    expect(await page.heard()).toBeGreaterThan(0);
    expect((await loadPage()).audio.getState().masterEffectsBypassed).toBe(false);
  });
});

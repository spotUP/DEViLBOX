/**
 * With Auto effects on, a song's own master effects survive the automatic chain
 * (AUTO-FX-DROPS-MASTER-EQ, 2026-12-23): opening a saved song set its chain and the next
 * apply replaced it whole, so the EQ stored in the song was gone.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import type { EffectConfig } from '@typedefs/instrument';

vi.mock('@/engine/ToneEngine', () => {
  const engine = {
    releaseAll: vi.fn(), disposeAllInstruments: vi.fn(), preloadInstruments: vi.fn(async () => {}),
    invalidateInstrument: vi.fn(), setBPM: vi.fn(), ensureInstrumentReady: vi.fn(),
  };
  return { getToneEngine: () => engine };
});
vi.mock('@/stores/useNotificationStore', () => ({ notify: { success: vi.fn(), error: vi.fn(), warning: vi.fn(), info: vi.fn() } }));
vi.mock('@/engine/tone/sidechainKey', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/engine/tone/sidechainKey')>()),
  classifyLoadedSong: vi.fn(async () => [{ role: 'bass' }, { role: 'lead' }]),
}));

import { applySong, type SongSource, type SongToApply } from '@/lib/song/applySong';
import { useAudioStore } from '@/stores/useAudioStore';
import { useAutoFxStore, applyAutoFx } from '@/stores/useAutoFxStore';
import { setDevilboxAudioContext } from '@/utils/audio-context';

setDevilboxAudioContext({ sampleRate: 44100, currentTime: 0 } as unknown as AudioContext);

const fx = (id: string, type = 'Fil4EQ'): EffectConfig =>
  ({ id, category: 'tonejs', type, enabled: true, wet: 100, parameters: { amount: 0.5 } }) as EffectConfig;

const song = (extras?: SongToApply['extras']): SongToApply => ({
  instruments: [], patterns: [], order: [], bpm: 125, speed: 6, metadata: { name: 'song' },
  originalModuleData: null, engine: {} as SongToApply['engine'], extras, preload: false,
});
const open = (source: SongSource, extras?: SongToApply['extras']) => applySong(song(extras), source);

const chain = () => useAudioStore.getState().masterEffects;
const isAuto = (e: EffectConfig) => e.id.startsWith('auto-fx-');
const own = () => chain().filter((e) => !isAuto(e)).map((e) => e.id);
const gain = () => useAudioStore.getState().presetGainCompensationDb;
const flush = () => new Promise((r) => setTimeout(r, 0));

describe('Auto effects and a song with master effects of its own', () => {
  beforeEach(async () => {
    useAutoFxStore.getState().setEnabled(false);
    useAudioStore.getState().setMasterEffects([fx('before-auto', 'Chorus')], 2.5);
    useAutoFxStore.getState().setEnabled(true);
    await flush();
    expect(chain().length).toBeGreaterThan(0);
    expect(own()).toEqual([]); // turning Auto on replaces the chain that is there
  });
  afterEach(() => useAutoFxStore.getState().setEnabled(false));

  it('keeps them, with the automatic chain behind them, also when the same song is opened again', async () => {
    const autoGain = gain();
    for (let i = 0; i < 2; i++) {
      await open('project', { masterEffects: [fx('song-eq')], masterGainCompensationDb: 3 });
      await applyAutoFx();
      expect(own()).toEqual(['song-eq']);
      expect(isAuto(chain()[0])).toBe(false);
      expect(chain().some(isAuto)).toBe(true);
      expect(gain()).toBeCloseTo(autoGain + 3);
    }
  });

  it('turning Auto off leaves the song its own effects, with the edits made meanwhile', async () => {
    await open('project', { masterEffects: [fx('song-eq')], masterGainCompensationDb: 3 });
    await applyAutoFx();
    useAudioStore.getState().updateMasterEffect('song-eq', { enabled: false });
    useAutoFxStore.getState().setEnabled(false);
    expect(chain().map((e) => [e.id, e.enabled])).toEqual([['song-eq', false]]);
    expect(gain()).toBe(3);
  });

  it('they leave with the song, and Auto off then gives back the chain from before Auto', async () => {
    const autoGain = gain();
    await open('project', { masterEffects: [fx('song-eq')], masterGainCompensationDb: 3 });
    await applyAutoFx();
    await open('import');
    expect(own()).toEqual([]);
    expect(gain()).toBeCloseTo(autoGain);
    await applyAutoFx();
    expect(own()).toEqual([]);
    useAutoFxStore.getState().setEnabled(false);
    expect(chain().map((e) => e.id)).toEqual(['before-auto']);
    expect(gain()).toBe(2.5);
  });

  it('a page reload keeps them, and Auto off still leaves them', async () => {
    await open('project', { masterEffects: [fx('song-eq')], masterGainCompensationDb: 3 });
    await applyAutoFx();
    const session = [...chain()];
    await open('recovery', { masterEffects: session, masterGainCompensationDb: gain() });
    await applyAutoFx();
    expect(own()).toEqual(['song-eq']);
    useAutoFxStore.getState().setEnabled(false);
    expect(chain().map((e) => e.id)).toEqual(['song-eq']);
    expect(gain()).toBe(3);
  });
});

describe('Auto effects off and a song with master effects of its own', () => {
  beforeEach(() => {
    useAutoFxStore.getState().setEnabled(false);
    useAudioStore.getState().setMasterEffects([], 0);
  });

  it('they leave with the song, an effect the user added stays', async () => {
    await open('project', { masterEffects: [fx('song-eq')], masterGainCompensationDb: 3 });
    expect(own()).toEqual(['song-eq']);
    useAudioStore.getState().addMasterEffect('Chorus');
    await open('import');
    expect(chain().map((e) => e.type)).toEqual(['Chorus']);
    expect(gain()).toBe(0);
  });

  it('a chain the user made is kept by an import', async () => {
    useAudioStore.getState().setMasterEffects([fx('mine', 'Chorus')], 2.5);
    await open('import');
    expect(own()).toEqual(['mine']);
    expect(gain()).toBe(2.5);
  });
});

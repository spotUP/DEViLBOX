/**
 * PT-1210 REACHABILITY (owner-required, plan "Tests per item"): the real <DJView /> mounts the real
 * useDJKeyboardHandler, registered on the real KeyboardRouter. Space fired on window must change the
 * focus deck's play state. Proves the handler is wired into the view, not only that the switch works.
 * F10 changes patternLoopStart through the real DJActions.cycleDeckPatternLoop.
 *
 * Mocked: only what jsdom cannot run (engine, workers, canvases, heavy leaf widgets), same set as
 * djViewFitsEveryCommonResolution.test.tsx. DJActions is real; togglePlay is observed, not replaced.
 */
import '@/engine/dj/DJEngine'; // the mock first, alone: it must be registered before the store/engine import cycle starts
import { describe, it, expect, vi, beforeAll, afterEach } from 'vitest';
import { render, cleanup, waitFor } from '@testing-library/react';

const { deepStub, leaf } = vi.hoisted(() => {
  const make = (): unknown => new Proxy(function stub() { /* callable */ }, {
    get: (_t, key) => (key === 'then' ? undefined : key === Symbol.toPrimitive ? () => 0 : make()),
    apply: () => make(),
  });
  return { deepStub: make, leaf: (name: string) => () => ({ [name]: () => null }) };
});

// Engine, audio and worker seams
vi.mock('tone', async (importOriginal) => ({ ...(await importOriginal<typeof import('tone')>()), start: () => Promise.resolve() }));
vi.mock('@/engine/dj/DJEngine', () => ({
  getDJEngine: () => deepStub(),
  disposeDJEngine: () => undefined,
  loadChannelScopeRerender: () => undefined,
}));
vi.mock('@/engine/ToneEngine', () => ({ getToneEngine: () => deepStub() }));
vi.mock('@/lib/playback/oneProgrammeAtATime', () => ({ handOverToDJ: () => Promise.resolve() }));
vi.mock('@/engine/dj/DJPlaylistAnalyzer', () => ({ reanalyzeOutdatedTracks: () => Promise.resolve() }));
vi.mock('@/engine/dj/DJPipeline', () => ({ getDJPipeline: () => deepStub() }));
vi.mock('@/engine/dj/DJTrackLoader', () => ({ loadRenderToDeck: () => Promise.resolve() }));
vi.mock('@/engine/dj/DJBeatDetector', () => ({ detectBPM: () => ({ bpm: 120 }) }));
vi.mock('@/engine/dj/DJSongCache', () => ({ cacheSong: () => undefined, clearSongCache: () => undefined }));
vi.mock('@/engine/dj/DJAutoSync', async (importOriginal) => ({ ...(await importOriginal<object>()), getPhaseInfo: () => null })); // real togglePlay needs the rest
vi.mock('@/engine/dj/DJUADEPrerender', () => ({ loadUADEToDeck: () => Promise.resolve() }));
vi.mock('@/lib/import/formats/UADEParser', () => ({ isUADEFormat: () => false }));
vi.mock('@/lib/song/openSong', () => ({ openDeckTrack: () => Promise.resolve({}) }));
vi.mock('@/workers/dj-waveform.worker.ts?worker', () => ({ default: class { postMessage() { /* none */ } terminate() { /* none */ } } }));
vi.mock('@engine/renderer/OffscreenBridge', () => ({
  OffscreenBridge: class { post() { /* none */ } dispose() { /* none */ } },
}));

// Leaf widgets that need a canvas, a worker or WebGL
vi.mock('../DeckTurntable', leaf('DeckTurntable'));
vi.mock('../DeckCssTurntable', leaf('DeckCssTurntable'));
vi.mock('../DeckScopes', leaf('DeckScopes'));
vi.mock('../DeckVisualizer', leaf('DeckVisualizer'));
vi.mock('../DeckPatternDisplay', leaf('DeckPatternDisplay'));
vi.mock('../DeckTrackOverview', leaf('DeckTrackOverview'));
vi.mock('../DeckBeatGrid', leaf('DeckBeatGrid'));
vi.mock('../DeckFXPads', leaf('DeckFXPads'));
vi.mock('../DeckScratch', leaf('DeckScratch'));
vi.mock('../DeckScratchLanes', leaf('DeckScratchLanes'));
vi.mock('../DeckCScratchLanes', leaf('DeckCScratchLanes'));
vi.mock('../DJ3DOverlay', leaf('DJ3DOverlay'));
vi.mock('../DJCratePanel', leaf('DJCratePanel'));
vi.mock('../DJPlaylistModal', leaf('DJPlaylistModal'));
vi.mock('../DJFxQuickPresets', leaf('DJFxQuickPresets'));
vi.mock('../DJControllerSelector', leaf('DJControllerSelector'));
vi.mock('../DJVocoderControl', leaf('DJVocoderControl'));
vi.mock('../DJRemoteControlButton', leaf('DJRemoteControlButton'));
vi.mock('../DJSetBrowser', leaf('DJSetBrowser'));
vi.mock('../DJAutoDJPanel', leaf('DJAutoDJPanel'));
vi.mock('../DJAutoMixNowButton', leaf('DJAutoMixNowButton'));
vi.mock('../CamelotWheel', leaf('CamelotWheel'));
vi.mock('../MixerTransition', leaf('MixerTransition'));
vi.mock('../MixerMaster', leaf('MixerMaster'));
vi.mock('../MixerCueSection', leaf('MixerCueSection'));
vi.mock('../MixerCrossfader', leaf('MixerCrossfader'));
vi.mock('../MixerChannelStrip', leaf('MixerChannelStrip'));
vi.mock('../DJSetRecordButton', leaf('DJSetRecordButton'));
vi.mock('../DJMicControl', leaf('DJMicControl'));
vi.mock('../DJVideoExport', leaf('DJVideoExport'));
vi.mock('../DJStreamControl', leaf('DJStreamControl'));
vi.mock('@components/dub/AutoDubPanel', leaf('AutoDubPanel'));
vi.mock('@components/dialogs/SettingsModal', leaf('SettingsModal'));
vi.mock('@/hooks/dj/useDJHealth', () => ({ useDJHealth: () => null }));
vi.mock('@/hooks/dj/useDeckStateSync', () => ({ useDeckStateSync: () => undefined }));
vi.mock('@/engine/dj/DJActions', async (importOriginal) => {
  const real = await importOriginal<typeof import('@/engine/dj/DJActions')>();
  return { ...real, togglePlay: vi.fn(real.togglePlay), cycleDeckPatternLoop: vi.fn(real.cycleDeckPatternLoop) };
});

import { DJView } from '../DJView';
import { useDJStore } from '@/stores/useDJStore';
import { useUIStore } from '@/stores/useUIStore';
import { togglePlay, cycleDeckPatternLoop } from '@/engine/dj/DJActions';
import { initKeyboardRouter, destroyKeyboardRouter } from '@/engine/keyboard/KeyboardRouter';

beforeAll(() => {
  class FakeResizeObserver {
    observe(): void { /* none */ }
    unobserve(): void { /* none */ }
    disconnect(): void { /* none */ }
  }
  (globalThis as unknown as { ResizeObserver: unknown }).ResizeObserver = FakeResizeObserver;
});

afterEach(() => {
  cleanup();
  destroyKeyboardRouter();
});

// DJView's import graph is the whole DJ engine: the first import is slow.
vi.setConfig({ testTimeout: 180_000, hookTimeout: 180_000 });

describe('PT-1210 keys reach the deck through the mounted DJView', () => {
  it('Space on window toggles the focus deck play state', async () => {
    initKeyboardRouter();
    useUIStore.getState().setActiveView('dj');
    const s = useDJStore.getState();
    s.setDeckState('B', { fileName: 'B.wav', isPlaying: false });
    s.setDjFocusDeck('B');
    render(<DJView />);

    window.dispatchEvent(new KeyboardEvent('keydown', { bubbles: true, cancelable: true, code: 'Space', key: ' ' }));

    expect(vi.mocked(togglePlay)).toHaveBeenCalledWith('B');
    await waitFor(() => expect(useDJStore.getState().decks.B.isPlaying).toBe(true));
  });

  it('F10 on window runs the pattern loop on the focus deck', () => {
    initKeyboardRouter();
    useUIStore.getState().setActiveView('dj');
    useDJStore.getState().setDjFocusDeck('B');
    render(<DJView />);
    window.dispatchEvent(new KeyboardEvent('keydown', { bubbles: true, cancelable: true, code: 'F10', key: 'F10' }));
    expect(vi.mocked(cycleDeckPatternLoop)).toHaveBeenCalledWith('B');
  });
});

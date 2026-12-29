/**
 * The DJ view of a phone held upright. Owner 2026-12-29, layout A: "Crate, Playlist, Auto DJ and ... in one row, both
 * decks compact with waveform and Play, Cue, Sync, Loop, filter and volume knobs, the crossfader. A tap on a deck opens
 * its platter, hot cues, effects, scratch and pitch."
 *
 * The real <DJView /> is mounted; mocked is only what jsdom cannot run (engine, workers, canvases).
 */
import '@/engine/dj/DJEngine'; // the mock first, alone: it must be registered before the store/engine import cycle starts
import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, cleanup, fireEvent, screen } from '@testing-library/react';

const { deepStub, leaf, named, size } = vi.hoisted(() => {
  const make = (): unknown => new Proxy(function stub() { /* callable */ }, {
    get: (_t, key) => (key === 'then' ? undefined : key === Symbol.toPrimitive ? () => 0 : make()),
    apply: () => make(),
  });
  return {
    deepStub: make, size: { width: 390, height: 660 },
    leaf: (name: string) => () => ({ [name]: () => null }),
    /** A leaf that leaves its name in the DOM, to prove where it is drawn. */
    named: (name: string, attr: string) => async () => {
      const { createElement } = await import('react');
      return { [name]: (props: { deckId?: string }) => createElement('div', { [attr]: props.deckId ?? '' }) };
    },
  };
});

vi.mock('@/contexts/ResponsiveContext', async (importOriginal) => {
  const real = await importOriginal<typeof import('@/contexts/ResponsiveContext')>();
  return { ...real, useResponsiveSafe: () => ({ ...real.useResponsiveSafe(), isPhone: true, isMobile: true, ...size }) };
});

vi.mock('tone', async (importOriginal) => ({ ...(await importOriginal<typeof import('tone')>()), start: () => Promise.resolve() }));
vi.mock('@/engine/dj/DJEngine', () => ({ getDJEngine: () => deepStub(), disposeDJEngine: () => undefined, loadChannelScopeRerender: () => undefined }));
vi.mock('@/engine/ToneEngine', () => ({ getToneEngine: () => deepStub() }));
vi.mock('@/lib/playback/oneProgrammeAtATime', () => ({ handOverToDJ: () => Promise.resolve() }));
vi.mock('@/engine/dj/DJPlaylistAnalyzer', () => ({ reanalyzeOutdatedTracks: () => Promise.resolve() }));
vi.mock('@/engine/dj/DJPipeline', () => ({ getDJPipeline: () => deepStub() }));
vi.mock('@/engine/dj/DJTrackLoader', () => ({ loadRenderToDeck: () => Promise.resolve() }));
vi.mock('@/engine/dj/DJBeatDetector', () => ({ detectBPM: () => ({ bpm: 120 }) }));
vi.mock('@/engine/dj/DJSongCache', () => ({ cacheSong: () => undefined, clearSongCache: () => undefined }));
vi.mock('@/engine/dj/DJAutoSync', () => ({ getPhaseInfo: () => null, heardDeckBpm: () => 125 }));
vi.mock('@/engine/dj/DJUADEPrerender', () => ({ loadUADEToDeck: () => Promise.resolve() }));
vi.mock('@/lib/import/formats/UADEParser', () => ({ isUADEFormat: () => false }));
vi.mock('@/lib/song/openSong', () => ({ openDeckTrack: () => Promise.resolve({}) }));
vi.mock('@/workers/dj-waveform.worker.ts?worker', () => ({ default: class { postMessage() { /* none */ } terminate() { /* none */ } } }));
vi.mock('@engine/renderer/OffscreenBridge', () => ({ OffscreenBridge: class { post() { /* none */ } dispose() { /* none */ } } }));

vi.mock('../DeckTurntable', named('DeckTurntable', 'data-test-platter'));
vi.mock('../DeckPitchSlider', named('DeckPitchSlider', 'data-test-pitch'));
vi.mock('../DJAutoDJPanel', named('DJAutoDJPanel', 'data-test-auto-dj'));
vi.mock('../DJCratePanel', named('DJCratePanel', 'data-test-crate'));
vi.mock('../MixerCrossfader', named('MixerCrossfader', 'data-test-crossfader'));
for (const m of ['DeckCssTurntable', 'DeckScopes', 'DeckVisualizer', 'DeckPatternDisplay', 'DeckTrackOverview', 'DeckBeatGrid', 'DeckFXPads', 'DeckScratch',
  'DeckScratchLanes', 'DeckCScratchLanes', 'DJ3DOverlay', 'DJPlaylistModal', 'DJFxQuickPresets', 'DJControllerSelector', 'DJVocoderControl',
  'DJRemoteControlButton', 'DJSetBrowser', 'DJAutoMixNowButton', 'CamelotWheel', 'MixerVUMeter', 'MixerTransition', 'MixerMaster', 'MixerCueSection',
  'MixerChannelStrip', 'DJSetRecordButton', 'DJMicControl', 'DJVideoExport', 'DJStreamControl']) {
  vi.doMock(`../${m}`, leaf(m));
}
vi.mock('../DJKeyboardHandler', () => ({ useDJKeyboardHandler: () => undefined }));
vi.mock('@components/dub/AutoDubPanel', leaf('AutoDubPanel'));
vi.mock('@components/dialogs/SettingsModal', leaf('SettingsModal'));
vi.mock('@/hooks/dj/useDJHealth', () => ({ useDJHealth: () => null }));
vi.mock('@/hooks/dj/useDeckStateSync', () => ({ useDeckStateSync: () => undefined }));

const { useDJStore } = await import('@/stores/useDJStore');
const { DJView } = await import('../DJView');

afterEach(() => { cleanup(); useDJStore.getState().setThirdDeckActive(false); size.width = 390; size.height = 660; });

const show = () => render(<DJView />).container;
const names = (root: Element) => [...root.querySelectorAll('button')].map((b) => b.getAttribute('aria-label') ?? b.textContent);

describe('the DJ view of a phone held upright', () => {
  it('has Crate, Playlist, Auto DJ and More in one row, in that order', () => {
    const view = show();
    expect(names(view.querySelector('[data-upright-dj-bar]')!)).toEqual(['Crate', 'Playlist', 'Auto DJ', 'More']);
  });

  it('shows both decks at once, each with its waveform and Play, Cue, Sync and Loop, and no platter', () => {
    const view = show();
    expect(view.querySelector('[data-dj-region-tabs]')).toBeNull();
    for (const id of ['A', 'B']) {
      const deck = view.querySelector(`[data-upright-deck="${id}"]`)!;
      expect(names(deck)).toEqual(expect.arrayContaining(['Play', 'Cue', 'Sync', 'Loop']));
      expect(deck.querySelector('[data-test-platter]')).toBeNull();
    }
    expect(view.querySelector('[data-sideways-deck]')).toBeNull();
  });

  it('has filter and volume of both decks as knobs, and the crossfader, under the decks', () => {
    const view = show();
    const mixer = view.querySelector('[data-upright-dj-mixer]')!;
    for (const label of ['Filter 1', 'Volume 1', 'Volume 2', 'Filter 2']) expect(mixer.textContent).toContain(label);
    expect(mixer.querySelector('[data-test-crossfader]')).not.toBeNull();
    const regions = [...view.querySelectorAll('[data-dj-region]')].map((r) => r.getAttribute('data-dj-region'));
    expect(regions).toEqual(['deckA', 'deckB', 'mixer']);
  });

  it('a tap on a deck opens its platter, hot cues, pitch and the tabs with effects and scratch', () => {
    show();
    fireEvent.click(screen.getByRole('button', { name: 'Deck 1: all controls' }));
    const sheet = document.querySelector('[data-deck-sheet]')!;
    expect(sheet.querySelector('[data-test-platter="A"]')).not.toBeNull();
    expect(sheet.querySelector('[data-test-pitch="A"]')).not.toBeNull();
    expect(names(sheet)).toEqual(expect.arrayContaining(['Hot cue 1', 'Hot cue 2', 'Hot cue 3', 'Hot cue 4']));
    expect(sheet.querySelector('[data-deck-panel-mode="docked"]')).not.toBeNull();
    expect(sheet.textContent).toContain('Scratch');
  });

  it('keeps the rest of the DJ bar and the full mixer behind More', () => {
    const view = show();
    const bar = view.querySelector<HTMLElement>('[data-dj-top-bar]')!;
    expect(bar.className).toContain('hidden');
    fireEvent.click(screen.getByRole('button', { name: 'More' }));
    expect(bar.className).not.toContain('hidden');
    expect(bar.textContent).toContain('Full mixer');
    expect(bar.textContent).toContain('Deck C');
    expect(bar.textContent).toContain('Panels');
    // What the row of four has is not said twice
    expect(bar.textContent).not.toContain('Playlist');
    expect(bar.textContent).not.toContain('Auto DJ');
  });

  it('opens the crate and the Auto DJ panel from the row', () => {
    const view = show();
    fireEvent.click(screen.getByRole('button', { name: 'Crate' }));
    expect(view.querySelector('[data-test-crate]')).not.toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Auto DJ' }));
    expect(document.querySelector('[data-test-auto-dj]')).not.toBeNull();
  });

  it('shows Deck 3 in the place of Deck 2, one tap away', () => {
    useDJStore.getState().setThirdDeckActive(true);
    const view = show();
    const region = (id: string) => view.querySelector(`[data-dj-region="deck${id}"]`)!.className;
    expect(region('C')).toContain('hidden');
    fireEvent.click([...view.querySelectorAll('[data-upright-deck="B"] button')].find((b) => b.textContent === 'Deck 3')!);
    expect(region('C')).not.toContain('hidden');
    expect(region('B')).toContain('hidden');
    expect(view.querySelector('[data-upright-dj-mixer]')!.textContent).toContain('Volume 3');
  });

  it('gives the waveforms what the screen has left, never under 44 px', () => {
    size.width = 320; size.height = 568;
    const small = show().querySelector<HTMLElement>('[data-upright-deck="A"] [data-upright-wave]')!.style.height;
    cleanup();
    size.width = 390; size.height = 844;
    const tall = show().querySelector<HTMLElement>('[data-upright-deck="A"] [data-upright-wave]')!.style.height;
    expect(parseInt(small, 10)).toBeGreaterThanOrEqual(44);
    expect(parseInt(tall, 10)).toBeGreaterThan(parseInt(small, 10));
  });
});

describe('held sideways', () => {
  it('has the sideways decks and no row of four', () => {
    size.width = 844; size.height = 390;
    const view = show();
    expect(view.querySelector('[data-upright-dj-bar]')).toBeNull();
    expect(view.querySelector('[data-sideways-deck="A"]')).not.toBeNull();
  });
});

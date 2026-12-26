/**
 * Owner 2026-12-25 (SunTronic shades2.sun): "something in the channel headers make them resize when a pattern
 * change sometimes". The importer counted effect columns per pattern, so a channel was as wide as its fullest row
 * in that pattern only. A channel's effect column count belongs to the song: the headers keep their width.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { render, act, cleanup } from '@testing-library/react';

vi.mock('@engine/renderer/OffscreenBridge', () => ({
  TrackerOffscreenBridge: class { post() {} dispose() {} },
}));
vi.mock('@/engine/ToneEngine', () => ({ getToneEngine: () => new Proxy({}, { get: () => () => Promise.resolve() }) }));
vi.mock('@/engine/TrackerReplayer', () => ({
  getTrackerReplayer: () => new Proxy({}, { get: (_t, k) => (k === 'isPlaying' ? () => false : () => undefined) }),
  peekTrackerReplayer: () => null,
}));

import '@stores';
import { PatternEditorCanvas } from '@/components/tracker/PatternEditorCanvas';
import { parseSunTronicSong } from '@/lib/import/formats/SunTronicParser';
import { fillEffectColumnsFromData } from '@/lib/import/formats/cellEffectSlots';
import { useTrackerStore } from '@stores/useTrackerStore';
import { useSettingsStore } from '@stores/useSettingsStore';
import { useUIStore } from '@stores/useUIStore';

const headerWidths = (root: HTMLElement): string[] =>
  [...root.querySelectorAll<HTMLElement>('[data-channel-header]')].map((h) => h.style.width);

describe('channel headers at a pattern change', () => {
  beforeEach(() => {
    HTMLCanvasElement.prototype.transferControlToOffscreen = (() => ({})) as never;
    globalThis.ResizeObserver = class {
      cb: ResizeObserverCallback;
      constructor(cb: ResizeObserverCallback) { this.cb = cb; }
      observe(el: Element) { this.cb([{ target: el, contentRect: { width: 1400, height: 600 } } as unknown as ResizeObserverEntry], this as never); }
      unobserve() {}
      disconnect() {}
    } as never;
    useSettingsStore.setState({ fitAllChannelsTracker: true });
    useUIStore.setState({ trackerZoom: 100, trackerScale: 1, jingleActive: false });
  });
  afterEach(cleanup);

  it('shades2.sun: every pattern has the same header widths', async () => {
    const file = readFileSync(join(process.cwd(), 'public/data/songs/suntronic/shades2.sun'));
    const song = await parseSunTronicSong(new Uint8Array(file).buffer, 'shades2.sun');
    const counts = song.patterns.map((p) => p.channels.map((c) => c.channelMeta?.effectCols).join());
    fillEffectColumnsFromData(song.patterns); // as applySong does for every song
    song.patterns[0].channels[1].color = '#7a97fb'; // one channel with its own colour, the others without
    useTrackerStore.getState().loadPatterns(song.patterns);
    const { container } = render(<div style={{ width: 1400, height: 600 }}><PatternEditorCanvas /></div>);
    await act(async () => { await new Promise((r) => setTimeout(r, 60)); });
    const first = headerWidths(container);
    expect(first).toHaveLength(4);
    // One calm surface: the channel colour is one mark element per header, never a tinted background or an
    // inline shadow (those replaced the look's own header frame on some channels only; owner 2026-12-26).
    for (const h of container.querySelectorAll<HTMLElement>('[data-channel-header]')) {
      expect(h.style.backgroundColor).toBe('');
      expect(h.style.boxShadow).toBe('');
      expect(h.querySelectorAll('[data-channel-mark]')).toHaveLength(1);
    }
    const seen = new Set<string>();
    counts.forEach((c, i) => {
      if (seen.has(c)) return; // one pattern per distinct set of counts
      seen.add(c);
      act(() => { useTrackerStore.getState().setCurrentPattern(i); });
      expect(headerWidths(container), `pattern ${i}, parsed counts ${c}`).toEqual(first);
    });
    expect(seen.size, 'the parser gives two patterns different counts').toBeGreaterThan(1);
  });

  it('a pattern added to a song has the column counts of its channels', () => {
    const { patterns } = useTrackerStore.getState();
    useTrackerStore.setState({
      patterns: [{ ...patterns[0], channels: patterns[0].channels.map((c) => ({ ...c, channelMeta: { importedFromMOD: false, effectCols: 1 } })) }],
      currentPatternIndex: 0,
    });
    useTrackerStore.getState().addPattern();
    const added = useTrackerStore.getState().patterns.at(-1)!;
    expect(added.channels.map((c) => c.channelMeta?.effectCols)).toEqual(patterns[0].channels.map(() => 1));
  });
});

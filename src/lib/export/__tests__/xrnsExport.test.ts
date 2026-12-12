/**
 * XRNS edit round trip: an unedited song exports as the original file, and grid edits (note, instrument, volume,
 * an extra note column, a note in a track with no lines) survive export and reload while every other cell stays.
 */
import { describe, it, expect, vi, beforeAll } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import type { TrackerSong } from '@engine/TrackerReplayer';

vi.mock('@/engine/ToneEngine', () => {
  const engine = { releaseAll: vi.fn(), disposeAllInstruments: vi.fn(), preloadInstruments: vi.fn(async () => {}), invalidateInstrument: vi.fn(), setBPM: vi.fn() };
  return { getToneEngine: () => engine };
});
vi.mock('@/stores/useNotificationStore', () => ({ notify: { success: vi.fn(), error: vi.fn(), warning: vi.fn(), info: vi.fn() } }));
vi.mock('@/lib/modland/ModlandDetector', () => ({ checkModlandFile: vi.fn(async () => ({ found: true })) }));
vi.mock('@stores/useInstrumentTypeStore', () => ({
  useInstrumentTypeStore: { getState: () => ({ resetClassified: () => {}, classifyInstruments: () => {} }) },
}));
vi.mock('@/lib/songdb', () => ({ computeSongDBHash: () => '', lookupSongDB: async () => null }));

const SONG = resolve(__dirname, '../../../../public/data/songs/wavesabre/wavesabre-punqtured.xrns');

// happy-dom's XML parser stops at CDATA (Renoise plugin chunks); real browsers do not. Turn CDATA into escaped text.
beforeAll(() => {
  const Base = globalThis.DOMParser;
  globalThis.DOMParser = class extends Base {
    parseFromString(s: string, type: DOMParserSupportedType): Document {
      const flat = s.replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, (_, t: string) => t.replace(/&/g, '&amp;').replace(/</g, '&lt;'));
      return super.parseFromString(flat, type);
    }
  } as typeof DOMParser;
});

async function load(bytes: ArrayBuffer): Promise<TrackerSong> {
  const { parseModuleToSong } = await import('@/lib/import/parseModuleToSong');
  return parseModuleToSong(new File([bytes], 'wavesabre-punqtured.xrns'));
}

const grid = (s: TrackerSong) => s.patterns.map((p) => p.channels.map((c) => c.rows.map((r) =>
  [r.note, r.instrument, r.volume, JSON.stringify(r.extraNotes ?? [])].join('|'))));

describe('XRNS export', () => {
  it('writes grid edits that a reload shows, and nothing else', async () => {
    const bytes = new Uint8Array(readFileSync(SONG)).slice().buffer;
    const song = await load(bytes);
    expect(song.format).toBe('XRNS');
    const notes = song.patterns.flatMap((p) => p.channels.flatMap((c) => c.rows)).filter((r) => r.note > 0).length;
    expect(notes).toBeGreaterThan(0);

    const { exportXRNS } = await import('../XRNSExporter');
    const same = await exportXRNS(song, 'out');
    expect(new Uint8Array(await same.data.arrayBuffer())).toEqual(new Uint8Array(bytes));

    // Edits: change an existing note + volume; add a note column; write into an empty track.
    const pat = song.patterns[0];
    const ch = pat.channels.findIndex((c) => c.rows.some((r) => r.note > 0 && r.note < 96));
    const row = pat.channels[ch].rows.findIndex((r) => r.note > 0 && r.note < 96);
    const cell = pat.channels[ch].rows[row];
    cell.note += 1;
    cell.volume = 0x40;
    cell.extraNotes = [{ note: 60, instrument: 1 }];
    const emptyCh = pat.channels.findIndex((c) => c.rows.every((r) => r.note === 0 && r.instrument === 0));
    expect(emptyCh).toBeGreaterThanOrEqual(0);
    pat.channels[emptyCh].rows[5] = { ...pat.channels[emptyCh].rows[5], note: 97 };
    pat.channels[emptyCh].rows[3] = { ...pat.channels[emptyCh].rows[3], note: 49, instrument: 2 };
    const gapRow = pat.channels[ch].rows.findIndex((r, i) => i > row && r.note === 0 && r.instrument === 0);
    pat.channels[ch].rows[gapRow] = { ...pat.channels[ch].rows[gapRow], note: 37, instrument: 1 };

    const out = await exportXRNS(song, 'out');
    expect(out.warnings).toEqual([]);
    const back = await load(await out.data.arrayBuffer());
    expect(grid(back)).toEqual(grid(song));
  });
});

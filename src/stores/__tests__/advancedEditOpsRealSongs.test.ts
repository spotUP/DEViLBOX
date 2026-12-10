/**
 * Advanced Edit ops of the block, channel and order list menus change cells of real songs
 * (ADV-EDIT-MENU-GATING). XM: every op. MOD: the ops its grid can hold (no volume column).
 * Volume ops read and write the XM volume-column byte (0x10 + level), never the raw number.
 * @vitest-environment happy-dom
 */
import { describe, it, expect, beforeEach, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { renderHook } from '@testing-library/react';

vi.mock('@/engine/TrackerReplayer', () => ({
  getTrackerReplayer: () => new Proxy({ stop: () => undefined, hasReplacedInstruments: false, replacedInstrumentIds: [] }, {
    get: (t, k) => (k in t ? (t as Record<string | symbol, unknown>)[k] : () => undefined),
  }),
  peekTrackerReplayer: () => null,
}));
vi.mock('@engine/ToneEngine', () => {
  const engine = new Proxy({}, { get: () => () => Promise.resolve() });
  return { getToneEngine: () => engine };
});
vi.mock('@/engine/ToneEngine', () => {
  const engine = new Proxy({}, { get: () => () => Promise.resolve() });
  return { getToneEngine: () => engine };
});
vi.mock('@stores/useInstrumentTypeStore', () => {
  const state = new Proxy({}, { get: () => () => Promise.resolve() });
  return { useInstrumentTypeStore: { getState: () => state } };
});

import { useTrackerStore } from '../useTrackerStore';
import { useCursorStore } from '../useCursorStore';
import { resetStore } from './_harness';
import { useBlockOperations } from '@hooks/tracker/BlockOperations';
import { parseXMFile } from '@/lib/import/formats/XMParser';
import { parseMODFile } from '@/lib/import/formats/MODParser';
import type { Pattern, TrackerCell } from '@typedefs';

const load = (p: string) => { const b = readFileSync(resolve(p)); return b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength) as ArrayBuffer; };
const XM = 'public/data/songs/xm/flo boarding - level 1.xm';
const MOD = 'public/data/songs/mod/a sleep so deep.mod';

const current = (): Pattern => { const s = useTrackerStore.getState(); return s.patterns[s.currentPatternIndex]; };
const clone = (p: Pattern): Pattern => JSON.parse(JSON.stringify(p));
const cells = (p: Pattern): TrackerCell[] => p.channels.flatMap((c) => c.rows);

/** Load the song's patterns and make the pattern holding the most `pick` cells current. */
function loadSong(patterns: Pattern[], pick: (c: TrackerCell) => boolean): Pattern {
  let best = 0;
  patterns.forEach((p, i) => { if (cells(p).filter(pick).length > cells(patterns[best]).filter(pick).length) best = i; });
  useTrackerStore.setState({ patterns: JSON.parse(JSON.stringify(patterns)), currentPatternIndex: best });
  const before = clone(current());
  expect(cells(before).filter(pick).length, 'song has cells for this op').toBeGreaterThan(0);
  return before;
}

function selectBlock(ch: number, startRow: number, endRow: number) {
  useCursorStore.setState({
    cursor: { channelIndex: ch, rowIndex: startRow, noteColumnIndex: 0, columnType: 'note', digitIndex: 0 },
    selection: { startChannel: ch, endChannel: ch, startRow, endRow, startColumn: 'note', endColumn: 'note', columnTypes: ['note'] },
  });
}

const isSetVolume = (c: TrackerCell) => c.volume >= 0x10 && c.volume <= 0x50;

describe('Advanced Edit ops change cells of a real XM', () => {
  beforeEach(() => { resetStore(useTrackerStore); resetStore(useCursorStore); });

  it('Scale Volume halves every set-volume byte and leaves empty cells and column commands alone', async () => {
    const song = await parseXMFile(load(XM), 'x.xm');
    const before = loadSong(song.patterns, isSetVolume);
    useTrackerStore.getState().scaleVolume('pattern', 0.5);
    const after = cells(current());
    cells(before).forEach((c, i) => {
      const want = isSetVolume(c) ? 0x10 + Math.round((c.volume - 0x10) * 0.5) : c.volume;
      expect(after[i].volume).toBe(want);
    });
  });

  it('Fade Volume writes a set-volume byte on note and volume cells of the track only', async () => {
    const song = await parseXMFile(load(XM), 'x.xm');
    const before = loadSong(song.patterns, (c) => c.note > 0 && c.note < 97);
    const ch = before.channels.findIndex((c) => c.rows.some((r) => r.note > 0 && r.note < 97));
    selectBlock(ch, 0, 0);
    useTrackerStore.getState().fadeVolume('track', 64, 0);
    const rows = current().channels[ch].rows;
    const n = rows.length;
    before.channels[ch].rows.forEach((c, r) => {
      const touched = (c.note > 0 && c.note < 97) || isSetVolume(c);
      expect(rows[r].volume).toBe(touched ? 0x10 + Math.round(64 * (1 - r / (n - 1))) : c.volume);
    });
    expect(current().channels.filter((_, i) => i !== ch)).toEqual(before.channels.filter((_, i) => i !== ch));
  });

  it('Remap Instrument in Pattern moves every cell of one instrument to another', async () => {
    const song = await parseXMFile(load(XM), 'x.xm');
    const before = loadSong(song.patterns, (c) => c.instrument > 0);
    const src = cells(before).find((c) => c.instrument > 0)!.instrument;
    useTrackerStore.getState().remapInstrument(src, 99, 'pattern');
    const after = cells(current());
    cells(before).forEach((c, i) => expect(after[i].instrument).toBe(c.instrument === src ? 99 : c.instrument));
  });

  it('Reverse Block and Repeat Block to Pattern End move rows', async () => {
    const song = await parseXMFile(load(XM), 'x.xm');
    const before = loadSong(song.patterns, (c) => c.note > 0);
    const ch = before.channels.findIndex((c) => c.rows.slice(0, 8).some((r) => r.note > 0));
    const { result } = renderHook(() => useBlockOperations());
    selectBlock(ch, 0, 7);
    result.current.reverseBlock();
    for (let r = 0; r < 8; r++) expect(current().channels[ch].rows[r]).toEqual(before.channels[ch].rows[7 - r]);
    result.current.reverseBlock();
    result.current.duplicateBlock();
    const rows = current().channels[ch].rows;
    for (let r = 8; r < rows.length; r++) expect(rows[r]).toEqual(before.channels[ch].rows[r % 8]);
  });
});

describe('Advanced Edit ops change cells of a real MOD', () => {
  beforeEach(() => { resetStore(useTrackerStore); resetStore(useCursorStore); });

  it('Remap Instrument in Song reaches every pattern', async () => {
    const song = await parseMODFile(load(MOD), 'a.mod');
    loadSong(song.patterns, (c) => c.instrument > 0);
    const beforeAll = useTrackerStore.getState().patterns.map(clone);
    const src = cells(beforeAll[0]).find((c) => c.instrument > 0)?.instrument ?? cells(current()).find((c) => c.instrument > 0)!.instrument;
    useTrackerStore.getState().remapInstrument(src, 30, 'song');
    useTrackerStore.getState().patterns.forEach((p, pi) => {
      const b = cells(beforeAll[pi]);
      cells(p).forEach((c, i) => expect(c.instrument).toBe(b[i].instrument === src ? 30 : b[i].instrument));
    });
    expect(useTrackerStore.getState().patterns.some((p, pi) => cells(p).some((c, i) => c.instrument !== cells(beforeAll[pi])[i].instrument))).toBe(true);
  });

  it('Reverse Block flips the rows of a MOD channel', async () => {
    const song = await parseMODFile(load(MOD), 'a.mod');
    const before = loadSong(song.patterns, (c) => c.note > 0);
    const ch = before.channels.findIndex((c) => c.rows.slice(0, 16).some((r) => r.note > 0));
    const { result } = renderHook(() => useBlockOperations());
    selectBlock(ch, 0, 15);
    result.current.reverseBlock();
    for (let r = 0; r < 16; r++) expect(current().channels[ch].rows[r]).toEqual(before.channels[ch].rows[15 - r]);
  });
});

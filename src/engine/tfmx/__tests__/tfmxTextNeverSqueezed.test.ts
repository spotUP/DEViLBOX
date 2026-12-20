/**
 * TFMX: every command's text is drawn at its exact tick, at full height, and never on other text.
 *
 * Owner report (2026-12-20): "some note text are squished". A row shorter than one row unit was drawn as low as
 * it lasted, down to half a row, with its glyphs scaled (24.7 % of the command rows of the local songs). Owner
 * choice (draft tfmx-c): text at the exact tick, always full height; a command closer than one row height to the
 * text before it in its column goes to the channel's next text column (src/lib/tracker/rowHeights.ts
 * placeTextLanes, ChannelData.rowLanes / textLanes).
 *
 * Every local TFMX song goes through the app's load route (parseModuleToSong). Asked of each:
 *  - every command the song walk plays (tfmxSongWalk, the time axis) is in the grid, and no cell holds a
 *    command twice;
 *  - every row is at its exact tick;
 *  - no two texts of one text column are closer than one row height, across step borders and the song's
 *    wrap too, as the renderer draws them (the pattern before and after in pattern order);
 *  - a channel has the same count of text columns in every pattern;
 *  - a click on a text finds its row, and the rows the arrow keys step through are in time order.
 * The renderer has no glyph scaling left: text height is the row height, always.
 */
import { describe, it, expect, vi } from 'vitest';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';

vi.mock('@/engine/ToneEngine', () => {
  const engine = { releaseAll: vi.fn(), disposeAllInstruments: vi.fn(), preloadInstruments: vi.fn(async () => {}), invalidateInstrument: vi.fn(), setBPM: vi.fn(), ensureInstrumentReady: vi.fn() };
  return { getToneEngine: () => engine };
});
vi.mock('@/stores/useNotificationStore', () => ({ notify: { success: vi.fn(), error: vi.fn(), warning: vi.fn(), info: vi.fn() } }));
vi.mock('@/lib/modland/ModlandDetector', () => ({ checkModlandFile: vi.fn(async () => ({ found: true })), markKnownSource: vi.fn(), isKnownSource: () => true }));
vi.mock('@stores/useInstrumentTypeStore', () => ({ useInstrumentTypeStore: { getState: () => ({ resetClassified: () => {}, classifyInstruments: () => {} }) } }));
vi.mock('@/lib/songdb', () => ({ computeSongDBHash: () => '', lookupSongDB: async () => null }));

import { parseModuleToSong } from '@/lib/import/parseModuleToSong';
import { walkTfmxSong } from '@/lib/tfmx/tfmxSongWalk';
import { placeTextLanes, rowAtUnits, rowTop, rowsHeight } from '@/lib/tracker/rowHeights';

const SONGS = resolve(import.meta.dirname, '../../../../public/data/songs/tfmx');
const NAMES = existsSync(SONGS) ? readdirSync(SONGS).filter((f) => f.startsWith('mdat.')).map((f) => f.slice(5)).sort() : [];

const check = async (name: string) => {
  const mdat = readFileSync(`${SONGS}/mdat.${name}`), smpl = existsSync(`${SONGS}/smpl.${name}`) ? readFileSync(`${SONGS}/smpl.${name}`) : Buffer.alloc(0);
  const buffer = (b: Buffer) => b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength) as ArrayBuffer;
  const song = await parseModuleToSong(new File([mdat], `mdat.${name}`), undefined, undefined, undefined, new Map([[`smpl.${name}`, buffer(smpl)]]));
  const native = song.tfmxNative!, layout = song.uadePatternLayout!, unit = native.gridTicksPerRow!;
  const result = { rows: 0, commands: 0, twice: 0, missing: 0, offTick: 0, close: 0, width: 0, click: 0, order: 0, lanes: 1 };

  // Commands: file offsets per cell (the first, then the stacked ones).
  const shown = new Set<number>();
  const cells = new Set<string>();
  const add = (p: number, ch: number, row: number, offset: number) => {
    if (offset < 0) return;
    result.commands++;
    shown.add(offset);
    const key = `${p}:${ch}:${row}:${offset}`;
    if (cells.has(key)) result.twice++;
    cells.add(key);
  };
  song.patterns.forEach((pattern, p) => {
    pattern.channels.forEach((channel, ch) => {
      for (let row = 0; row < (channel.ownRows ?? pattern.length); row++) add(p, ch, row, layout.getCellFileOffset!(p, row, ch));
    });
    const stacked = native.gridStackOffsets?.[p] ?? [];
    for (let i = 0; i < stacked.length; i += 3) add(p, stacked[i + 1], stacked[i + 2], stacked[i]);
  });
  for (const event of walkTfmxSong(new Uint8Array(mdat), native).events) if (!shown.has(event.offset)) result.missing++;

  const columns = song.patterns[0]?.channels.length ?? 0;
  for (let ch = 0; ch < columns; ch++) {
    const count = song.patterns[0].channels[ch].textLanes ?? 1;
    result.lanes = Math.max(result.lanes, count);
    const last: number[] = [], first: number[] = [];
    let base = 0;
    song.patterns.forEach((pattern, p) => {
      const channel = pattern.channels[ch], tops = channel.rowTops, rows = channel.ownRows ?? pattern.length;
      const ticks = native.gridChannelRowTicks![p][ch];
      if ((channel.textLanes ?? 1) !== count) result.width++;
      for (let row = 0; row < rows; row++) {
        result.rows++;
        if (tops ? tops[row] !== ticks[row] / unit : ticks[row] !== row * unit) result.offTick++;
        if (row > 0 && ticks[row] < ticks[row - 1]) result.order++;
        const lane = channel.rowLanes?.[row] ?? 0;
        if (lane >= count) result.width++;
        const y = base + rowTop(tops, row);
        if (last[lane] !== undefined && y - last[lane] < 1 - 1e-9) result.close++;
        first[lane] ??= y;
        last[lane] = y;
        // A click in the middle of the text, in the text's column, finds the row.
        if (tops && rowAtUnits(tops, rowTop(tops, row) + 0.5, channel.rowLanes, lane) !== row) result.click++;
      }
      base += rowsHeight(tops, rows);
    });
    // The first pattern is drawn after the last one.
    last.forEach((y, lane) => { if (song.patterns.length > 1 && first[lane] + base - y < 1 - 1e-9) result.close++; });
  }
  return result;
};

describe.skipIf(NAMES.length === 0)('TFMX text is never squeezed', { timeout: 900000 }, () => {
  it(`all ${NAMES.length} local songs: every command once, at its tick, a full row height clear of the text before it`, async () => {
    const bad: string[] = [];
    const total = { songs: 0, rows: 0, commands: 0, close: 0, closeSongs: 0, missing: 0, twice: 0, twoLanes: 0, widest: 0 };
    for (const name of NAMES) {
      let r: Awaited<ReturnType<typeof check>>;
      try { r = await check(name); } catch (error) { bad.push(`${name}: load failed: ${String(error)}`); continue; }
      total.songs++; total.rows += r.rows; total.commands += r.commands; total.close += r.close; total.missing += r.missing; total.twice += r.twice;
      if (r.close) total.closeSongs++;
      if (r.lanes <= 2) total.twoLanes++;
      total.widest = Math.max(total.widest, r.lanes);
      // twice and missing are counted over all songs below: they do not come from the text layout.
      const { rows: _rows, commands: _commands, lanes: _lanes, twice: _twice, missing: _missing, ...faults } = r;
      if (Object.values(faults).some((n) => n > 0)) bad.push(`${name}: ${JSON.stringify(faults)}`);
    }
    console.log('TFMX text layout', JSON.stringify(total));
    expect(bad.length, bad.slice(0, 12).join('\n')).toBe(0);
    expect(total.rows).toBeGreaterThan(0);
    if (NAMES.length === 148) {
      // Known before the text columns and the same with the old layout (2026-12-20), kept exact so that a change
      // shows: 8 commands the walk plays in "masterblazer race" are in no cell, and 42 cells in "oxxonians",
      // "rocknroll" and "rocknroll-high times" hold one command twice. Ledger: TFMX-GRID-COMMAND-GAPS.
      expect({ missing: total.missing, twice: total.twice }).toEqual({ missing: 8, twice: 42 });
    }
  });

  it('the renderer never scales a glyph', () => {
    const source = readFileSync(resolve(import.meta.dirname, '../../renderer/TrackerGLRenderer.ts'), 'utf8');
    expect(source).not.toMatch(/glyphScale/);
  });
});

describe('text columns (placeTextLanes)', () => {
  it('a row closer than one unit to the text before it takes the next text column, also over a step border and the wrap', () => {
    // unit 8. Step 1: 0, 4 (close), 8 (free again in lane 0), 8 (same tick), 40. Step 2 (starts at 44): 0 is 4 after 40.
    const placed = placeTextLanes([{ ticks: [0, 4, 8, 8, 40], end: 44 }, { ticks: [0, 20], end: 24 }], 8);
    expect(placed.lanes).toEqual([[0, 1, 0, 2, 0], [1, 1]]); // 20 is 4 before the song wraps to the first row
    expect(placed.count).toBe(3);
    // The last row of the song ends 2 ticks before the first row of the first step: not in its lane.
    expect(placeTextLanes([{ ticks: [0], end: 16 }, { ticks: [0, 14], end: 16 }], 8).lanes).toEqual([[0], [0, 1]]);
    expect(placeTextLanes([{ ticks: [0, 8, 16], end: 24 }], 8)).toEqual({ lanes: [[0, 0, 0]], count: 1 });
  });

  it('a click finds the row of the text column pointed at', () => {
    const tops = [0, 0.5, 1, 1, 5, 5.5]; // rows at 0, 0.5, 1, 1, 5; the column ends at 5.5
    const lanes = [0, 1, 0, 2, 0];
    expect(rowAtUnits(tops, 0.7, lanes, 0)).toBe(0);
    expect(rowAtUnits(tops, 0.7, lanes, 1)).toBe(1);
    expect(rowAtUnits(tops, 1.2, lanes, 1)).toBe(1);
    expect(rowAtUnits(tops, 1.2, lanes, 2)).toBe(3);
    expect(rowAtUnits(tops, 1.2, lanes, 0)).toBe(2);
    expect(rowAtUnits(tops, 3, lanes, 1)).toBe(3); // no text there: the last row above
    expect(rowAtUnits(tops, 5.7, lanes, 0)).toBe(4); // the text of the last row is a full row high
  });
});

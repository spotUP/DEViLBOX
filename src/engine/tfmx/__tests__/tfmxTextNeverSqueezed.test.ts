/**
 * TFMX: every command's text is drawn at its exact tick, at full height, and never on other text.
 *
 * Owner report (2026-12-20): "some note text are squished". A row shorter than one row unit was drawn as low as
 * it lasted, down to half a row, with its glyphs scaled (24.7 % of the command rows of the local songs). Owner
 * choice (draft tfmx-c): text at the exact tick, always full height.
 *
 * Owner order (2026-12-23): "tfmx songs should not show two note rows per channel". A command closer than one row
 * height to the text before it went to a second text column of the channel (430 of 1184 channels, 145 of 148 songs).
 * It now joins that row, behind a delay column (T) that gives its exact tick (TFMXParser placeTFMXRows).
 *
 * Every local TFMX song goes through the app's load route (parseModuleToSong). Asked of each:
 *  - every command the song walk plays (tfmxSongWalk, the time axis) is in the grid, and no cell holds a
 *    command twice;
 *  - every row is at its exact tick;
 *  - no two texts of one text column are closer than one row height, across step borders and the song's
 *    wrap too, as the renderer draws them (the pattern before and after in pattern order);
 *  - every channel shows one text column, and a command off its row's tick has its delay in the cell;
 *  - a click on a text finds its row, and the rows the arrow keys step through are in time order;
 *  - a text column draws every effect column its rows use (no command is cut off), and it is the same width in
 *    every pattern.
 *
 * Owner report 2 (2026-12-20, "mdat.hbtitle", "mdat.monkey island"): "the channels are SUPER wide ... they scroll
 * very slow as well". Every text column was a whole cell with the song's widest effect column count, so hbtitle
 * needed 4140 px; fit-all-channels then shrank the whole pattern, rows included, to 0.59, and a smaller row is a
 * slower scroll. A text column is now as wide as what it holds (ChannelData.laneEffectCols). Asked: the song is
 * never wider than before, and the two owner songs fit a 2460 px pattern area at full row height.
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
import { placeTextLanes, rowAtUnits, rowTop, rowsHeight, textLaneLeft, textLanesWidth, TEXT_LANE_GAP } from '@/lib/tracker/rowHeights';
import { effectCellWidth } from '@/lib/tracker/effectNotation';
import { CHANNEL_PAD, fitChannelScale } from '@/components/tracker/channelLayout';
import { parseTFMXFile } from '@/lib/import/formats/TFMXParser';
import { TFMX_DELAY_EFFTYP } from '@/types/tfmxNative';
import type { TrackerCell } from '@/types/tracker';

/** Effect columns a cell uses: its last slot with a command, counted from 1. */
const usedSlots = (cell: TrackerCell): number => {
  const fields = cell as unknown as Record<string, number | undefined>;
  let used = 0;
  for (let i = 1; i <= 8; i++) if (fields[i === 1 ? 'effTyp' : `effTyp${i}`] || fields[i === 1 ? 'eff' : `eff${i}`]) used = i;
  return used;
};
/** Width of a cell without effect columns at scale 1 (note, instrument, volume), as PatternEditorCanvas sizes it. */
const CELL_BASE = 10 * 3 + 4 + 10 * 4 + 8;

const SONGS = resolve(import.meta.dirname, '../../../../public/data/songs/tfmx');
const NAMES = existsSync(SONGS) ? readdirSync(SONGS).filter((f) => f.startsWith('mdat.')).map((f) => f.slice(5)).sort() : [];

const check = async (name: string) => {
  const mdat = readFileSync(`${SONGS}/mdat.${name}`), smpl = existsSync(`${SONGS}/smpl.${name}`) ? readFileSync(`${SONGS}/smpl.${name}`) : Buffer.alloc(0);
  const buffer = (b: Buffer) => b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength) as ArrayBuffer;
  const song = await parseModuleToSong(new File([mdat], `mdat.${name}`), undefined, undefined, undefined, new Map([[`smpl.${name}`, buffer(smpl)]]));
  const native = song.tfmxNative!, layout = song.uadePatternLayout!, unit = native.gridTicksPerRow!;
  const result = { rows: 0, commands: 0, twice: 0, missing: 0, offTick: 0, close: 0, width: 0, click: 0, order: 0, cut: 0, hidden: native.gridHiddenStacks ?? 0, unshown: 0, wider: 0, lanes: 1, px: 0, pxBefore: 0, pxPerSecond: 0 };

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
    const delays = native.gridDelays?.[p] ?? [];
    for (let i = 0; i < delays.length; i += 3) {
      const cell = pattern.channels[delays[i + 2]].rows[native.gridDelayRows![p][i / 3]] as unknown as Record<string, number | undefined>;
      const signs = [1, 2, 3, 4, 5, 6, 7, 8].filter((n) => cell[n === 1 ? 'effTyp' : `effTyp${n}`] === TFMX_DELAY_EFFTYP).map((n) => cell[n === 1 ? 'eff' : `eff${n}`]);
      if (!signs.includes(delays[i + 1] & 0xFF)) result.unshown++;
    }
  });
  for (const event of walkTfmxSong(new Uint8Array(mdat), native).events) if (!shown.has(event.offset)) result.missing++;

  const columns = song.patterns[0]?.channels.length ?? 0;
  const songCols = Math.max(1, ...song.patterns[0].channels.map((c) => c.channelMeta?.effectCols ?? 1));
  const widths: number[] = [];
  for (let ch = 0; ch < columns; ch++) {
    const count = song.patterns[0].channels[ch].textLanes ?? 1;
    const laneCols = song.patterns[0].channels[ch].laneEffectCols;
    const cols = song.patterns[0].channels[ch].channelMeta?.effectCols ?? 1;
    const effW = effectCellWidth(10, song.patterns[0].channels[ch].channelMeta?.effectNotation);
    if (count > 1 && laneCols?.length !== count) result.width++;
    const now = textLanesWidth(count, laneCols, cols, CELL_BASE + cols * effW, effW) + CHANNEL_PAD;
    const before = count * (CELL_BASE + songCols * effW + CHANNEL_PAD); // every text column a whole cell, padded
    if (now > before) result.wider++;
    // The song's width: its channels that hold a command (a 4-voice song has 4 more, empty and not on screen).
    const holds = song.patterns.some((pattern) => pattern.channels[ch].rows.slice(0, pattern.channels[ch].ownRows ?? pattern.length)
      .some((cell) => cell.note || cell.instrument || cell.volume || usedSlots(cell)));
    if (holds) { widths.push(now); result.pxBefore += before; }
    result.lanes = Math.max(result.lanes, count);
    const last: number[] = [], first: number[] = [];
    let base = 0;
    song.patterns.forEach((pattern, p) => {
      const channel = pattern.channels[ch], tops = channel.rowTops, rows = channel.ownRows ?? pattern.length;
      const ticks = native.gridChannelRowTicks![p][ch];
      if ((channel.textLanes ?? 1) !== count) result.width++;
      if (JSON.stringify(channel.laneEffectCols) !== JSON.stringify(laneCols) || (channel.channelMeta?.effectCols ?? 1) !== cols) result.width++;
      for (let row = 0; row < rows; row++) {
        result.rows++;
        // A row unit below one tick (oxxonians: 0.5) draws a row inside its own tick, not always at its start.
        if (tops ? (unit < 1 ? Math.floor(tops[row] * unit + 1e-9) !== ticks[row] : tops[row] !== ticks[row] / unit) : ticks[row] !== row * unit) result.offTick++;
        if (row > 0 && ticks[row] < ticks[row - 1]) result.order++;
        const lane = channel.rowLanes?.[row] ?? 0;
        // Not drawn: only an empty first row of a step, for which no text column has room (placeTextLanes).
        if (lane < 0) { if (row > 0 || usedSlots(channel.rows[row]) || channel.rows[row].note || layout.getCellFileOffset!(p, row, ch) >= 0) result.hidden++; continue; }
        if (lane >= count) result.width++;
        if (usedSlots(channel.rows[row]) > Math.min(cols, laneCols?.[lane] ?? cols)) result.cut++;
        const y = base + rowTop(tops, row);
        if (last[lane] !== undefined && y - last[lane] < 1 - 1e-9) result.close++;
        first[lane] ??= y;
        last[lane] = y;
        // A click in the middle of the text, in the text's column, finds the row. A step shorter than one row
        // (circus attractions-game: 3 ticks, row unit 6) holds only part of its text: the click is in that part.
        if (tops && rowAtUnits(tops, rowTop(tops, row) + Math.min(0.5, (rowsHeight(tops, rows) - rowTop(tops, row)) / 2), channel.rowLanes, lane) !== row) result.click++;
      }
      base += rowsHeight(tops, rows);
    });
    // The first pattern is drawn after the last one.
    last.forEach((y, lane) => { if (song.patterns.length > 1 && first[lane] + base - y < 1 - 1e-9) result.close++; });
  }
  result.px = widths.reduce((a, b) => a + b, 0);
  // Drawn scroll speed with fit-all-channels in a 2460 px pattern area (the owner's screenshot), 24 px rows.
  result.pxPerSecond = 24 * fitChannelScale(widths, 0, 2460) / (unit * walkTfmxSong(new Uint8Array(mdat), native).tempo[0][1]);
  return result;
};

describe.skipIf(NAMES.length === 0)('TFMX text is never squeezed', { timeout: 900000 }, () => {
  it(`all ${NAMES.length} local songs: every command once, at its tick, a full row height clear of the text before it`, async () => {
    const bad: string[] = [];
    const total = { songs: 0, rows: 0, commands: 0, close: 0, closeSongs: 0, missing: 0, twice: 0, widest: 0 };
    const px: number[] = [], pxBefore: number[] = [], owner: Record<string, unknown> = {};
    for (const name of NAMES) {
      let r: Awaited<ReturnType<typeof check>>;
      try { r = await check(name); } catch (error) { bad.push(`${name}: load failed: ${String(error)}`); continue; }
      total.songs++; total.rows += r.rows; total.commands += r.commands; total.close += r.close; total.missing += r.missing; total.twice += r.twice;
      if (r.close) total.closeSongs++;
      if (r.lanes > 1) bad.push(`${name}: ${r.lanes} note columns in one channel`);
      total.widest = Math.max(total.widest, r.lanes);
      // twice and missing are counted over all songs below: they do not come from the text layout.
      const { rows: _rows, commands: _commands, lanes: _lanes, twice: _twice, missing: _missing, px: songPx, pxBefore: songPxBefore, pxPerSecond, ...faults } = r;
      px.push(songPx); pxBefore.push(songPxBefore);
      if (name === 'hbtitle' || name === 'monkey island') {
        owner[name] = { px: songPx, pxBefore: songPxBefore, pxPerSecond: Math.round(pxPerSecond) };
        // Was 4140 px (hbtitle) and 1408 px (monkey island): fit shrank hbtitle's rows to 0.59, 89 px/s.
        expect(songPx, name).toBeLessThan(name === 'hbtitle' ? 2300 : 1300);
        expect(pxPerSecond, name).toBeGreaterThan(name === 'hbtitle' ? 149 : 160);
      }
      if (Object.values(faults).some((n) => n > 0)) bad.push(`${name}: ${JSON.stringify(faults)}`);
    }
    const middle = (values: number[]) => [...values].sort((a, b) => a - b)[values.length >> 1];
    console.log('TFMX text layout', JSON.stringify(total), 'song px median', middle(px), 'before', middle(pxBefore), 'widest', Math.max(...px), 'before', Math.max(...pxBefore), JSON.stringify(owner));
    expect(bad.length, bad.slice(0, 12).join('\n')).toBe(0);
    expect(total.rows).toBeGreaterThan(0);
    if (NAMES.length === 148) {
      // Kept exact so that a change shows. The 5: "masterblazer race" holds one pattern on track 4 through steps that
      // are played several times (EFFE 0001), so each pass of a step plays other commands of it, and the grid has one
      // pattern per step: the first pass. Ledger: TFMX-STEP-PASS-PATTERNS.
      // (Was 8 missing: held rows counted every step once; and 42 twice: two tracks playing one pattern on one voice.)
      expect({ missing: total.missing, twice: total.twice }).toEqual({ missing: 5, twice: 0 });
    }
  });

  it('the renderer never scales a glyph', () => {
    const source = readFileSync(resolve(import.meta.dirname, '../../renderer/TrackerGLRenderer.ts'), 'utf8');
    expect(source).not.toMatch(/glyphScale/);
  });
});

describe('one note column in the densest songs', () => {
  // Songs of a file other than its first: 4 tracks on one voice (race), a dense step start (level 1), short steps (loader).
  it.skipIf(NAMES.length !== 148).each([['masterblazer race', 3], ['turrican 3 level 1', 1], ['turrican 3 loader', 1], ['acieed1', 1]])('mdat.%s, song %i', (name, songNumber) => {
    const mdat = readFileSync(`${SONGS}/mdat.${name}`);
    const parsed = parseTFMXFile(new Uint8Array(mdat).slice().buffer as ArrayBuffer, `mdat.${name}`, songNumber);
    expect(parsed.tfmxNative!.gridHiddenStacks).toBe(0);
    parsed.patterns[0].channels.forEach((_, ch) => {
      let base = 0, last = -Infinity;
      for (const { channels } of parsed.patterns) {
        const { rowTops, rowLanes, ownRows, textLanes } = channels[ch];
        expect(textLanes ?? 1).toBe(1);
        for (let row = 0; row < ownRows!; row++) {
          if ((rowLanes?.[row] ?? 0) < 0) continue;
          const y = base + rowTop(rowTops, row);
          expect(y - last, `channel ${ch + 1} row ${row}`).toBeGreaterThanOrEqual(1 - 1e-9);
          last = y;
        }
        base += rowsHeight(rowTops, ownRows!);
      }
    });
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

  it('an empty first row of a step never makes a text column, and never moves a command to one', () => {
    // The last command of the song is on the first row (tick 24 wraps to 0), as in mdat.monkey island channel 3.
    const steps = [{ ticks: [0, 12, 24], end: 24 }];
    expect(placeTextLanes(steps, 8)).toEqual({ lanes: [[0, 0, 1]], count: 2 });
    expect(placeTextLanes([{ ...steps[0], emptyFirst: true }], 8)).toEqual({ lanes: [[-1, 0, 0]], count: 1 });
    // With room it is drawn like any row.
    expect(placeTextLanes([{ ticks: [0, 12], end: 24, emptyFirst: true }], 8)).toEqual({ lanes: [[0, 0]], count: 1 });
  });

  it('a text column is as wide as the effect columns it draws, and the channel is shared out the same way', () => {
    // A cell with 8 effect columns of 34 px on an 82 px base: 354 px. Text columns drawing 8, 5 and 1 of them.
    expect(textLanesWidth(1, undefined, 8, 354, 34)).toBe(354);
    expect(textLanesWidth(3, undefined, 8, 354, 34)).toBe(3 * 354 + 2 * TEXT_LANE_GAP); // no counts: whole cells
    expect(textLanesWidth(3, [8, 5, 1], 8, 354, 34)).toBe(354 + 252 + 116 + 2 * TEXT_LANE_GAP);
    // Equal text columns split the channel evenly, as before.
    expect(textLaneLeft(1, 2, undefined, 8, 354, 34, 1000)).toBe(500);
    expect(textLaneLeft(0, 3, [8, 5, 1], 8, 354, 34, 1000)).toBe(0);
    expect(textLaneLeft(3, 3, [8, 5, 1], 8, 354, 34, 1000)).toBe(1000);
    // At the minimum width (content, gaps, 60 px padding) every text column has room for what it draws.
    const width = textLanesWidth(3, [8, 5, 1], 8, 354, 34) + 60;
    [354, 252, 116].forEach((content, lane) => {
      expect(textLaneLeft(lane + 1, 3, [8, 5, 1], 8, 354, 34, width) - textLaneLeft(lane, 3, [8, 5, 1], 8, 354, 34, width)).toBeGreaterThanOrEqual(content + TEXT_LANE_GAP);
    });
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

/**
 * TFMX: every column scrolls at one speed for the whole song, and a click lands on the row drawn there.
 *
 * Owner report (2026-12-19): "the change speed during playback to compensate i doubt that is correct?". Every
 * row had the same height, so a column ran through a row shorter than its row unit at double speed (hbtitle:
 * 0.3 to 8 % of the time, depending on the column). Owner decision: "Shorter rows drawn lower": the height of
 * a row follows its length in ticks (src/lib/tracker/rowHeights.ts, ChannelData.rowTops).
 *
 * The test walks every step of the song (the steps the song loops over included) in quarter ticks, takes the
 * play position the way the view does (rowAtChannelTick, then unitsAtRow) and asks that the drawn distance per
 * tick is the same everywhere in a column, and that the position at the step's end is where the next step is
 * drawn. It also asks, for every row, that the row found at a drawn position is the row drawn there.
 */
import { describe, it, expect, vi } from 'vitest';
import { readFileSync } from 'node:fs';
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
import { rowAtChannelTick } from '@/engine/rowProgressClock';
import { MIN_ROW_HEIGHT, drawnRowTops, rowAtPlayUnits, rowAtUnits, rowHeight, rowTop, rowTopsFromTicks, rowsHeight, unitsAtRow } from '@/lib/tracker/rowHeights';

const SONGS = resolve(import.meta.dirname, '../../../../public/data/songs/tfmx');

const load = async (name: string) => {
  const mdat = readFileSync(`${SONGS}/mdat.${name}`), smpl = readFileSync(`${SONGS}/smpl.${name}`);
  const buffer = (b: Buffer) => b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength) as ArrayBuffer;
  const song = await parseModuleToSong(new File([mdat], `mdat.${name}`), undefined, undefined, undefined, new Map([[`smpl.${name}`, buffer(smpl)]]));
  return { song, native: song.tfmxNative! };
};

describe.each(['hbtitle', 'turrican_bonus'])('TFMX row height follows row length: mdat.%s', (name) => {
  it('every column is drawn at one speed per tick over the whole song', async () => {
    const { song, native } = await load(name);
    const columns = native.gridChannelRowTicks![0].length;
    let variableColumns = 0;
    for (let ch = 0; ch < columns; ch++) {
      const speeds = new Map<string, number>(); // drawn row units per tick -> quarter ticks spent at that speed
      const seams: string[] = [];
      let variable = false;
      native.gridChannelRowTicks!.forEach((patternTicks, p) => {
        const ticks = patternTicks[ch], end = native.gridStepTicks![p];
        const channel = song.patterns[p].channels[ch];
        const tops = channel.rowTops;
        if (tops) variable = true;
        const at = (tick: number) => unitsAtRow(tops, rowAtChannelTick(ticks, end, tick));
        for (let tick = 0; tick + 0.25 <= end; tick += 0.25) {
          const speed = ((at(tick + 0.25) - at(tick)) / 0.25).toFixed(6);
          speeds.set(speed, (speeds.get(speed) ?? 0) + 1);
        }
        // The next step is drawn where this one ends: the play position must be there at the step's last tick.
        if (Math.abs(at(end) - rowsHeight(tops, channel.ownRows ?? song.patterns[p].length)) > 1e-9) seams.push(`step ${p}`);
      });
      expect([...speeds.entries()].map(([speed, count]) => `${speed} x${count}`), `column ${ch + 1} drawn speeds (row units per tick)`).toHaveLength(1);
      expect(seams, `column ${ch + 1}: steps that end off the place the next one starts`).toEqual([]);
      if (variable) variableColumns++;
    }
    expect(variableColumns, 'the song has rows off the row unit').toBeGreaterThan(0);
  });

  it('the row found at a drawn position is the row drawn there, for every row', async () => {
    const { song } = await load(name);
    const wrong: string[] = [];
    let low = 0;
    song.patterns.forEach((pattern, p) => pattern.channels.forEach((channel, ch) => {
      const tops = channel.rowTops;
      const rows = channel.ownRows ?? pattern.length;
      for (let row = 0; row < rows; row++) {
        const top = rowTop(tops, row), height = rowHeight(tops, row);
        if (height < MIN_ROW_HEIGHT - 1e-9) low++;
        if (height <= 0) continue;
        for (const units of [top, top + height / 2, top + height - 1e-6]) {
          if (rowAtUnits(tops, units) !== row) wrong.push(`step ${p} column ${ch + 1} row ${row} at ${units}`);
        }
        if (tops && Math.abs(unitsAtRow(tops, rowAtPlayUnits(tops, tops[row] + 1e-6)) - tops[row] - 1e-6) > 1e-9) wrong.push(`play position, step ${p} column ${ch + 1} row ${row}`);
      }
    }));
    expect(wrong.slice(0, 10)).toEqual([]);
    expect(low, 'rows drawn lower than the least height').toBe(0);
  });
});

describe('rows of one height draw as before', () => {
  it('a column whose rows all last one unit has no row tops, and every position is the row number', () => {
    expect(rowTopsFromTicks([0, 8, 16, 24], 32, 8)).toBeUndefined();
    for (const row of [-3, 0, 1, 7, 64, 200]) {
      expect(rowTop(undefined, row)).toBe(row);
      expect(rowHeight(undefined, row)).toBe(1);
      expect(rowAtUnits(undefined, row + 0.4)).toBe(row);
      expect(unitsAtRow(undefined, row + 0.4)).toBe(row + 0.4);
      expect(rowAtPlayUnits(undefined, row + 0.4)).toBe(row + 0.4);
    }
    expect(rowsHeight(undefined, 64)).toBe(64);
  });

  it('a half-length row is half as high, a double-length row twice, and a row of no length takes half a row from the one before', () => {
    // ticks: row 0 lasts 8, row 1 lasts 4, row 2 lasts 16, row 3 lasts 8, row 4 lasts 0, row 5 lasts 8 (unit 8)
    const tops = rowTopsFromTicks([0, 8, 12, 28, 36, 36], 44, 8)!;
    expect(tops).toEqual([0, 1, 1.5, 3.5, 4.5, 4.5, 5.5]);
    expect(drawnRowTops(tops)).toEqual([0, 1, 1.5, 3.5, 4, 4.5, 5.5]);
    expect([0, 1, 2, 3, 4, 5].map((row) => rowHeight(tops, row))).toEqual([1, 0.5, 2, 0.5, 0.5, 1]);
    expect(rowTop(tops, 8)).toBe(7.5); // padding rows go on one unit apart
    expect(rowAtUnits(tops, 4.2)).toBe(4);
    expect(rowAtUnits(tops, 6.6)).toBe(7);
  });
});

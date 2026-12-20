/**
 * TFMX scrolls at the pace of an ordinary module.
 *
 * Owner report (2026-12-20, "mdat.hbtitle", "mdat.monkey island", after the columns were narrowed): "some of them
 * scroll extremely slowly all of them scroll slowly". A row is one row height, so rows per second is the scroll
 * speed. The row unit was the song's most used wait whatever its length in time: 0.17 rows a second in
 * "masterblazer lucasarts", 0.43 in "battle isle-title", 2.08 in 30 songs, 6.25 in hbtitle, against 8.33 for a
 * module at speed 6 and 125 BPM. The unit is now chosen by time (tfmxRulerUnit).
 *
 * Every local TFMX song goes through the app's load route (parseModuleToSong). Asked of each: the grid moves
 * 8.33 to 16.67 rows a second (a module at speed 6 to 3) for most of the song, or a row is one tick, which is
 * the shortest a row can be. The row unit, the ticks of the rows and the text placing are checked by
 * tfmxTextNeverSqueezed and tfmxColumnSpeedIsConstant.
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

const SONGS = resolve(import.meta.dirname, '../../../../public/data/songs/tfmx');
const NAMES = existsSync(SONGS) ? readdirSync(SONGS).filter((f) => f.startsWith('mdat.')).map((f) => f.slice(5)).sort() : [];

describe('TFMX scroll speed', () => {
  it.skipIf(NAMES.length === 0)('every local song scrolls 8.33 to 16.67 rows a second, never slower than a module at speed 6', async () => {
    const out: string[] = [];
    const speeds: Record<string, number> = {};
    for (const name of NAMES) {
      const mdat = readFileSync(`${SONGS}/mdat.${name}`), smpl = existsSync(`${SONGS}/smpl.${name}`) ? readFileSync(`${SONGS}/smpl.${name}`) : Buffer.alloc(0);
      const buffer = (b: Buffer) => b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength) as ArrayBuffer;
      const song = await parseModuleToSong(new File([mdat], `mdat.${name}`), undefined, undefined, undefined, new Map([[`smpl.${name}`, buffer(smpl)]]));
      const native = song.tfmxNative!, unit = native.gridTicksPerRow!;
      // Rows a second of every grid pattern that takes time, weighted by nothing: the median is the song's usual pace.
      const rows = (native.gridJiffiesPerTick ?? []).filter((jiffies) => jiffies > 0).map((jiffies) => 50 / (jiffies * unit)).sort((a, b) => a - b);
      const median = rows[rows.length >> 1] ?? 0;
      speeds[name] = median;
      out.push([name, unit, rows[0]?.toFixed(2), median.toFixed(2), song.patterns[0].channels.map((c) => c.textLanes ?? 1).join('/'), Math.max(...song.patterns.map((p) => p.length))].join('\t'));
      if (unit > 1) expect(median, `${name}: rows a second at ${unit} ticks a row`).toBeGreaterThanOrEqual(8.33);
      expect(median, `${name}: rows a second at ${unit} ticks a row`).toBeLessThanOrEqual(16.67);
    }
    // The songs of the report, and the slowest three before the change.
    for (const name of ['hbtitle', 'monkey island', 'masterblazer lucasarts', 'battle isle-title', 'turrican aliens']) {
      if (name in speeds) expect(speeds[name], name).toBeGreaterThanOrEqual(8.33);
    }
  }, 600000);
});

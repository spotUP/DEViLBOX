/**
 * A .fur read by the TypeScript fallback parser (no WASM) shows its effects as Furnace does.
 * Balmeranda.fur had cells with effect type -1 (an empty slot) and '?' for FFxx (stop song, playback.cpp case 0xff).
 */
import { describe, it, expect, vi } from 'vitest';
import type { TrackerCell } from '@/types/tracker';
import { furnaceRowToTrackerCell } from '../furnaceEditorCells';
import { readSong } from './furnaceFileOpsWasmHarness';

vi.mock('../wasm/FurnaceFileOps', async (original) => ({
  ...(await original<typeof import('../wasm/FurnaceFileOps')>()),
  loadFurFileWasm: () => Promise.reject(new Error('no WASM in this test')),
}));

const SLOTS = ['', '2', '3', '4', '5', '6', '7', '8'];
const effects = (cell: TrackerCell) => {
  const c = cell as unknown as Record<string, number | undefined>;
  return SLOTS.map((s) => [c[`effTyp${s}`] ?? 0, c[`eff${s}`] ?? 0]);
};

describe('Furnace effects through the fallback parser', { timeout: 120_000 }, () => {
  it.each(['Balmeranda.fur', 'Slam_the_Door.fur'])('%s keeps the Furnace codes, FF included', async (name) => {
    const { parseFurnaceFile } = await import('../parsers/FurnaceToSong');
    const song = await parseFurnaceFile(readSong(`furnace/a2600/${name}`), name);
    const sub = song.furnaceNative!.subsongs[0];
    let stops = 0;
    song.patterns.forEach((pattern, p) => pattern.channels.forEach((channel, ch) => {
      expect(channel.channelMeta?.effectNotation).toBe('furnace');
      const rows = sub.channels[ch].patterns.get(sub.orders[ch][song.songPositions.indexOf(p)])?.rows ?? [];
      channel.rows.forEach((cell, r) => {
        const shown = effects(cell);
        if (rows[r]) expect(shown).toEqual(effects(furnaceRowToTrackerCell(rows[r])));
        for (const [typ] of shown) {
          expect(typ).toBeGreaterThanOrEqual(0);
          if (typ === 0xff) stops++;
        }
      });
    }));
    expect(stops).toBeGreaterThan(0);
  });
});

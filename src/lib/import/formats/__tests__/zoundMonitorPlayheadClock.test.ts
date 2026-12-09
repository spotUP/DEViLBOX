/**
 * Regression: the AJSong grid ran ~2 rows ahead of what UADE played. ZoundMonitor is a
 * DTP_Interrupt player, so UADE's CIA-A Timer A count stays 0 and the UADE position
 * subscription never anchored; the grid fell back to the TS scheduler clock. The parser now
 * marks its grid as player-tick exact so UADE's player-tick count drives the playhead.
 */
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'fs';
import { join } from 'path';
import { parseZoundMonitorFile } from '../ZoundMonitorParser';
import { playerTickGridPosition } from '@/lib/tracker/tickGridPosition';

const FIXTURE = join(process.cwd(), 'public/data/songs/zoundmonitor/AJ/AJSong/AJSong');

describe('ZoundMonitor playhead clock', () => {
  it('drives the grid from the player-tick count, row 0 on the first interrupt', async () => {
    const b = readFileSync(FIXTURE);
    const song = await parseZoundMonitorFile(b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength) as ArrayBuffer, 'sng.AJSong');
    expect(song.uadePlayerTickGrid).toBe(true);
    const grid = { speed: song.initialSpeed, songPositions: song.songPositions, patternLengths: song.patterns.map(p => p.length), loopFrom: 0 };
    expect(playerTickGridPosition(1, grid)).toEqual({ songPos: 0, row: 0 });
    // tick 2060 measured live: (2060 - 1) / 6 = row 343 = position 10, row 23 (32-row parts)
    expect(playerTickGridPosition(2060, grid)).toEqual({ songPos: 10, row: 23 });
  });
});

describe('ZoundMonitor unused sample slots', () => {
  it('lists only the slots the song names (AJSong: 6 of 16), keeping slot numbers as ids', async () => {
    const b = readFileSync(FIXTURE);
    const song = await parseZoundMonitorFile(b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength) as ArrayBuffer, 'sng.AJSong');
    expect(song.instruments.map((i) => i.id)).toEqual([1, 2, 3, 4, 5, 6]);
  });
});

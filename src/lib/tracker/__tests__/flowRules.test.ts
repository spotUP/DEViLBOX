import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { flowRules, breakRow } from '../flowRules';
import { timeOrderPositions, type WalkedSong } from '../orderWalk';
import { songStateAtMs } from '../timeToPosition';
import { parseMODFile } from '@/lib/import/formats/MODParser';
import { parseS3MFile } from '@/lib/import/formats/S3MParser';
import type { TrackerCell } from '@/types/tracker';

// The order walk (Auto Dub analysis) and songStateAtMs (TrackerReplayer seek) both read flowRules,
// so the two agree on where a song goes. Speed 6 at 125 BPM = 120 ms per row.
const empty = { effTyp: 0, eff: 0 } as unknown as TrackerCell;
const fx = (effTyp: number, eff: number) => ({ effTyp, eff }) as unknown as TrackerCell;
function pattern(len: number, cells: Record<number, TrackerCell>) {
  const rows = Array.from({ length: len }, (_, r) => cells[r] ?? empty);
  return { id: 'p', name: 'p', length: len, channels: [{ rows }] };
}
function song(format: string, cells: Record<number, TrackerCell>): WalkedSong {
  return {
    format, initialSpeed: 6, initialBPM: 125, songLength: 2, songPositions: [0, 1],
    patterns: [pattern(32, cells), pattern(32, {})],
  } as unknown as WalkedSong;
}
/** Where the walk and the seek helper each say the song is after the first order's rows. */
function both(s: WalkedSong) {
  const walk = timeOrderPositions(s);
  const firstRows = walk.rowTimes[0].length;
  const seek = songStateAtMs(s, firstRows * 120 + 1, flowRules(s));
  return { walkOrders: walk.positions.length, firstRows, seek: [seek.songPos, seek.pattPos] };
}

describe('flowRules', () => {
  it('F00 stops only where the playing engine stops (libpt4, hively), not under libopenmpt', () => {
    expect(flowRules({ format: 'MOD' }).f00Stops).toBe(false);
    expect(flowRules({ format: 'XM' }).f00Stops).toBe(false);
    expect(flowRules({ format: 'S3M' }).f00Stops).toBe(false);
    expect(flowRules({ format: 'IT' }).f00Stops).toBe(false);
    expect(flowRules({ format: 'HVL' }).f00Stops).toBe(true);
    expect(flowRules({ format: 'MOD', uadePatternLayout: { formatId: 'pt41' } as never }).f00Stops).toBe(true);
  });

  it('walk and seek agree on F00: MOD plays on, HVL stops on the row', () => {
    const mod = both(song('MOD', { 4: fx(0xF, 0) }));
    expect(mod).toEqual({ walkOrders: 2, firstRows: 32, seek: [1, 0] });
    const hvl = both(song('HVL', { 4: fx(0xF, 0) }));
    expect(hvl.walkOrders).toBe(1);
    expect(hvl.firstRows).toBe(4);
    expect(songStateAtMs(song('HVL', { 4: fx(0xF, 0) }), 10_000, flowRules({ format: 'HVL' }))).toMatchObject({ songPos: 0, pattPos: 4 });
  });

  it('Dxx is BCD for S3M, XM and HVL, hex for IT; walk and seek land on the same row', () => {
    expect(breakRow(flowRules({ format: 'S3M' }), 0x10)).toBe(10);
    expect(breakRow(flowRules({ format: 'XM' }), 0x10)).toBe(10);
    expect(breakRow(flowRules({ format: 'HVL' }), 0x10)).toBe(10);
    expect(breakRow(flowRules({ format: 'IT' }), 0x10)).toBe(16);
    for (const format of ['S3M', 'XM', 'IT']) {
      const s = song(format, { 2: fx(0xD, 0x10) });
      const walk = timeOrderPositions(s);
      const want = format === 'IT' ? 16 : 10;
      expect(walk.positions[1]).toMatchObject({ startRow: want });
      expect(songStateAtMs(s, 3 * 120 + 1, flowRules(s))).toMatchObject({ songPos: 1, pattPos: want });
    }
  });

  it('EEx pattern delay runs for MOD in walk and seek', () => {
    const s = song('MOD', { 1: fx(0xE, 0xE2) });
    expect(flowRules(s).patternDelay).toBe(true);
    expect(timeOrderPositions(s).rowTimes[0][2]).toBeCloseTo(4 * 0.12, 6);
    expect(songStateAtMs(s, 4 * 120 - 1, flowRules(s))).toMatchObject({ songPos: 0, pattPos: 1 });
    expect(songStateAtMs(s, 4 * 120, flowRules(s))).toMatchObject({ songPos: 0, pattPos: 2 });
  });

  it('real songs: the walk on Startrekker and S3M songs matches the seek helper at the song end', async () => {
    const load = (p: string) => { const b = readFileSync(resolve(p)); return b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength); };
    const st = await parseMODFile(load('public/data/songs/startrekker-am/silent sleep.mod'), 'silent sleep.mod');
    const s3m = parseS3MFile(load('public/data/songs/ad-lib/Screamtracker 3 AdLib/Falcon (PL)/voices and visions vol.1.s3m'), 'voices and visions vol.1.s3m');
    for (const s of [st, s3m]) {
      const walk = timeOrderPositions(s);
      const last = walk.positions[walk.positions.length - 1];
      const lastTimes = walk.rowTimes[walk.rowTimes.length - 1];
      const at = songStateAtMs(s, lastTimes[lastTimes.length - 1] * 1000 + 1, flowRules(s));
      expect(at.songPos).toBe(last.index);
      console.log(`[flow] ${s.format} ${s.name}: ${walk.positions.length} positions, last ${last.index}:${last.startRow}`);
    }
  });
});

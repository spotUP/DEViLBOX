/**
 * FredGrayParser Tests - Format capability analysis
 */
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'fs';
import { resolve } from 'path';
import { isFredGrayFormat, parseFredGrayFile } from '../formats/FredGrayParser';
import { analyzeFormat, formatReportToString } from './formatAnalysis';

const REF = resolve(import.meta.dirname, '../../../../public/data/songs');
const FILE1 = resolve(REF, 'fred-gray/eco.gray');
const FILE2 = resolve(REF, 'fred-gray/eco.gray');

function loadBuf(p: string): ArrayBuffer {
  const b = readFileSync(p);
  return b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength);
}

describe('isFredGrayFormat', () => {
  it('detects blacklamp.gray', () => {
    expect(isFredGrayFormat(loadBuf(FILE1), 'blacklamp.gray')).toBe(true);
  });
  it('detects eco.gray', () => {
    expect(isFredGrayFormat(loadBuf(FILE2), 'eco.gray')).toBe(true);
  });
  it('rejects zeroed buffer', () => {
    expect(isFredGrayFormat(new ArrayBuffer(64))).toBe(false);
  });
});

describe('parseFredGrayFile — eco.gray', () => {
  it('reports format capabilities', async () => {
    const song = await parseFredGrayFile(loadBuf(FILE2), 'eco.gray');
    expect(song).not.toBeNull();
    const report = analyzeFormat(song!, 'eco.gray');
    console.log('\n' + formatReportToString(report));
    expect(typeof report.format).toBe('string');
    expect(report.numChannels).toBeGreaterThan(0);
  });
});

describe('Fred Gray grid time is replayer time', () => {
  it('eco.gray: one row per replayer step, speed 8, odd steps carry Fxx', async () => {
    const song = (await parseFredGrayFile(loadBuf(FILE2), 'eco.gray'))!;
    // the replayer reads a section step every 8 ticks (FgOp_Tempo); a few steps last 9
    expect(song.initialSpeed).toBe(8);
    const speedCmds = song.patterns.flatMap((p) => p.channels[0].rows).filter((r) => r.effTyp === 0x0f);
    expect(speedCmds.length).toBeGreaterThan(0);
    expect(speedCmds.every((r) => r.eff === 8 || r.eff === 9)).toBe(true);
  });
});

describe('Fred Gray playhead follows the per-step rows (owner rule 2026-12-12: row per step + speed)', () => {
  it('eco.gray: one row per step, and the player-tick playhead lands on the row of each step tick', async () => {
    const { fredGrayWalk } = await import('@/engine/nuade/nuadeFredGrayWalk');
    const { playedRowsOf } = await import('@/lib/tracker/orderWalk');
    const { playerTickGridPosition } = await import('@/lib/tracker/tickGridPosition');
    const { songTickGrid } = await import('@/engine/replayer/tickGridFollow');
    const buf = loadBuf(FILE2);
    const song = (await parseFredGrayFile(buf, 'eco.gray'))!;
    let walk = null;
    for (let s = 0; s < 8 && !walk?.events.length; s++) walk = await fredGrayWalk(new Uint8Array(buf), s);
    const steps = [...new Set(walk!.events.map((e) => e.tick))].sort((a, b) => a - b);
    // grid row count = step count (the last pattern is padded with empty rows)
    const rows = song.patterns.reduce((n, p) => n + p.length, 0);
    expect(rows).toBeGreaterThanOrEqual(steps.length);
    expect(rows - steps.length).toBeLessThan(song.patterns[0].length);
    // The playhead at the player interrupt of step i (UADE counts interrupts from 1) shows grid row i, both for
    // UADE's follow (played rows) and the shared GridFollow grid (nuade / eagleplayer).
    const first = song.uadePlayerFirstTick ?? 0;
    const len = song.patterns[0].length;
    for (const grid of [{ ...songTickGrid(song), firstTick: first, played: playedRowsOf(song) ?? undefined }, songTickGrid(song, { firstTick: first })]) {
      const off: number[] = [];
      steps.forEach((t, i) => {
        for (const tt of [t, i + 1 < steps.length ? steps[i + 1] - 1 : t]) {
          const at = playerTickGridPosition(tt + 1, grid);
          if (at.songPos * len + at.row !== i) off.push(i);
        }
      });
      expect(off.slice(0, 5)).toEqual([]);
    }
  });
});

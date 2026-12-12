/**
 * FredGrayParser Tests - Format capability analysis
 */
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'fs';
import { resolve } from 'path';
import { isFredGrayFormat, parseFredGrayFile } from '../formats/FredGrayParser';
import { fredGrayWalk } from '@/engine/nuade/nuadeFredGrayWalk';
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
  it('eco.gray: row = most common step (8), no Fxx, each note on its tick row with EDx for its offset', async () => {
    const song = (await parseFredGrayFile(loadBuf(FILE2), 'eco.gray'))!;
    const w = (await fredGrayWalk(new Uint8Array(loadBuf(FILE2)), 1))!;
    const ticks = [...new Set(w.events.map((e) => e.tick))].sort((a, b) => a - b);
    const first = ticks[0];
    const speed = song.initialSpeed;
    expect(speed).toBe(8); // the replayer reads a section step every 8 ticks (FgOp_Tempo); a few steps last 9
    expect(song.uadePlayerFirstTick).toBe(first);
    const fxx = song.patterns.flatMap((p) => p.channels.flatMap((c) => c.rows.filter((r) => r.effTyp === 0x0f || r.effTyp2 === 0x0f)));
    expect(fxx).toEqual([]);
    const span = ticks[ticks.length - 1] - first;
    expect(song.patterns.length * 64 * speed).toBeGreaterThan(span);
    expect((song.patterns.length - 1) * 64 * speed).toBeLessThanOrEqual(span);
    const layout = song.uadePatternLayout!;
    const seen = new Set<string>();
    let delayed = 0;
    for (const e of w.events) {
      const r = Math.floor((e.tick - first) / speed), offset = (e.tick - first) % speed;
      if (seen.has(`${r}:${e.voice}`)) continue;
      seen.add(`${r}:${e.voice}`);
      const cell = song.patterns[Math.floor(r / 64)].channels[e.voice].rows[r % 64];
      expect(layout.getCellFileOffset!(Math.floor(r / 64), r % 64, e.voice)).toBe(e.at);
      if (cell.note !== 0 && offset > 0) delayed++;
      expect([cell.effTyp, cell.eff]).toEqual(offset > 0 && cell.note !== 0 ? [0x0e, 0xd0 | offset] : [0, 0]);
    }
    expect(delayed).toBeGreaterThan(0);
  });

});

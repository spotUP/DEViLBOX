import { describe, it, expect } from 'vitest';
import { readFileSync } from 'fs';
import { resolve } from 'path';
import { isSteveBarrettFormat, parseSteveBarrettFile } from '../formats/SteveBarrettParser';
import { analyzeFormat, formatReportToString } from './formatAnalysis';

const REF = resolve(import.meta.dirname, '../../../../public/data/songs');

const FILE1 = resolve(REF, 'steve-barrett/street fighter.sb');
const FILE2 = resolve(REF, 'steve-barrett/street_fighter.sb');

function loadBuf(p: string): ArrayBuffer {
  const b = readFileSync(p);
  return b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength);
}

describe('isSteveBarrettFormat', () => {
  it('detects FILE1', () => {
    expect(isSteveBarrettFormat(loadBuf(FILE1))).toBe(true);
  });
  it('detects FILE2', () => {
    expect(isSteveBarrettFormat(loadBuf(FILE2))).toBe(true);
  });
  it('rejects zeroed buffer', () => {
    expect(isSteveBarrettFormat(new ArrayBuffer(256))).toBe(false);
  });
});

describe('parseSteveBarrettFile — advanced ski simulator.sb', () => {
  it('parses without throwing', () => {
    expect(() => parseSteveBarrettFile(loadBuf(FILE1), 'advanced ski simulator.sb')).not.toThrow();
  });
  it('reports format capabilities', () => {
    const song = parseSteveBarrettFile(loadBuf(FILE1), 'advanced ski simulator.sb');
    const report = analyzeFormat(song, 'advanced ski simulator.sb');
    console.log('\n' + formatReportToString(report));
    expect(typeof report.format).toBe('string');
    expect(report.numChannels).toBeGreaterThan(0);
  });
});

describe('parseSteveBarrettFile — artificial dreams.sb', () => {
  it('parses without throwing', () => {
    expect(() => parseSteveBarrettFile(loadBuf(FILE2), 'artificial dreams.sb')).not.toThrow();
  });
  it('reports format capabilities', () => {
    const song = parseSteveBarrettFile(loadBuf(FILE2), 'artificial dreams.sb');
    const report = analyzeFormat(song, 'artificial dreams.sb');
    console.log('\n' + formatReportToString(report));
    expect(typeof report.format).toBe('string');
    expect(report.numChannels).toBeGreaterThan(0);
  });
});

// SB-MISSING-NOTES-KEYBOARD (2026-12-10): the instruments were empty 'Synth' shells with no sound of their own, so the
// keyboard (useNoteInput -> ToneEngine.triggerNoteAttack) had nothing of the song's to play. Each is now the sampler
// its wave record names (sample from the 8SVX chain, repeat from the record), the shape every Amiga sample format uses.
describe('Steve Barrett instruments play outside the song', () => {
  it('every instrument the grid uses is a sampler holding its 8SVX sample', () => {
    const buf = loadBuf(FILE2);
    const song = parseSteveBarrettFile(buf, 'street_fighter.sb');
    const used = new Set(song.patterns.flatMap((p) => p.channels.flatMap((c) => c.rows.map((r) => r.instrument))));
    used.delete(0);
    expect(used.size).toBeGreaterThan(1);
    const bytes = new Uint8Array(buf);
    for (const id of used) {
      const inst = song.instruments.find((i) => i.id === id);
      expect(inst?.synthType, `instrument ${id}`).toBe('Sampler');
      // pcm8ToWAV writes 16-bit PCM: each frame is a module byte << 8.
      const pcm = new Int16Array((inst!.sample!.audioBuffer as ArrayBuffer).slice(44));
      expect(pcm.length, `instrument ${id} frames`).toBeGreaterThan(100);
      expect(pcm.some((x) => x !== 0), `instrument ${id} is not silence`).toBe(true);
      // The PCM is module bytes: the first 32 samples sit somewhere in the file.
      const head = Array.from(pcm.subarray(0, 32), (x) => (x >> 8) & 0xff);
      const found = bytes.findIndex((_, o) => head.every((h, k) => bytes[o + k] === h));
      expect(found, `instrument ${id} sample comes from the module`).toBeGreaterThan(0);
    }
  });
});

describe('Steve Barrett playhead follows the grid Fxx (STEVEBARRETT-GRID-TIME)', () => {
  it('street_fighter.sb with tempo changes: every row starts on the tick its speed in force gives, for the follow and the seek', async () => {
    const { songTickGrid } = await import('@/engine/replayer/tickGridFollow');
    const { tickGridPosition, gridRowSpan } = await import('@/lib/tracker/tickGridPosition');
    const song = parseSteveBarrettFile(loadBuf(FILE2), 'street_fighter.sb')!;
    const rows = song.patterns.flatMap((p) => p.channels[0].rows);
    // The corpus song keeps one tempo; set the speed changes the parser writes for a tempo byte (row step = tempo + 1).
    Object.assign(rows[5], { effTyp: 0x0f, eff: 3 });
    Object.assign(rows[70], { effTyp: 0x0f, eff: 5 });
    Object.assign(rows[71], { effTyp: 0x0f, eff: 2 });
    const grid = songTickGrid(song);
    expect(grid.played).toBeDefined();
    let tick = song.uadePlayerFirstTick!, speed = song.initialSpeed;
    const len = song.patterns[0].length;
    const off: number[] = [];
    rows.forEach((c, r) => {
      if (c.effTyp === 0x0f && c.eff > 0 && c.eff < 0x20) speed = c.eff;
      const songPos = Math.floor(r / len), row = r % len;
      const span = gridRowSpan(grid, songPos, row);
      const at = tickGridPosition(tick + speed - 1, grid);
      if (span.from !== tick || span.to !== tick + speed || at.songPos !== songPos || at.row !== row) off.push(r);
      tick += speed;
    });
    expect(off.slice(0, 5)).toEqual([]);
  });
});

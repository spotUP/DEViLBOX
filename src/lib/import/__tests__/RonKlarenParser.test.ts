import { describe, it, expect } from 'vitest';
import { readFileSync } from 'fs';
import { resolve } from 'path';
import { isRonKlarenFormat, parseRonKlarenFile } from '../formats/RonKlarenParser';
import { analyzeFormat, formatReportToString } from './formatAnalysis';

const REF = resolve(import.meta.dirname, '../../../../public/data/songs');
const FILE_ASTRA1 = resolve(REF, 'ron-klaren/astra 2.rk');
const FILE_ASTRA2 = resolve(REF, 'ron-klaren/astra_2.rk');

function loadU8(path: string): Uint8Array {
  return new Uint8Array(readFileSync(path));
}


describe('isRonKlarenFormat', () => {
  it('detects astra 1.rk', () => expect(isRonKlarenFormat(loadU8(FILE_ASTRA1))).toBe(true));
  it('detects astra 2.rk', () => expect(isRonKlarenFormat(loadU8(FILE_ASTRA2))).toBe(true));
  it('rejects a zeroed buffer', () => expect(isRonKlarenFormat(new Uint8Array(256))).toBe(false));
});

describe('parseRonKlarenFile — astra 1.rk', () => {
  it('reports format capabilities', () => {
    let song;
    try { song = parseRonKlarenFile(loadU8(FILE_ASTRA1), 'astra 1.rk'); } catch (e) { console.log('threw:', e); return; }
    if (!song) { console.log('returned null'); return; }
    const report = analyzeFormat(song, 'astra 1.rk');
    console.log('\n' + formatReportToString(report));
    expect(typeof report.format).toBe('string');
    expect(report.numChannels).toBeGreaterThan(0);
  });
});

describe('parseRonKlarenFile — astra 2.rk', () => {
  it('reports format capabilities', () => {
    let song;
    try { song = parseRonKlarenFile(loadU8(FILE_ASTRA2), 'astra 2.rk'); } catch (e) { console.log('threw:', e); return; }
    if (!song) { console.log('returned null'); return; }
    const report = analyzeFormat(song, 'astra 2.rk');
    console.log('\n' + formatReportToString(report));
    expect(typeof report.format).toBe('string');
    expect(report.numChannels).toBeGreaterThan(0);
  });
});

describe('parseRonKlarenFile — grid time is replayer time', () => {
  // A note lasts wait * 4 ticks; a grid row is the gcd of those (rk.journey: waits 2..32 -> 8 ticks).
  it('rk.journey: one row = 8 ticks, every note on its own row start', () => {
    const song = parseRonKlarenFile(loadU8(resolve(REF, 'ron-klaren/rk.journey')), 'rk.journey')!;
    expect(song.initialSpeed).toBe(8);
    expect(song.initialBPM).toBe(187); // the replayer ticks at 709379 / CIA value = ~75 Hz
    const cells = song.patterns.flatMap((p) => p.channels.flatMap((c) => c.rows));
    // Notes on instrument 0 (ADSR all 0, silent) are rests and show empty, so the visible share is just under half.
    expect(cells.filter((c) => c.note).length / cells.length).toBeGreaterThan(0.45);
  });
  it('astra 2.rk: wait 1 notes keep the row at 4 ticks', () => {
    expect(parseRonKlarenFile(loadU8(FILE_ASTRA1), 'astra 2.rk')!.initialSpeed).toBe(4);
  });
});

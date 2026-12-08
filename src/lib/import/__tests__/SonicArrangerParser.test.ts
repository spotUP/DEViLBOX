/**
 * SonicArrangerParser Tests - Format capability analysis
 *
 * API:
 *   isSonicArrangerFormat(buffer: ArrayBuffer): boolean
 *   parseSonicArrangerFile(buffer: ArrayBuffer, filename: string): Promise<TrackerSong>
 */
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'fs';
import { resolve } from 'path';
import { isSonicArrangerFormat, parseSonicArrangerFile } from '../formats/SonicArrangerParser';
import { analyzeFormat, formatReportToString } from './formatAnalysis';

const REF = resolve(import.meta.dirname, '../../../../public/data/songs');
const FILE1 = resolve(REF, 'sonic-arranger/mega end.sa');
const FILE2 = resolve(REF, 'sonic-arranger/almighty.sa');

function loadBuf(path: string): ArrayBuffer {
  const buf = readFileSync(path);
  return buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength);
}

describe('isSonicArrangerFormat', () => {
  it('detects snake1.sa', () => {
    expect(isSonicArrangerFormat(loadBuf(FILE1))).toBe(true);
  });
  it('detects space taxi - title.sa', () => {
    expect(isSonicArrangerFormat(loadBuf(FILE2))).toBe(true);
  });
  it('rejects a zeroed buffer', () => {
    expect(isSonicArrangerFormat(new ArrayBuffer(64))).toBe(false);
  });
});

describe('parseSonicArrangerFile — snake1.sa', () => {
  it('parses without throwing', async () => {
    await expect(
      parseSonicArrangerFile(loadBuf(FILE1), 'snake1.sa')
    ).resolves.toBeDefined();
  });

  it('reports format capabilities', async () => {
    const song = await parseSonicArrangerFile(loadBuf(FILE1), 'snake1.sa');
    if (!song) {
      console.log('Parser returned null for snake1.sa');
      return;
    }
    const report = analyzeFormat(song, 'snake1.sa');
    console.log('\n' + formatReportToString(report));
    expect(typeof report.format).toBe('string');
    expect(report.numChannels).toBeGreaterThan(0);
  });
});

describe('parseSonicArrangerFile — space taxi - title.sa', () => {
  it('parses without throwing', async () => {
    await expect(
      parseSonicArrangerFile(loadBuf(FILE2), 'space taxi - title.sa')
    ).resolves.toBeDefined();
  });

  it('reports format capabilities', async () => {
    const song = await parseSonicArrangerFile(loadBuf(FILE2), 'space taxi - title.sa');
    if (!song) {
      console.log('Parser returned null for space taxi - title.sa');
      return;
    }
    const report = analyzeFormat(song, 'space taxi - title.sa');
    console.log('\n' + formatReportToString(report));
    expect(typeof report.format).toBe('string');
    expect(report.numChannels).toBeGreaterThan(0);
  });
});

describe('parseSonicArrangerFile position table (the editor Info line)', () => {
  it('lists note transpose, sound transpose and pattern start per voice for every song position', async () => {
    const song = await parseSonicArrangerFile(loadBuf(FILE1), 'mega end.sa');
    const table = song.positionTable!;
    expect(table.followsSongPosition).toBe(true);
    expect(table.voices.map((v) => v.label)).toEqual(['Voice 1', 'Voice 2', 'Voice 3', 'Voice 4']);
    for (const voice of table.voices) {
      expect(voice.columns).toEqual(['Note Transpose', 'Sound Transpose', 'Start']);
      expect(voice.rows).toHaveLength(song.songPositions.length);
      for (const row of voice.rows) expect(row.join(' ')).toMatch(/^[0-9A-F]{2} [0-9A-F]{2} [0-9A-F]{4}$/);
    }
  });
});

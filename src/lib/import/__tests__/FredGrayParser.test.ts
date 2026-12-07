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

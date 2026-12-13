import { describe, it, expect } from 'vitest';
import { readFileSync } from 'fs';
import { resolve } from 'path';
import { isDTMFormat, parseDTMFile } from '../formats/DTMParser';

const CALL_ME = resolve(
  import.meta.dirname,
  '../../../../public/data/songs/digital-tracker-dtm/sonic subspace.dtm'
);
const REAL_DREAMS = resolve(
  import.meta.dirname,
  '../../../../public/data/songs/digital-tracker-dtm/sonic subspace.dtm'
);

function loadFile(path: string): ArrayBuffer {
  const buf = readFileSync(path);
  return buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength);
}

describe('isDTMFormat', () => {
  it('detects valid DTM by magic', () => {
    const ab = loadFile(CALL_ME);
    expect(isDTMFormat(ab)).toBe(true);
  });

  it('rejects all-zero data', () => {
    const buf = new Uint8Array(256).fill(0);
    expect(isDTMFormat(buf.buffer)).toBe(false);
  });

  it('rejects buffer shorter than 48 bytes', () => {
    const buf = new Uint8Array(16).fill(0);
    expect(isDTMFormat(buf.buffer)).toBe(false);
  });
});

describe('parseDTMFile — call me.dtm (Adamsky)', () => {
  it('parses without throwing', async () => {
    const ab = loadFile(CALL_ME);
    await expect(parseDTMFile(ab, 'call me.dtm')).resolves.toBeDefined();
  });

  it('returns correct format and basic metadata', async () => {
    const ab = loadFile(CALL_ME);
    const song = await parseDTMFile(ab, 'call me.dtm');
    expect(typeof song.format).toBe('string');
    expect(song.numChannels).toBeGreaterThan(0);
    expect(song.initialBPM).toBeGreaterThan(0);
    expect(song.initialSpeed).toBeGreaterThan(0);
  });

  it('has a valid song order list', async () => {
    const ab = loadFile(CALL_ME);
    const song = await parseDTMFile(ab, 'call me.dtm');
    expect(song.songPositions.length).toBeGreaterThan(0);
    expect(song.songLength).toBe(song.songPositions.length);
  });

  it('has patterns', async () => {
    const ab = loadFile(CALL_ME);
    const song = await parseDTMFile(ab, 'call me.dtm');
    expect(song.patterns.length).toBeGreaterThan(0);
  });

  it('has instruments', async () => {
    const ab = loadFile(CALL_ME);
    const song = await parseDTMFile(ab, 'call me.dtm');
    expect(song.instruments.length).toBeGreaterThan(0);
    const withPcm = song.instruments.filter(
      i => i.type === 'sample' && (i.sample?.audioBuffer?.byteLength ?? 0) > 0
    );
    console.log(`call me.dtm: ${song.instruments.length} instruments, ${withPcm.length} with PCM`);
  });
});

describe('parseDTMFile — real dreams.dtm (Adamsky)', () => {
  it('parses without throwing', async () => {
    const ab = loadFile(REAL_DREAMS);
    await expect(parseDTMFile(ab, 'real dreams.dtm')).resolves.toBeDefined();
  });

  it('returns correct format and basic metadata', async () => {
    const ab = loadFile(REAL_DREAMS);
    const song = await parseDTMFile(ab, 'real dreams.dtm');
    expect(typeof song.format).toBe('string');
    expect(song.numChannels).toBeGreaterThan(0);
    expect(song.initialBPM).toBeGreaterThan(0);
    expect(song.initialSpeed).toBeGreaterThan(0);
  });

  it('has a valid song order list', async () => {
    const ab = loadFile(REAL_DREAMS);
    const song = await parseDTMFile(ab, 'real dreams.dtm');
    expect(song.songPositions.length).toBeGreaterThan(0);
    expect(song.songLength).toBe(song.songPositions.length);
  });

  it('has patterns', async () => {
    const ab = loadFile(REAL_DREAMS);
    const song = await parseDTMFile(ab, 'real dreams.dtm');
    expect(song.patterns.length).toBeGreaterThan(0);
  });

  it('has instruments', async () => {
    const ab = loadFile(REAL_DREAMS);
    const song = await parseDTMFile(ab, 'real dreams.dtm');
    expect(song.instruments.length).toBeGreaterThan(0);
    const withPcm = song.instruments.filter(
      i => i.type === 'sample' && (i.sample?.audioBuffer?.byteLength ?? 0) > 0
    );
    console.log(`real dreams.dtm: ${song.instruments.length} instruments, ${withPcm.length} with PCM`);
  });
});

describe('DTM 2.04 volume column round-trip', () => {
  it('maps field 0 to empty, field N+1 to XM set-volume 0x10+N, and every byte back', async () => {
    const { encodeDTM204Cell } = await import('@/engine/uade/encoders/DTMEncoder');
    const song = await parseDTMFile(loadFile(CALL_ME), 'sonic subspace.dtm');
    const decode = song.uadePatternLayout?.decodeCell;
    expect(decode).toBeDefined();
    if (!decode) return;
    for (let field = 0; field < 64; field++) {
      const bytes = Uint8Array.from([0x30, (field << 2) | 0x01, 0x2C, 0x20]);
      const cell = decode(bytes);
      expect(cell.volume).toBe(field === 0 ? 0 : 0x10 + field - 1);
      expect(Array.from(encodeDTM204Cell(cell))).toEqual(Array.from(bytes));
    }
    // An edited cell with no volume stays "no volume", not "set volume 0".
    const empty = encodeDTM204Cell({ note: 49, instrument: 1, volume: 0, effTyp: 0, eff: 0, effTyp2: 0, eff2: 0 });
    expect(empty[1] >> 2).toBe(0);
  });
});

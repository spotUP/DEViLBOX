import { describe, it, expect } from 'vitest';
import { readFileSync } from 'fs';
import { resolve } from 'path';
import { isRJPFormat, parseRJPFile, rjpNoteByte } from '../formats/RichardJosephParser';
import { analyzeFormat, formatReportToString } from './formatAnalysis';

// Richard Joseph Player is a two-file format: song data (.sng) + sample data (.ins).
// isRJPFormat and parseRJPFile operate on the song data (.sng) file only.
// The companion .ins file holds PCM samples and is not parsed here.
//
// The format contains NO instrument names — the player source (Richard Joseph Player_v2.asm)
// sets EPS_Adr, EPS_Length, EPS_Volume, EPS_Type, EPS_Flags but never EPS_Name.

const REF = resolve(import.meta.dirname, '../../../../public/data/songs');
const FILE_SNG = resolve(REF, 'richard-joseph/cannon fodder (intro).sng');

function loadU8(path: string): Uint8Array {
  return new Uint8Array(readFileSync(path));
}

function loadBuf(path: string): ArrayBuffer {
  const buf = readFileSync(path);
  return buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength);
}

describe('isRJPFormat', () => {
  it('detects cannon fodder (intro).sng', () => expect(isRJPFormat(loadU8(FILE_SNG))).toBe(true));
  it('rejects a zeroed buffer', () => expect(isRJPFormat(new Uint8Array(64))).toBe(false));
  it('rejects a buffer that is too short', () => expect(isRJPFormat(new Uint8Array(8))).toBe(false));
});

describe('parseRJPFile — cannon fodder (intro).sng', () => {
  it('reports format capabilities', async () => {
    let song;
    try { song = await parseRJPFile(loadBuf(FILE_SNG), 'cannon fodder (intro).sng'); } catch (e) { console.log('threw:', e); return; }
    if (!song) { console.log('returned null'); return; }
    const report = analyzeFormat(song, 'cannon fodder (intro).sng');
    console.log('\n' + formatReportToString(report));
    expect(typeof report.format).toBe('string');
    expect(report.numChannels).toBeGreaterThan(0);
  });

  it('extracts 25 instrument placeholders', async () => {
    const song = await parseRJPFile(loadBuf(FILE_SNG), 'cannon fodder (intro).sng');
    // First chunk (sample descriptors) is 800 bytes (header longword at 0x08) → 800/32 = 25 samples
    expect(song.instruments).toHaveLength(25);
  });

  it('leaves instruments unnamed (the format stores no names) and keeps every slot', async () => {
    const song = await parseRJPFile(loadBuf(FILE_SNG), 'cannon fodder (intro).sng');
    expect(song.instruments[0].name).toBe('');
    expect(song.instruments[24].name).toBe('');
  });

  it('detects 2 subsongs', async () => {
    const song = await parseRJPFile(loadBuf(FILE_SNG), 'cannon fodder (intro).sng');
    // Song name contains subsong count: chunk 2 (subsong table) is 8 bytes, 4 bytes per subsong → 2
    expect(song.name).toContain('2 sub');
  });

  it('stores loop metadata on each instrument', async () => {
    const song = await parseRJPFile(loadBuf(FILE_SNG), 'cannon fodder (intro).sng');
    for (const inst of song.instruments) {
      expect(inst.metadata?.rjpSample).toBeDefined();
      const rjp = inst.metadata!.rjpSample as { loopStart: number; loopSize: number; hasLoop: boolean; lengthBytes: number };
      expect(rjp.loopSize).toBeGreaterThanOrEqual(0);
      expect(typeof rjp.hasLoop).toBe('boolean');
    }
  });

  it('has 4 channels', async () => {
    const song = await parseRJPFile(loadBuf(FILE_SNG), 'cannon fodder (intro).sng');
    expect(song.numChannels).toBe(4);
  });
});

// The replayer (third-party/nuade/players/richardjoseph/richardjoseph.c) holds each row rowLength x speed ticks per voice
// and command 1 releases the note. One grid row per event left the bottom half of every pattern empty (aquatic games:
// 76 filled cells in the bottom halves against 396 in the top halves) and showed each release as vibrato.
describe('Richard Joseph grid is the replayer tick timeline', () => {
  const RJ = resolve(REF, 'richard-joseph/Richard Joseph');
  const halves = (song: Awaited<ReturnType<typeof parseRJPFile>>) => {
    let top = 0, bottom = 0, releases = 0, vibrato = 0;
    for (const p of song.patterns) for (const ch of p.channels) ch.rows.forEach((c, r) => {
      if (c.note === 97) releases++;
      if (c.effTyp === 0x04) vibrato++;
      if (c.note || c.instrument || c.effTyp) { if (r < p.length / 2) top++; else bottom++; }
    });
    return { top, bottom, releases, vibrato };
  };
  for (const name of ['aquatic games.sng', 'blob.sng']) {
    it(`${name}: the bottom half of the patterns is as full as the top half`, async () => {
      const h = halves(await parseRJPFile(loadBuf(resolve(RJ, name)), name));
      expect(h.bottom).toBeGreaterThan(h.top * 0.8);
      expect(h.vibrato).toBe(0);
    });
  }
  it('aquatic games.sng: command 1 shows as a release (note off)', async () => {
    expect(halves(await parseRJPFile(loadBuf(resolve(RJ, 'aquatic games.sng')), 'aquatic games.sng')).releases).toBeGreaterThan(0);
  });
  it('a note byte indexes the period table by half its value: byte 22 is entry 11, period 856, C-1', () => {
    expect(rjpNoteByte(13)).toBe(22);
    expect(rjpNoteByte(24)).toBe(0); // entry 0, period 453, B-1
  });
});

// A grid row is one speed count (stepRowClock.ts rule). The gcd of all row tick counts alone collapsed to 1 tick on
// ingame 1 (speed 5; voice 3 runs its first row at the replayer's start speed 6, so every later row of it is 1 tick off):
// 31 patterns at 3.0% notes, scrolling at tick rate. Those off-grid rows now carry their offset as a note delay.
describe('Richard Joseph grid row is a speed count', () => {
  const RJ = resolve(REF, 'richard-joseph/Richard Joseph');
  it('ingame 1.sng: 5-tick rows, every note kept, offsets as EDx', async () => {
    const song = await parseRJPFile(loadBuf(resolve(RJ, 'ingame 1.sng')), 'ingame 1.sng');
    expect(song.initialSpeed).toBe(5);
    let notes = 0, cells = 0, delayed = 0;
    const onsets: number[] = [];
    song.patterns.forEach((p, pi) => p.channels.forEach((ch, c) => ch.rows.forEach((cell, r) => {
      cells++;
      if (cell.note) notes++;
      if (cell.effTyp2 === 0x0e) delayed++;
      if (c === 2 && cell.note) onsets.push((pi * p.length + r) * 5 + (cell.effTyp2 === 0x0e ? cell.eff2 & 15 : 0));
    })));
    expect(notes).toBe(236); // the same notes the 1-tick grid showed
    expect(notes / cells).toBeGreaterThan(0.1); // was 0.03
    expect(delayed).toBeGreaterThan(0);
    expect(onsets.slice(0, 4)).toEqual([0, 11, 71, 116]); // the replayer's ticks, as on the 1-tick grid
  });
  it('aquatic games.sng: speed 2 throughout, so a row is 2 ticks and nothing is delayed', async () => {
    const song = await parseRJPFile(loadBuf(resolve(RJ, 'aquatic games.sng')), 'aquatic games.sng');
    expect(song.initialSpeed).toBe(2);
    expect(song.patterns.some((p) => p.channels.some((ch) => ch.rows.some((c) => c.effTyp2 === 0x0e)))).toBe(false);
  });
});

// Sample descriptor as the replayer reads it (third-party/nuade/players/richardjoseph/rjp_module.c): +16 attack offset,
// +18 attack length, +20 loop offset, +22 loop length (words; loop <= 1 word = none). Paula plays the attack once, then
// repeats the loop. The parser read +16/+18/+20 as loop start / one-shot / loop length, so a key started at the sample
// start instead of the attack and the loop came from the wrong field.
describe('Richard Joseph instrument sample is what Paula plays', () => {
  const SMP_BASE = 4; // the sample file's first long is not sample data (RJP_SAMPLE_BASE)

  async function instrumentPcm(dir: string, name: string, inst: number) {
    const sng = resolve(REF, dir, `${name}.sng`);
    const ins = readFileSync(resolve(REF, dir, `${name}.ins`));
    const companions = new Map([[`${name}.ins`, ins.buffer.slice(ins.byteOffset, ins.byteOffset + ins.byteLength)]]);
    const song = await parseRJPFile(loadBuf(sng), `${name}.sng`, companions);
    const sample = song.instruments[inst - 1].sample!;
    const wav = new DataView(sample.audioBuffer as ArrayBuffer);
    const pcm = (start: number, len: number) => Array.from({ length: len }, (_, i) => wav.getInt16(44 + (start + i) * 2, true) >> 8);
    const smp = (start: number, len: number) => Array.from(new Int8Array(ins.buffer, ins.byteOffset + SMP_BASE + start, len));
    return { sample, pcm, smp };
  }

  it('starts at the attack offset (cannon fodder intro, instrument 8: +16 = 546 words, +18 = 13720 words, no loop)', async () => {
    const { sample, pcm, smp } = await instrumentPcm('richard-joseph', 'cannon fodder (intro)', 8);
    expect(pcm(0, 27440)).toEqual(smp(101154 + 546 * 2, 27440));
    expect(sample.loop).toBe(false);
  });

  it('plays the attack, then loops from +20 for +22 words (aquatic games, instrument 15: loop lies before the attack)', async () => {
    const { sample, pcm, smp } = await instrumentPcm('richard-joseph/Richard Joseph', 'aquatic games', 15);
    expect(pcm(0, 64)).toEqual(smp(2030 + 90 * 2, 64));
    expect(pcm(64, 64)).toEqual(smp(2030 + 45 * 2, 64));
    expect(sample.loop).toBe(true);
    expect([sample.loopStart, sample.loopEnd]).toEqual([64, 128]);
  });
});

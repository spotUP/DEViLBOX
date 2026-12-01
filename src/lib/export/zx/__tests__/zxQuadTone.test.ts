/**
 * QuadTone 128K song data (public/zx/quadtone.asm). The record bytes and the T-state timeline are checked here,
 * the audio by MAME against the Furnace WASM render (see thoughts/spot/2026-11-16-zx-native-tap-research.md).
 */
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { DEFAULT_FURNACE } from '@/types/instrument/defaults';
import { parseFurnaceFile } from '@/lib/import/parsers/FurnaceToSong';
import { EMPTY_CELL } from '@/types/tracker';
import type { Pattern, ChannelData } from '@/types/tracker';
import type { InstrumentConfig, FurnaceConfig } from '@/types/instrument';
import {
  songToQuadToneFrames,
  encodeQuadTone, quadToneVoiceMode, renderQuadToneDrum,
  quadToneFramesFromBatches, quadToneSampleBits, QUADTONE_PLATFORM,
  QUADTONE_CLOCK, QUADTONE_ITER_T, QUADTONE_DRUM_BYTE_T, type QuadToneFrame,
} from '../zxQuadToneData';

const DRUMS = 0x8000 + 0x400;

/** 17 registers: per voice freq lo, freq hi, duty, volume; then drum rate. */
function regs(voices: Array<[number, number, number]>, rate = 11): number[] {
  const r = new Array(17).fill(0);
  voices.forEach(([f, d, v], i) => { r[i * 4] = f & 0xFF; r[i * 4 + 1] = f >> 8; r[i * 4 + 2] = d; r[i * 4 + 3] = v; });
  r[16] = rate;
  return r;
}
const frame = (r: number[], sample = -1, pos = 0, hz = 50): QuadToneFrame => ({ regs: r, sample, pos, hz });

describe('QuadTone song data', () => {
  it('matches the player loop timings in quadtone.json', () => {
    const meta = JSON.parse(readFileSync('public/zx/quadtone.json', 'utf8'));
    expect([meta.iterT, meta.drumByteT, meta.clock]).toEqual([QUADTONE_ITER_T, QUADTONE_DRUM_BYTE_T, QUADTONE_CLOCK]);
    expect(meta.dataOffset).toBe(meta.size);
  });

  it('maps volume 31 to "high while phase >= duty" and volume 7 to "high while phase < duty"', () => {
    expect(quadToneVoiceMode(31, 64)).toEqual({ op: 0xC6, operand: 192, slot0: 0x79 });
    expect(quadToneVoiceMode(7, 64)).toEqual({ op: 0xD6, operand: 64, slot0: 0x71 });
    expect(quadToneVoiceMode(0, 64)).toEqual({ op: 0xD6, operand: 0, slot0: 0x71 });
    // Negative check: the two audible volumes must not share an encoding.
    expect(quadToneVoiceMode(31, 128)).not.toEqual(quadToneVoiceMode(7, 128));
  });

  it('writes changed voices once, scales frequency to the Z80 clock and ends each tick on time', () => {
    const a = regs([[1000, 128, 31], [0, 128, 0], [0, 128, 0], [0, 128, 0]]);
    const b = regs([[1000, 128, 31], [2000, 128, 7], [0, 128, 0], [0, 128, 0]]);
    const d = encodeQuadTone({ frames: [frame(a), frame(a), frame(b)], samples: [] }, DRUMS);
    const bank = d.banks[0];
    expect(d.banks).toHaveLength(1);
    expect(bank[0]).toBe(0x01); // voice 1 changed
    const word = bank[1] | (bank[2] << 8);
    // NTSC chip clock / Z80 clock, plus the pause share (record gap with the screen slice).
    expect(word / 1000).toBeGreaterThan(3579545 / 3546900);
    expect(word / 1000).toBeLessThan(3579545 / 3546900 * 1.06);
    expect([...bank.subarray(3, 6)]).toEqual([0xC6, 128, 0x79]);
    const rounds1 = bank[6];
    expect(rounds1).toBeGreaterThan(200);
    expect(bank[7]).toBe(0x00); // tick 2: nothing changed
    expect(bank[9]).toBe(0x02); // tick 3: voice 2
    expect(bank[bank.length - 1]).toBe(0x81);
    expect(d.maxTickErrorT).toBeLessThanOrEqual(QUADTONE_ITER_T / 2);
    expect(d.seconds).toBeCloseTo(3 / 50, 6);
  });

  it('plays a drum hit from its pre-rendered bytes and keeps the tick length', () => {
    const r = regs([[1000, 128, 31], [0, 128, 0], [0, 128, 0], [0, 128, 0]]);
    const bits = Array.from({ length: 400 }, (_, i) => (i >> 2) & 1);
    const d = encodeQuadTone({ frames: [frame(r, 0, 0), frame(r, 0, 100), frame(r)], samples: [bits] }, DRUMS);
    expect(d.drumHits).toBe(1);
    expect(d.drums.length).toBe(renderQuadToneDrum(bits, 13 * 13, 3579545).length);
    const bank = d.banks[0];
    expect(bank[0]).toBe(0x11);
    // The drum loop starts ~217 T after the tick, so the bytes Furnace already played are skipped.
    const skipped = (bank[6] | (bank[7] << 8)) - DRUMS;
    expect(skipped).toBe(1);
    expect(bank[8]).toBe(d.drums.length - skipped); // short hit: the rest of it in the first tick
    expect(d.maxTickErrorT).toBeLessThanOrEqual(QUADTONE_ITER_T / 2);
  });

  it('refuses a drum sample the capture does not contain', () => {
    const r = regs([[0, 128, 0], [0, 128, 0], [0, 128, 0], [0, 128, 0]]);
    expect(() => encodeQuadTone({ frames: [frame(r, 3, 0)], samples: [] }, DRUMS)).toThrow(/sample 3/);
  });
});

describe('QuadTone capture decoding', () => {
  it('decodes a worklet batch into a frame and ignores other chips', () => {
    const pairs = [0, 7, 1, 2, 16, 11, 0x100, 3, 0x101, 5, 0x102, 60];
    const [f, ...rest] = quadToneFramesFromBatches([
      { platformType: QUADTONE_PLATFORM, pairs },
      { platformType: 3, pairs: [0, 1] },
    ]);
    expect(rest).toHaveLength(0);
    expect(f.regs[0]).toBe(7);
    expect(f.regs[16]).toBe(11);
    expect([f.sample, f.pos, f.hz]).toEqual([3, 5, 60]);
  });
  it('turns sample data of each depth into 1-bit', () => {
    expect(quadToneSampleBits({ data: [127, -128, 0, 1], depth: 8 })).toEqual([1, 0, 0, 1]);
    expect(quadToneSampleBits({ data: [0x4000, -0x4000], depth: 16 })).toEqual([1, 0]);
    expect(quadToneSampleBits({ data: [0b101], depth: 0, samples: 3 })).toEqual([1, 0, 1]);
  });
});

describe('QuadTone from pattern data', () => {
  const ROWS = 16;
  const channel = (i: number): ChannelData => ({
    id: `c${i}`, name: `Ch ${i + 1}`, rows: Array.from({ length: ROWS }, () => ({ ...EMPTY_CELL })),
    muted: false, solo: false, collapsed: false, volume: 100, pan: 0, instrumentId: null, color: null,
  });
  function song() {
    const p: Pattern = { id: 'p0', name: 'p0', length: ROWS, channels: [0, 1, 2, 3, 4].map(channel) };
    p.channels[0].rows[0] = { ...EMPTY_CELL, note: 58, instrument: 1 }; // A-4
    p.channels[0].rows[4] = { ...EMPTY_CELL, effTyp: 0x12, eff: 0x40 };
    p.channels[0].rows[8] = { ...EMPTY_CELL, note: 97 }; // note off
    const furnace = { ...DEFAULT_FURNACE, chipType: 0xca } as FurnaceConfig;
    const inst = { id: 1, name: 'Beep', type: 'synth', synthType: 'FurnaceZXBEEPER', furnace } as unknown as InstrumentConfig;
    return { name: 'qt', patterns: [p], instruments: [inst], songPositions: [0], initialSpeed: 6, initialBPM: 125, hz: 50 };
  }

  it('turns notes, 12xx duty and note-off into register frames and QuadTone records', () => {
    const frames = songToQuadToneFrames(song() as unknown as Parameters<typeof songToQuadToneFrames>[0]);
    expect(frames).toHaveLength(ROWS * 6);
    const f0 = frames[0].regs;
    // A-4 = 440 Hz: freq word = 440 * 2048 * 320 / 3579545 (Furnace DivPitchTable freq mode).
    expect(Math.abs((f0[0] | (f0[1] << 8)) - 440 * 2048 * 320 / 3579545)).toBeLessThan(1);
    expect(f0.slice(2, 4)).toEqual([127, 31]); // duty 128 ^ 0xff, volume 2 -> 31
    expect(f0[7]).toBe(0); // voice 1 silent
    expect(frames[4 * 6].regs[2]).toBe(0x40 ^ 0xff); // 12 40 on row 4
    expect(frames[8 * 6].regs[3]).toBe(0); // note off
    const data = encodeQuadTone({ frames, samples: [] }, 0x8000);
    expect(data.records).toBeGreaterThan(0);
    expect(data.banks[0].length).toBeGreaterThan(0);
    expect(data.seconds).toBeCloseTo(ROWS * 6 / 50, 1);
  });

  it('QuadTone Coverage Test.fur: whole song as register frames and 128K records', async () => {
    const buf = readFileSync('public/data/songs/furnace/misc/QuadTone Coverage Test.fur');
    const s = await parseFurnaceFile(buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.length), 'x.fur');
    const warnings: string[] = [];
    const frames = songToQuadToneFrames(s as never, undefined, warnings);
    const sounding = [0, 1, 2, 3].map((v) => frames.filter((f) => f.regs[4 * v + 3] > 0).length);
    const drumFrames = frames.filter((f) => f.sample >= 0).length;
    console.log('QTSTATS', JSON.stringify({ frames: frames.length, sounding, drumFrames, warnings }));
    expect(frames.length).toBeGreaterThan(500);
    // Every tone voice carries notes in the coverage song.
    sounding.forEach((n) => expect(n).toBeGreaterThan(0));
    const samples = (s as { furnaceSamples?: Parameters<typeof quadToneSampleBits>[0][] }).furnaceSamples ?? [];
    const data = encodeQuadTone({ frames, samples: samples.map(quadToneSampleBits) }, 0x8000);
    console.log('QTDATA', JSON.stringify({ records: data.records, seconds: data.seconds, banks: data.banks.length, drums: data.drums.length, maxErr: data.maxTickErrorT }));
    expect(data.records).toBeGreaterThan(100);
    expect(data.seconds).toBeCloseTo(frames.reduce((t, f) => t + 1 / f.hz, 0), 1);
  }, 30000);
});

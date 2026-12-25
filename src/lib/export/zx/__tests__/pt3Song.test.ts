import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { parseFurnaceSong } from '../../../import/formats/FurnaceSongParser';
import { furnaceToPt3, buildZxPt3Tap, nearestBake, autoEnvPeriod, autoEnvPt3, playerHzFor, tailStart } from '../pt3Song';
import { pt3NoteTable, ZX_PT3_CLOCK } from '../../vectrex/pt3Tables';
import type { FurnaceModule } from '../../../import/formats/FurnaceSongParser';

/** One AY song, one order, one pattern: C-4 on channel 0 with instrument 0, nothing elsewhere. */
function tinyModule(): FurnaceModule {
  const rows = Array.from({ length: 4 }, (_, r) => ({ note: r === 0 ? 48 : -1, instrument: r === 0 ? 0 : -1, volume: -1, effects: [] }));
  return {
    systems: [0x80],
    instruments: [{ macros: [{ code: 0, length: 2, loop: -1, delay: 0, speed: 1, data: [15, 8] }] }],
    patterns: new Map([['0_0_0', { rows }]]),
    subsongs: [{ speed1: 6, speed2: 6, hz: 50, patLen: 4, ordersLen: 1, orders: [[0], [0], [0]] }],
  } as unknown as FurnaceModule;
}

/** Channel A bytes of pattern p up to its end marker (an argument byte 0 ends it early: the tests here have none). */
const channelA = (m: Uint8Array, p = 0): number[] => {
  const tab = m[103] | (m[104] << 8), a = m[tab + 6 * p] | (m[tab + 6 * p + 1] << 8);
  return Array.from(m.subarray(a, m.indexOf(0, a)));
};
type Cell = { note?: number; volume?: number; effects?: { type: number; value: number }[] };
/** tinyModule with these cells on the first rows and one volume macro, n rows long. */
const songOf = (cells: Cell[], volume: number[], n = 4): FurnaceModule => {
  const rows = Array.from({ length: n }, (_, r) => ({ note: r === 0 ? 48 : -1, instrument: r === 0 ? 0 : -1, volume: -1, effects: [], ...cells[r] }));
  return Object.assign(tinyModule(), {
    instruments: [{ macros: [{ code: 0, length: volume.length, loop: -1, delay: 0, speed: 1, data: volume }] }],
    patterns: new Map([['0_0_0', { rows }]]),
    subsongs: [{ speed1: 6, speed2: 6, hz: 50, patLen: n, ordersLen: 1, orders: [[0], [0], [0]] }],
  });
};

describe('effects the PT3 player can play one to one', () => {
  it('lets the volume macro run on through a 03 note (C_SMPOS puts the restarted sample back)', () => {
    const r = furnaceToPt3(songOf([{}, { note: 50, effects: [{ type: 0x03, value: 0x10 }] }], [15, 14, 13, 12, 11, 10, 9, 8, 7, 6, 5, 4]));
    const a = channelA(r.module), j = a.indexOf(0x50 + 38);
    // Commands 2 (portamento) and 3 (sample position), the note, then the arguments of the last command first: 6 frames played.
    expect(a.slice(j - 2, j + 2)).toEqual([0x02, 0x03, 0x50 + 38, 6]);
    expect(r.lossy).toEqual([]);
  });
  it('lets a slow 03 run on through the next row (demoscenetypebeat: a later slide put a glissando there, which stopped it a semitone early)', () => {
    const m = Array.from(furnaceToPt3(songOf([{}, { note: 50, effects: [{ type: 0x03, value: 4 }] }, {}, {}, {}, {}], [15], 6)).module);
    // After the portamento, its note and five arguments comes an empty row (0xD0): it has no command of its own.
    const j = m.findIndex((x, k) => x === 0x02 && m[k + 1] === 0x50 + 38);
    expect(j).toBeGreaterThan(0);
    expect(m[j + 7]).toBe(0xd0);
  });
  it('keeps a long 03 in tune: the period step shrinks as the note rises (Second_Addition order 31, 779 cents behind after 14 seconds)', () => {
    const m = Array.from(furnaceToPt3(songOf([{}, { note: 72, effects: [{ type: 0x03, value: 3 }] }], [15], 64)).module);
    // One fixed step per frame may run for a few rows only (it ran for 18): after the portamento, its note and five
    // arguments come empty rows (0xD0) up to the glissando command (1) with the next step.
    const j = m.findIndex((x, k) => x === 0x02 && m[k + 1] === 0x50 + 60);
    expect(j).toBeGreaterThan(0);
    const next = m.indexOf(0x01, j + 7);
    expect(m.slice(j + 7, next).every((x) => x === 0xd0)).toBe(true);
    expect(next - (j + 7)).toBeLessThanOrEqual(2);
  });
  it('starts a 03 that cuts into a running 03 from the pitch reached, not from the row note', () => {
    const cells: Cell[] = Array.from({ length: 10 }, () => ({}));
    cells[1] = { note: 72, effects: [{ type: 0x03, value: 4 }] };
    cells[9] = { note: 48, effects: [{ type: 0x03, value: 4 }] };
    // 415 Hz picks a version 6 tone table: only there C_PORTM starts from the slide offset.
    const m = Array.from(furnaceToPt3(Object.assign(songOf(cells, [15], 64), { tuning: 415 })).module);
    const i = m.findIndex((x, k) => x === 0x02 && m[k + 1] === 0x50 + 37);
    expect(i).toBeGreaterThan(0);
    // The arguments after the note: delay, two unused bytes, step. From C-6 the step was 217 units every 3 frames.
    expect(m[i + 5] / m[i + 2]).toBeLessThan(6);
  });
  it('plays the envelope shape a note settles on, not the one its first tick sets (Second_Addition instrument 12: 8, then 10)', () => {
    const shapes = (loop: number): number[] => {
      const mod = songOf([], [15]);
      const mac = (code: number, data: number[], at = -1): object => ({ code, length: data.length, loop: at, delay: 0, speed: 1, data });
      Object.assign(mod, { instruments: [{ macros: [mac(3, [5]), mac(6, [8, 10], loop), mac(7, [1]), mac(8, [1])] }] });
      return channelA(furnaceToPt3(mod).module).filter((x) => x >= 0x11 && x <= 0x1e);
    };
    expect(shapes(-1)[0]).toBe(0x1a);
    expect(shapes(0)[0]).toBe(0x18); // a looping macro has no last value
  });
  it('bends each arpeggio step by its own period (Second_Addition E5 over an arpeggio, 67 cents off)', () => {
    const song = (macro: number[], loop: number): FurnaceModule => {
      const mod = songOf([{ effects: [{ type: 0xe5, value: 0x00 }] }], [15]);
      return Object.assign(mod, { instruments: [{ macros: [mod.instruments[0].macros[0], { code: 1, length: macro.length, loop, delay: 0, speed: 1, data: macro }] }] });
    };
    const tones = (mod: FurnaceModule): number[] => {
      const m = furnaceToPt3(mod).module, p = m[107] | (m[108] << 8);
      return [m[p], ...Array.from({ length: m[p + 1] }, (_, f) => (m[p + 4 + 4 * f] | (m[p + 5 + 4 * f] << 8)) << 16 >> 16)];
    };
    const [, flat] = tones(song([0], -1));
    expect(flat).toBeGreaterThan(10);
    const once = tones(song([12, 0], -1)), cycle = tones(song([0, 12, 24], 0));
    expect(once).toEqual([1, expect.closeTo(flat / 2, -0.5), flat]);
    expect(cycle).toEqual([0, flat, expect.closeTo(flat / 2, -0.5), expect.closeTo(flat / 4, -0.5)]);
  });
  it('restarts the volume macro on a plain note', () => {
    const a = channelA(furnaceToPt3(songOf([{}, { note: 50 }], [15, 14, 13, 12, 11, 10, 9, 8, 7, 6, 5, 4])).module);
    // The bare note, then its two empty rows: no sample position command and no argument.
    const j = a.indexOf(0x50 + 38);
    expect(a.slice(j)).toEqual([0x50 + 38, 0xd0, 0xd0]);
    expect(a[j - 1]).not.toBe(0x03);
  });
  it('stops on effect FF: later rows never play and the song ends on a silent position', () => {
    const r = furnaceToPt3(songOf([{}, { effects: [{ type: 0xff, value: 0 }] }, { note: 60 }], [15, 8]));
    expect(Array.from(r.module.subarray(201, 204))).toEqual([0, 3, 0xff]);
    expect(r.module[102]).toBe(1);
    expect(channelA(r.module, 0)).not.toContain(0x50 + 48);
    expect(channelA(r.module, 1)).toContain(0xc0);
    expect(r.lossy).toEqual([]);
  });
  it('steps the channel volume with F9 and F8 on rows with no note', () => {
    const r = furnaceToPt3(songOf([{ volume: 15 }, { effects: [{ type: 0xf9, value: 3 }] }, { effects: [{ type: 0xf8, value: 1 }] }], [15]));
    expect(channelA(r.module).filter((b) => b > 0xc0 && b < 0xd0)).toEqual([0xcf, 0xcc, 0xcd]);
    expect(r.lossy).toEqual([]);
  });
  it('switches tone and noise with effect 20', () => {
    const r = furnaceToPt3(songOf([{ effects: [{ type: 0x20, value: 1 }] }, { note: 50, effects: [{ type: 0x20, value: 2 }] }], [15]));
    const mixer = (n: number): number => { const p = r.module[105 + 2 * n] | (r.module[106 + 2 * n] << 8); return r.module[p + 3] & 0x90; };
    // Sample byte 1: bit 4 mutes the tone, bit 7 mutes the noise.
    expect(mixer(1)).toBe(0x10);
    expect(mixer(2)).toBe(0x00);
    expect(r.lossy).toEqual([]);
  });
  it('keeps a vibrato in step past the 64 frames of a sample', () => {
    // 04 38: the vibrato repeats every 64 / 3 ticks, so no 64 frame loop holds it; a C_SMPOS on a later row corrects it.
    const r = furnaceToPt3(songOf([{ effects: [{ type: 0x04, value: 0x38 }] }], [15, 8], 32));
    const m = r.module, a = channelA(m), p = m[107] | (m[108] << 8), loop = m[p], len = m[p + 1];
    const tone = (i: number): number => (m[p + 2 + 4 * i + 2] | (m[p + 2 + 4 * i + 3] << 8)) << 16 >> 16;
    // One B1 count before each row group: replay the sample position frame by frame.
    let wait = 1, row = 0, pos = 0, worst = 0;
    const jumps = new Map<number, number>();
    for (let i = 0; i < a.length; i++) {
      if (a[i] === 0xb1) { wait = a[++i]; continue; }
      if (a[i] === 0x03) { jumps.set(row, a[i + 2]); i += 2; row += wait; continue; }
      if (a[i] === 0x50 + 36 || a[i] === 0xd0) row += wait;
      else if (a[i] >= 0xf0) i++;
    }
    expect(jumps.size).toBeGreaterThan(0);
    const base = pt3NoteTable(m, ZX_PT3_CLOCK)[36];
    for (let f = 0; f < 32 * 6; f++) {
      if (f % 6 === 0 && jumps.has(f / 6)) pos = jumps.get(f / 6)!;
      const bend = Math.trunc(((8 * Math.trunc(127 * Math.sin((((3 * (f + 1)) & 63) / 64) * 2 * Math.PI)) * 15) >> 4) / 15);
      worst = Math.max(worst, Math.abs(1200 * Math.log2((base + tone(pos)) / (base * 2 ** (-bend / 1536)))));
      if (++pos >= len) pos = loop;
    }
    expect(worst).toBeLessThan(35);
    expect(r.lossy).toEqual([]);
  });
});

describe('furnaceToPt3', () => {
  it('holds each 00 arpeggio step for the E0 arp speed in ticks, set on the same row (vibe_zone ch0: E0 02 00 37)', () => {
    const ornWith = (effects: { type: number; value: number }[]): boolean => {
      const mod = tinyModule();
      (mod.patterns.get('0_0_0') as unknown as { rows: { effects: unknown[] }[] }).rows[0].effects = effects;
      const m = furnaceToPt3(mod).module;
      return Buffer.from(m).includes(Buffer.from([0, 6, 0, 0, 3, 3, 7, 7]));
    };
    expect(ornWith([{ type: 0x00, value: 0x37 }])).toBe(false);
    expect(ornWith([{ type: 0xe0, value: 2 }, { type: 0x00, value: 0x37 }])).toBe(true);
    expect(ornWith([{ type: 0x00, value: 0x37 }, { type: 0xe0, value: 2 }])).toBe(true);
  });
  it('writes a PT3 header, a position list and a note on channel A only', () => {
    const r = furnaceToPt3(tinyModule(), 0, 'Tiny', 'Test');
    const m = r.module;
    expect(String.fromCharCode(...m.slice(0, 13))).toBe('ProTracker 3.');
    expect(m[100]).toBe(6);
    expect(m[201]).toBe(0);
    expect(m[202]).toBe(0xff);
    expect(r.channelsWithNotes).toEqual([true, false, false]);
  });
  it('encodes an E1 slide on a row with no note as PT3 glissando, not a lossy effect', () => {
    const plain = furnaceToPt3(tinyModule());
    const mod = tinyModule();
    const rows = (mod.patterns.get('0_0_0') as unknown as { rows: { effects: { type: number; value: number }[] }[] }).rows;
    rows[1].effects = [{ type: 0xe1, value: 0x13 }];
    const r = furnaceToPt3(mod);
    expect(r.lossy.some((x) => x.startsWith('effect E1'))).toBe(false);
    expect(r.module.length).toBeGreaterThan(plain.module.length);
    // Furnace dev258 (fur.cpp) loads linearPitch 1 of an old song as full linear pitch, so the glissando is the same.
    Object.assign(mod as unknown as Record<string, unknown>, { version: 228, compatFlags: { linearPitch: 1 } });
    expect(Buffer.from(furnaceToPt3(mod).module).equals(Buffer.from(r.module))).toBe(true);
    Object.assign(mod as unknown as Record<string, unknown>, { compatFlags: { linearPitch: 0 } });
    expect(Buffer.from(furnaceToPt3(mod).module).equals(Buffer.from(r.module))).toBe(false);
  });
  type Fx = { type: number; value: number }[];
  /** tinyModule with notes and effects per row on channel 0, as PT3 bytes. */
  const moduleOf = (cells: { note?: number; effects?: Fx }[]): Buffer => {
    const mod = tinyModule();
    const rows = (mod.patterns.get('0_0_0') as unknown as { rows: { note: number; effects: Fx }[] }).rows;
    cells.forEach((c, i) => { rows[i].note = c.note ?? rows[i].note; rows[i].effects = c.effects ?? []; });
    return Buffer.from(furnaceToPt3(mod).module);
  };
  it('keeps the 00 arpeggio on the note after an EC cut (Vectrex_Torture)', () => {
    const cut: Fx = [{ type: 0x00, value: 0x37 }, { type: 0xec, value: 3 }];
    const kept = moduleOf([{ effects: cut }, { note: 50 }]);
    expect(kept.equals(moduleOf([{ effects: cut }, { note: 50, effects: [{ type: 0x00, value: 0x37 }] }]))).toBe(true);
    expect(kept.equals(moduleOf([{ effects: cut }, { note: 50, effects: [{ type: 0x00, value: 0 }] }]))).toBe(false);
  });
  it('slides to a note without its own 03 while a 03 still runs (Vectrex_Torture)', () => {
    const slide: Fx = [{ type: 0x03, value: 2 }];
    const runs = moduleOf([{}, { note: 60, effects: slide }, { note: 65 }]);
    expect(runs.equals(moduleOf([{}, { note: 60, effects: slide }, { note: 65, effects: slide }]))).toBe(true);
    expect(runs.equals(moduleOf([{}, { note: 60, effects: slide }, { note: 65, effects: [{ type: 0x03, value: 0 }] }]))).toBe(false);
  });
  it('encodes 03 on a note row as PT3 portamento (C_PORTM), which starts at the old note, not as a glissando from the new one', () => {
    const mod = tinyModule();
    const rows = (mod.patterns.get('0_0_0') as unknown as { rows: { note: number; effects: { type: number; value: number }[] }[] }).rows;
    rows[2].note = 55;
    rows[2].effects = [{ type: 0x03, value: 0x10 }];
    const m = furnaceToPt3(mod).module;
    // Channel A stream of pattern 0 up to its end marker: the 03 row is 0x02 (C_PORTM), then a note byte, and the
    // five C_PORTM bytes after the row (delay, 2 skipped tone-delta bytes, step lo, step hi = 0: automatic direction).
    const patTab = m[103] | (m[104] << 8), a = m[patTab] | (m[patTab + 1] << 8);
    const end = m.indexOf(0, a);
    const stream = Array.from(m.slice(a, end + 8));
    // Row 2 (55 = 0x7b): the commands sit right before its note byte (0x02 elsewhere is an arg, e.g. of 0xB1): C_PORTM,
    // then C_SMPOS (Furnace's macro runs on), whose one argument comes first.
    const j = stream.indexOf(0x50 + 55 - 12);
    expect(stream.slice(j - 2, j)).toEqual([0x02, 0x03]);
    const [d, , , lo, hi] = stream.slice(j + 2, j + 7);
    expect(hi).toBe(0);
    expect(d).toBeGreaterThan(0);
    expect(lo).toBeGreaterThan(0);
  });

  it('starts a 03 after a slide on the note nearest the slid pitch under header version 3, whose portamento drops CrTnSl', () => {
    // Vectrex_Torture ch0 f528-575: a C_PORTM there starts at the unslid old note (OLDPRTM) and is off by up to 17 semitones.
    const mod = tinyModule();
    const rows = (mod.patterns.get('0_0_0') as unknown as { rows: { note: number; effects: { type: number; value: number }[] }[] }).rows;
    rows[1].effects = [{ type: 0x01, value: 0x08 }];
    rows[2].note = 55;
    rows[2].effects = [{ type: 0x03, value: 0x10 }];
    const m = furnaceToPt3(mod).module;
    expect(String.fromCharCode(m[13])).toBe('3');
    const patTab = m[103] | (m[104] << 8), a = m[patTab] | (m[patTab + 1] << 8);
    const stream = Array.from(m.slice(a, m.indexOf(0, a) + 8));
    // 01 08 moves C-4 up 1.5 semitones by row 2 (6 ticks of 32/128): the row starts on C#4 or D-4 and glides from there.
    expect(stream).not.toContain(0x50 + 55 - 12);
    const j = stream.findIndex((b) => b === 0x50 + 37 || b === 0x50 + 38);
    expect(j).toBeGreaterThan(0);
    expect(stream[j - 1]).not.toBe(0x02);
  });

  it('pre-carries the first slide step onto the row before, so frame 0 of the slide row already moved (Furnace tick 0)', () => {
    // Vectrex_Torture o2 r10 (01 08 on a held note): PT3 outputs CrTnSl before stepping it, so the step must fire after the
    // last frame of the previous row: glissando delay = that row's 6 frames, the 0xd0 empty-row byte, then its arguments.
    const song = (noteOnSlideRow: boolean): Uint8Array => {
      const mod = tinyModule();
      const rows = (mod.patterns.get('0_0_0') as unknown as { rows: { note: number; instrument: number; effects: { type: number; value: number }[] }[] }).rows;
      rows[2].effects = [{ type: 0x01, value: 0x20 }];
      if (noteOnSlideRow) Object.assign(rows[2], { note: 50, instrument: 0 });
      return furnaceToPt3(mod).module;
    };
    const has = (m: Uint8Array, seq: number[]) => m.some((_, i) => seq.every((b, k) => m[i + k] === b));
    expect(has(song(false), [0x01, 0xd0, 6])).toBe(true);
    // A note byte on the slide row zeroes CrTnSl, so a pre-carry there would be lost: none is written.
    expect(has(song(true), [0x01, 0xd0, 6])).toBe(false);
    // Pattern break: order 0 ends at its D00 row (row 1), so that row, not the pattern's last row, plays before the slide on
    // order 1 row 0 and takes the pre-carry; the slide row then sits at the start of pattern 1.
    const brk = tinyModule();
    const p0 = (brk.patterns.get('0_0_0') as unknown as { rows: { note: number; instrument: number; volume: number; effects: { type: number; value: number }[] }[] }).rows;
    p0[1].effects = [{ type: 0x0d, value: 0 }];
    const p1 = p0.map((c) => ({ ...c, note: -1, instrument: -1, effects: [] as { type: number; value: number }[] }));
    p1[0].effects = [{ type: 0x01, value: 0x20 }];
    brk.patterns.set('0_0_1', { rows: p1 } as never);
    Object.assign(brk.subsongs[0], { ordersLen: 2, orders: [[0, 1], [0, 0], [0, 0]] });
    const bm = furnaceToPt3(brk).module;
    const at = bm.findIndex((_, i) => [0x01, 0xd0, 6].every((b, k) => bm[i + k] === b));
    expect(at).toBeGreaterThan(0);
    // The carry sits in order 0's pattern: before channel A's stream of position 1 (pattern table at the word at 103, 6 bytes a pattern).
    const word = (o: number): number => bm[o] | (bm[o + 1] << 8);
    const ptrA1 = word(word(103) + 2 * bm[201 + 1]);
    expect(at).toBeLessThan(ptrA1);
  });
  it('refits a slide row with the next row in view, since its last step lands on frame 0 of the next row (Vectrex_Torture f468)', () => {
    // PT3 steps CrTnSl after a row's last frame, so the 01 on row 1 still moves frame 0 of row 2, where Furnace already
    // takes the first 02 step. Row 1's step is fitted against row 2's frames too; a slide that just stops leaves it alone.
    const song = (follow: { type: number; value: number }): string[] => {
      const mod = tinyModule();
      const rows = (mod.patterns.get('0_0_0') as unknown as { rows: { effects: { type: number; value: number }[] }[] }).rows;
      rows[1].effects = [{ type: 0x01, value: 0x10 }];
      rows[2].effects = [follow];
      const m = furnaceToPt3(mod).module, out: string[] = [];
      m.forEach((_, i) => { if (m[i] === 0x01 && m[i + 1] === 0xd0) out.push([m[i + 2], m[i + 3], m[i + 4]].join(',')); });
      return out;
    };
    expect(song({ type: 0x01, value: 0 })[0]).toBe('1,246,255');
    // Row 1's own fit already counts Furnace's first step of row 2, so against 02 10 the steps -8, -9 and -10
    // all leave 3 frames of the two rows out of tune: the refit needs fewer, not equal, and keeps -10.
    expect(song({ type: 0x02, value: 0x10 })[0]).toBe('1,246,255');
    // Against 01 28 the row's own fit is -12 (3 frames out of tune); -13 leaves 2.
    expect(song({ type: 0x01, value: 0x28 })[0]).toBe('1,243,255');
  });
  it('lands a slide that ends inside a row on its target period, which the next row\'s stop holds (Drifting in Colour ch2 E1)', () => {
    // The glissando steps summed over all rows (the pre-carry on the note row included) must reach the target period:
    // E1 47 at speed 8 ends on row 2, where a free least-squares fit overshot 16 period units; E1 41 at speed 3 ends on
    // row 1 itself, where the pre-carry search's free fit overshot 6.
    const landed = (speed: number, value: number): number => {
      const mod = tinyModule();
      const rows = (mod.patterns.get('0_0_0') as unknown as { rows: { note: number; effects: { type: number; value: number }[] }[] }).rows;
      rows[0].note = 36;
      rows[1].effects = [{ type: 0xe1, value }];
      Object.assign(mod.subsongs[0], { speed1: speed, speed2: speed });
      const m = furnaceToPt3(mod).module;
      const word = (o: number): number => m[o] | (m[o + 1] << 8);
      const i16 = (o: number): number => (word(o) << 16) >> 16;
      const a = word(word(103)), s = m.slice(a, a + 64);
      const note = s.findIndex((b, i) => b === 0x68 && s[i - 1] === 0x01); // PT3 note 24 after the glissando flag
      expect(note).toBeGreaterThan(0);
      let sum = i16(a + note + 2); // pre-carry: delay = the note row's frames, one step after its last frame
      s.forEach((b, i) => { if (b === 0x01 && s[i + 1] === 0xd0 && s[i + 2]) sum += i16(a + i + 3) * Math.floor(speed / s[i + 2]); });
      const target = ZX_PT3_CLOCK / (16 * 440 * 2 ** ((36 + (value & 15) - 57) / 12));
      return Math.abs(pt3NoteTable(m, ZX_PT3_CLOCK)[24] + i16(word(105 + 2) + 4) + sum - target);
    };
    expect(landed(8, 0x47)).toBeLessThan(1);
    expect(landed(3, 0x41)).toBeLessThan(1);
  });
  it('keeps the slide pre-carry on the channels where it pays at the 16 KB cap (Drifting in Colour: ch2 only)', async () => {
    // All-on carry cut 94 more tails, all-off dropped 79 bends and played the ch2 E1 at row 2 late (-61 cents): the
    // per-channel carry mask keeps ch2's pre-carry and drops fewer bends than either.
    const fur = readFileSync('public/data/songs/furnace/ay8910/Drifting in Colour.fur');
    const m = await parseFurnaceSong(fur.buffer.slice(fur.byteOffset, fur.byteOffset + fur.length));
    const song = furnaceToPt3(m, 0, '', '', undefined, playerHzFor(m)); // the rate the ZX export plays it at
    // Shared channel streams leave the bytes for the delayed cuts and notes: 268 EC and 80 ED did not fit before.
    expect(song.lossy.filter((l) => /^effect E[CD]/.test(l))).toEqual([]);
    const dropped = song.lossy.filter((l) => /^(pitch macro on some notes|vibrato or E5 pitch on some notes \(dropped)/.test(l)).reduce((n, l) => n + Number(l.slice(l.lastIndexOf(':') + 1)), 0);
    expect(song.module.length).toBeLessThanOrEqual(16384);
    expect(dropped).toBeLessThan(79);
  }, 120000);
  it('refuses a song over the room of its target and builds it for a target with more room (Second_Addition)', async () => {
    const fur = readFileSync('public/data/songs/furnace/ay8910/Second_Addition.fur');
    const m = await parseFurnaceSong(fur.buffer.slice(fur.byteOffset, fur.byteOffset + fur.length));
    const vx = JSON.parse(readFileSync('public/vectrex/player.json', 'utf8')) as { maxCartridge: number; dataOffset: number };
    expect(() => furnaceToPt3(m, 0, '', '', undefined, 50, 8000)).toThrow(/room for 8000/);
    const song = furnaceToPt3(m, 0, '', '', undefined, 50, vx.maxCartridge - vx.dataOffset);
    expect(song.module.length).toBeGreaterThan(8000);
    // Each channel stream is stored once and the row counts are packed to the fewest bytes: it did not fit a ZX bank before.
    expect(song.module.length).toBeLessThanOrEqual(16384);
    expect(song.lossy.filter((l) => /pitch slides on channel/.test(l))).toEqual([]);
    expect(() => furnaceToPt3(m, 0, '', '', undefined, 50, 8000)).toThrow(/room for 8000/); // the room of one conversion does not leak into the next
  }, 240000);
  it('models non-linear slides at the song AY clock (clockSel 4 = Vectrex 1.5 MHz), not at the 1.79 MHz default', () => {
    // Vectrex_Torture ch1: Furnace slides the period register, so at 1.5 MHz the slide is 1.19x faster in pitch.
    const song = (clockSel: number | null, slide: boolean): FurnaceModule => {
      const mod = Object.assign(tinyModule(), { version: 240, compatFlags: { linearPitch: 0 } });
      if (clockSel !== null) Object.assign(mod, { chipFlags: [`clockSel=${clockSel}\n`] });
      const rows = (mod.patterns.get('0_0_0') as unknown as { rows: { effects: { type: number; value: number }[] }[] }).rows;
      if (slide) rows[1].effects = [{ type: 0x02, value: 0x20 }];
      return mod;
    };
    const bytes = (m: FurnaceModule) => Buffer.from(furnaceToPt3(m).module);
    expect(bytes(song(4, false)).equals(bytes(song(null, false)))).toBe(true);
    expect(bytes(song(0, true)).equals(bytes(song(null, true)))).toBe(true);
    expect(bytes(song(4, true)).equals(bytes(song(null, true)))).toBe(false);
  });
  it('plays macros up to their release point and holds there, as Furnace does until note release', () => {
    // "Drifting in Colour" ELd Saw: tone+envelope wave, +19 arp, auto-envelope 1/6, all with release 0 then a plain-tone tail.
    const mac = (code: number, data: number[], release: number) => ({ code, length: data.length, loop: 255, release, delay: 0, speed: 1, data });
    const withMacros = (macros: unknown[]): FurnaceModule => Object.assign(tinyModule(), { instruments: [{ macros }] });
    const released = (arp: number, rel: number) => withMacros([mac(3, [5, 1], rel), mac(1, [arp, 0], rel), mac(6, [8], 255), mac(7, [1], 255), mac(8, [6], 255)]);
    const held = (arp: number) => withMacros([mac(3, [5], 255), mac(1, [arp], 255), mac(6, [8], 255), mac(7, [1], 255), mac(8, [6], 255)]);
    const bytes = (r: { module: Uint8Array }) => Buffer.from(r.module);
    for (const clock of [1773400, 1500000]) {
      const r = furnaceToPt3(released(19, 0), 0, '', '', clock);
      expect(bytes(r).equals(bytes(furnaceToPt3(held(19), 0, '', '', clock)))).toBe(true);
      expect(bytes(r).equals(bytes(furnaceToPt3(released(19, 255), 0, '', '', clock)))).toBe(false);
      expect(r.lossy.some((x) => x.startsWith('auto-envelope with arpeggio'))).toBe(false);
      // The auto-envelope period follows the held +19 step: a third of the period without the arp.
      const envPeriod = (m: Uint8Array) => { const i = m.indexOf(0x18, 201); return (m[i + 1] << 8) | m[i + 2]; };
      expect(envPeriod(furnaceToPt3(held(0), 0, '', '', clock).module) / envPeriod(r.module)).toBeCloseTo(2 ** (19 / 12), 0); // integer periods: 159 / 52
    }
  });
  it('maps a tone period to the auto-envelope period as ay.cpp does: (freq * den / num) >> 4', () => {
    expect(autoEnvPeriod(250, 1, 1)).toBe(15);
    expect(autoEnvPeriod(211, 1, 2)).toBe(26);
    expect(autoEnvPeriod(100, 3, 1)).toBe(2);
  });
  it('exports 25xx/26xx envelope slides as PT3 C_ENGLS (special command 8), not as lossy effects', () => {
    // ay.cpp: ayEnvSlideLow += ayEnvSlide each tick, period moves 1 per 8; 26 10 = +2 periods per 50 Hz frame = PT3 delay 1, add 2.
    const build = (fx: { type: number; value: number }[]) => {
      const mod = tinyModule();
      const rows = Array.from({ length: 4 }, (_, r) => ({ note: r === 0 ? 36 : -1, instrument: r === 0 ? 0 : -1, volume: -1, effects: r === 0 ? fx : [] }));
      Object.assign(mod, { instruments: [{ macros: [{ code: 0, length: 1, loop: 255, release: 255, delay: 0, speed: 1, data: [15] }, { code: 3, length: 1, loop: 255, release: 255, delay: 0, speed: 1, data: [5] }] }] });
      mod.patterns.set('0_0_0', { rows } as never);
      return furnaceToPt3(mod);
    };
    const plain = build([{ type: 0x23, value: 0x80 }]);
    const slid = build([{ type: 0x23, value: 0x80 }, { type: 0x26, value: 0x10 }]);
    expect(slid.lossy.some((x) => /effect 2[56]/.test(x))).toBe(false);
    expect(slid.module.length - plain.module.length).toBe(4);
    const m = Array.from(slid.module);
    // Pattern tail: command 8, the note, then delay and 16-bit add; add / delay = 2 periods per frame at the PT3 clock.
    const k = m.lastIndexOf(8);
    const [d, lo, hi] = m.slice(k + 2, k + 5);
    expect(d).toBeGreaterThan(0);
    expect((lo + hi * 256) / d).toBeGreaterThan(1.9);
    expect((lo + hi * 256) / d).toBeLessThan(2.1);
  });
  it('writes the auto-envelope period from a channel that does not play the envelope (Vectrex_Torture ins7)', () => {
    // ch0: tone-only wave with auto-envelope 1/2; ch1: envelope wave plus a fixed 23xx period on the same row.
    // ay.cpp writes ch0's auto period in the tick after all row effects, so ch1 plays ch0's period, not 0x80.
    const mac = (code: number, data: number[]) => ({ code, length: data.length, loop: 255, release: 255, delay: 0, speed: 1, data });
    const mod = tinyModule();
    const rows1 = Array.from({ length: 4 }, (_, r) => ({ note: r === 0 ? 36 : -1, instrument: r === 0 ? 1 : -1, volume: -1, effects: r === 0 ? [{ type: 0x23, value: 0x80 }] : [] }));
    Object.assign(mod, {
      instruments: [{ macros: [mac(0, [15]), mac(3, [1]), mac(6, [8]), mac(7, [1]), mac(8, [2])] }, { macros: [mac(0, [15]), mac(3, [5]), mac(6, [8])] }],
    });
    mod.patterns.set('0_1_0', { rows: rows1 } as never);
    const m = furnaceToPt3(mod).module;
    const periods: number[] = [];
    for (let i = 201; i < m.length - 2; i++) if (m[i] === 0x18 && m[i + 1] === 0) periods.push(m[i + 2]);
    expect(periods.length).toBeGreaterThanOrEqual(2);
    expect(new Set(periods).size).toBe(1);
    expect(periods[0]).not.toBe(0x80);
  });
  describe('auto-envelope of an arpeggio under a vibrato (Vectrex_Torture ins5)', () => {
    const STEPS = [0, 4, 7], AY_HZ = 1789772.5;
    /** PT3 envelope period of each arpeggio step as ay.cpp writes it: (tone * 2) >> 4 on every tone change, at the PT3 clock. */
    const furnace = (note: number): number[] => STEPS.map((s) => Math.round((autoEnvPeriod(Math.round(AY_HZ / (16 * 440 * 2 ** ((note + s - 57) / 12))), 1, 2) * ZX_PT3_CLOCK) / AY_HZ));
    const convert = (note: number): { played: number[]; cut: boolean } => {
      const mac = (code: number, data: number[], loop = 255) => ({ code, length: data.length, loop, release: 255, delay: 0, speed: 1, data });
      const mod = tinyModule();
      const rows = Array.from({ length: 4 }, (_, r) => ({ note: r === 0 ? note : -1, instrument: r === 0 ? 0 : -1, volume: -1, effects: r === 0 ? [{ type: 0x04, value: 0x41 }] : [] }));
      Object.assign(mod, { instruments: [{ macros: [mac(0, [15]), mac(1, STEPS, 0), mac(3, [5]), mac(6, [8]), mac(7, [1]), mac(8, [2])] }] });
      mod.patterns.set('0_0_0', { rows } as never);
      const r = furnaceToPt3(mod), m = r.module;
      const e = m.indexOf(0x18, 201), env = (m[e + 1] << 8) | m[e + 2];
      const ptr = m[105 + 2] | (m[106 + 2] << 8);
      return { played: STEPS.map((_, f) => env + ((m[ptr + 2 + 4 * f] << 26) >> 27)), cut: r.lossy.some((x) => x.startsWith('auto-envelope with arpeggio')) }; // bits 1-5: signed envelope offset
    };
    it('plays every step at the period Furnace writes, also when no step reaches the others with an offset of -16..15', () => {
      // 53 / 42 / 35 lie within reach of the middle step; 79 / 62 / 53 only of a period between two steps.
      expect(furnace(41)).toEqual([79, 62, 53]);
      for (const note of [48, 41]) expect(convert(note)).toEqual({ played: furnace(note), cut: false });
    });
    it('splits the error over the outermost steps and reports it when they lie more than 31 periods apart', () => {
      const want = furnace(36), { played, cut } = convert(36);
      expect(want[0] - want[2]).toBeGreaterThan(31);
      // One sample step holds 5 bits: two of the 35 periods are missing at each end.
      expect(played.map((x, i) => x - want[i])).toEqual([-2, 0, 2]);
      expect(cut).toBe(true);
    });
  });
  it('bakes a 0A volume slide and a later volume re-hit into the note sample', () => {
    // Drifting in Colour ch A: vol 15 + 0A0F on the note, vol 15 + 0A0F again two rows later without a note.
    const mod = Object.assign(tinyModule(), { instruments: [{ macros: [{ code: 0, length: 1, loop: -1, delay: 0, speed: 1, data: [15] }] }] });
    const rows = (mod.patterns.get('0_0_0') as unknown as { rows: { volume: number; effects: { type: number; value: number }[] }[] }).rows;
    for (const r of [0, 2]) { rows[r].volume = 15; rows[r].effects = [{ type: 0x0a, value: 0x0f }]; }
    (mod.subsongs[0] as unknown as { speed1: number; speed2: number }).speed1 = 3;
    (mod.subsongs[0] as unknown as { speed1: number; speed2: number }).speed2 = 3;
    const r = furnaceToPt3(mod);
    expect(r.lossy.filter((x) => /0A/.test(x))).toEqual([]);
    const m = r.module, ptr = m[105 + 2] | (m[106 + 2] << 8);
    const vols = Array.from({ length: m[ptr + 1] }, (_, f) => m[ptr + 2 + 4 * f + 1] & 15);
    // playback.cpp: vol 15 << 8 drops 0x3c0 per tick from the row's first tick; the cell volume on row 2 (tick 6) restarts it.
    expect(vols.slice(0, 10)).toEqual([11, 7, 3, 0, 0, 0, 11, 7, 3, 0]);
  });
  it('loops a periodic 0A re-hit fade on one period instead of storing every frame', () => {
    // Drifting in Colour ch A pattern: one note, then vol 15 + 0A0F re-hit every 2 rows to the pattern end.
    const mod = Object.assign(tinyModule(), { instruments: [{ macros: [{ code: 0, length: 1, loop: -1, delay: 0, speed: 1, data: [15] }] }] });
    const rows = Array.from({ length: 32 }, (_, r) => ({ note: r === 0 ? 48 : -1, instrument: r === 0 ? 0 : -1, volume: r % 2 ? -1 : 15, effects: r % 2 ? [] : [{ type: 0x0a, value: 0x0f }] }));
    mod.patterns.set('0_0_0', { rows } as never);
    Object.assign(mod.subsongs[0], { speed1: 3, speed2: 3, patLen: 32 });
    const m = furnaceToPt3(mod).module, ptr = m[105 + 2] | (m[106 + 2] << 8);
    const loop = m[ptr], len = m[ptr + 1];
    const vols = Array.from({ length: len }, (_, f) => m[ptr + 2 + 4 * f + 1] & 15);
    expect(len - loop).toBe(6); // one re-hit period: 2 rows of 3 ticks at 50 Hz
    expect(len).toBeLessThan(32 * 3);
    expect(vols.slice(loop)).toEqual([11, 7, 3, 0, 0, 0]);
  });
  it('plays a note past B-8 at the depacked PT3 table period plus the sample shift, not the float period (Drifting in Colour hi-hat, note 108)', () => {
    const mod = tinyModule();
    const rows = (mod.patterns.get('0_0_0') as unknown as { rows: { note: number }[] }).rows;
    rows[0].note = 108;
    const m = furnaceToPt3(mod).module;
    const table = pt3NoteTable(m, ZX_PT3_CLOCK);
    const want = Math.round(ZX_PT3_CLOCK / (16 * 440 * 2 ** ((108 - 57) / 12)));
    const shifts: number[] = [];
    for (let i = 1; i < 32; i++) {
      const at = m[105 + 2 * i] | (m[106 + 2 * i] << 8);
      if (!at) continue;
      const tone = m[at + 4] | (m[at + 5] << 8);
      if (tone) shifts.push(tone >= 0x8000 ? tone - 0x10000 : tone);
    }
    expect(shifts.length).toBeGreaterThan(0);
    expect(shifts.map((s) => table[95] + s)).toContain(want);
  });
  it('rejects a non-AY chip', () => {
    const mod = tinyModule();
    (mod as unknown as { systems: number[] }).systems = [0x05];
    expect(() => furnaceToPt3(mod)).toThrow(/not an AY/);
  });
  it('runs the player at 60 Hz for 60 Hz songs: tick-exact arp steps and the RATE byte set in the tap (Flat Wave Society)', () => {
    const mod = tinyModule();
    (mod.subsongs[0] as { hz: number }).hz = 60;
    (mod.patterns.get('0_0_0') as unknown as { rows: { effects: unknown[] }[] }).rows[0].effects = [{ type: 0xe0, value: 2 }, { type: 0x00, value: 0x37 }];
    expect(playerHzFor(mod)).toBe(60);
    expect(playerHzFor(tinyModule())).toBe(50);
    const steps = Buffer.from([0, 6, 0, 0, 3, 3, 7, 7]);
    // At 60 player calls a second each Furnace tick is one PT3 frame, so the ornament holds each step 2 ticks as written.
    expect(Buffer.from(furnaceToPt3(mod, 0, '', '', undefined, 60).module).includes(steps)).toBe(true);
    // The 50 Hz player has to resample the 60 Hz ticks, which is what put arp and drum steps a frame off.
    expect(Buffer.from(furnaceToPt3(mod).module).includes(steps)).toBe(false);
    const player = { bytes: new Uint8Array(64).fill(0xaa), loadAddress: 32768, entry: 32768, dataAddress: 49152, bankOffset: 22, rateOffset: 40 };
    const module = furnaceToPt3(mod, 0, '', '', undefined, 60).module;
    const t50 = buildZxPt3Tap(module, player, 'tiny'), t60 = buildZxPt3Tap(module, player, 'tiny', 60);
    const diff = [...t60.keys()].filter((i) => t60[i] !== t50[i]);
    expect(diff.length).toBe(2); // the RATE byte and its block checksum
    expect(t50[diff[0]]).toBe(0xaa);
    expect(t60[diff[0]]).toBe(1);
    expect(() => buildZxPt3Tap(module, { ...player, rateOffset: undefined }, 'tiny', 60)).toThrow();
  });
  it('builds a tap with the BANK byte set', () => {
    const player = { bytes: new Uint8Array(64), loadAddress: 32768, entry: 32768, dataAddress: 49152, bankOffset: 22 };
    const tap = buildZxPt3Tap(furnaceToPt3(tinyModule()).module, player, 'tiny');
    expect(tap.length).toBeGreaterThan(200);
  });
  it('plays the volume macro release tail after a note release instead of cutting the note', () => {
    // Furnace std.release(): the macro leaves its release step and runs the tail; 253 is the hard note off.
    // Raw cell notes: 100 note off, 101 note release, 102 macro release.
    const withRelease = (nv: number): FurnaceModule => {
      const mod = Object.assign(tinyModule(), { instruments: [{ macros: [{ code: 0, length: 4, loop: -1, release: 1, delay: 0, speed: 1, data: [15, 15, 8, 4] }] }] });
      (mod.patterns.get('0_0_0') as unknown as { rows: { note: number }[] }).rows[2].note = nv;
      return mod;
    };
    const released = furnaceToPt3(withRelease(102));
    expect(released.lossy.filter((x) => x.includes('note cut'))).toEqual([]);
    expect(Buffer.from(released.module).equals(Buffer.from(furnaceToPt3(withRelease(100)).module))).toBe(false);
    expect(Buffer.from(furnaceToPt3(withRelease(101)).module).equals(Buffer.from(released.module))).toBe(true);
  });
  it('gives a release tail with a pitch macro its free sample slot (remark_music)', () => {
    // The slot count is taken on a build without bends, which does not know a bent tail: it lost its bend, or the note was cut, with slots free.
    const mod = Object.assign(tinyModule(), { instruments: [{ macros: [
      { code: 0, length: 4, loop: -1, release: 1, delay: 0, speed: 1, data: [15, 15, 8, 4] },
      { code: 4, length: 4, loop: -1, release: 1, delay: 0, speed: 1, data: [0, 0, 200, 400] },
    ] }] });
    (mod.patterns.get('0_0_0') as unknown as { rows: { note: number }[] }).rows[2].note = 102;
    expect(furnaceToPt3(mod).lossy.filter((x) => /note cut|dropped/.test(x))).toEqual([]);
  });
  it('starts the release tail sample on the held step, which Furnace replays on the first released tick', () => {
    // macroInt.cpp doMacro: val = val[pos++] re-reads the release step before moving on, so the tail is 15, 8, 4, not 8, 4.
    const mod = Object.assign(tinyModule(), { instruments: [{ macros: [{ code: 0, length: 4, loop: -1, release: 1, delay: 0, speed: 1, data: [15, 15, 8, 4] }] }] });
    (mod.patterns.get('0_0_0') as unknown as { rows: { note: number }[] }).rows[2].note = 102;
    const m = furnaceToPt3(mod).module;
    const samples = Array.from({ length: 32 }, (_, i) => m[105 + 2 * i] | (m[106 + 2 * i] << 8)).filter((p) => p > 0)
      .map((p) => Array.from({ length: m[p + 1] }, (_, f) => m[p + 2 + 4 * f + 1] & 15).join(','));
    expect(samples).toContain('15,8,4');
  });
  it('keeps the tone on in the release tail of a wave macro without a release point (release 255)', () => {
    // Flat Wave Society ins 0: wave [1] with release 255 read as data[255] (undefined) masked the tone: every release went silent.
    const mod = Object.assign(tinyModule(), { instruments: [{ macros: [{ code: 0, length: 4, loop: -1, release: 1, delay: 0, speed: 1, data: [15, 15, 8, 4] }, { code: 3, length: 1, loop: 255, release: 255, delay: 0, speed: 1, data: [1] }] }] });
    (mod.patterns.get('0_0_0') as unknown as { rows: { note: number }[] }).rows[2].note = 101;
    const m = furnaceToPt3(mod).module;
    const toneOff = Array.from({ length: 32 }, (_, i) => m[105 + 2 * i] | (m[106 + 2 * i] << 8)).filter((p) => p > 0)
      .flatMap((p) => Array.from({ length: m[p + 1] }, (_, f) => m[p + 2 + 4 * f + 1])).filter((b) => (b & 15) > 0 && (b & 0x10) !== 0);
    expect(toneOff).toEqual([]);
  });
  it('falls back to the unbent sample once bent notes fill the 31 PT3 samples', () => {
    const mod = Object.assign(tinyModule(), { instruments: [{ macros: [{ code: 0, length: 1, loop: -1, delay: 0, speed: 1, data: [15] }, { code: 4, length: 3, loop: -1, delay: 0, speed: 1, data: [0, 400, 800] }] }] }); // bends too far apart to share a near slot
    const rows = Array.from({ length: 64 }, (_, r) => ({ note: 24 + r, instrument: 0, volume: -1, effects: [] }));
    mod.patterns.set('0_0_0', { rows } as never);
    Object.assign(mod.subsongs[0], { patLen: 64 });
    const r = furnaceToPt3(mod);
    expect(r.lossy.join(' | ')).toContain('pitch macro on some notes (dropped so the module fits)');
    expect(r.module.length).toBeGreaterThan(0);
  });
  it('says so when bent notes share a sample that is a little off pitch, and only then', () => {
    // 40 vibratos for 31 PT3 samples: notes share the nearest bake. Four vibratos fit without sharing.
    const build = (vibs: number): string[] => {
      const mod = tinyModule();
      const rows = Array.from({ length: 64 }, (_, r) => ({ note: r < 40 ? 60 : -1, instrument: r < 40 ? 0 : -1, volume: -1, effects: r < 40 ? [{ type: 0x04, value: 0x41 + (r % vibs % 14) + 16 * ((r % vibs) >> 4) }] : [] }));
      mod.patterns.set('0_0_0', { rows } as never);
      Object.assign(mod.subsongs[0], { patLen: 64, ordersLen: 1, orders: [[0], [0], [0]] });
      return furnaceToPt3(mod).lossy;
    };
    expect(build(40).some((l) => /a little off pitch \(PT3 has 31 samples/.test(l))).toBe(true);
    expect(build(4).join()).not.toMatch(/off pitch/);
  });
  it('keeps the vibrato sample that bends the most frames when vibrato samples outnumber the free PT3 slots', () => {
    // Vectrex_Torture: 40 vibrato samples for 31 slots. The long held note must keep its sample over short early notes.
    const mod = tinyModule();
    const rows = Array.from({ length: 64 }, (_, r) => ({ note: r < 40 ? 72 : r === 40 ? 24 : -1, instrument: r <= 40 ? 0 : -1, volume: -1, effects: r < 40 ? [{ type: 0x04, value: 0x41 + (r % 14) + 16 * (r >> 4) }] : r === 40 ? [{ type: 0x04, value: 0x4f }] : [] }));
    mod.patterns.set('0_0_0', { rows } as never);
    mod.patterns.set('0_0_1', { rows: Array.from({ length: 64 }, () => ({ note: -1, instrument: -1, volume: -1, effects: [] })) } as never);
    Object.assign(mod.subsongs[0], { patLen: 64, ordersLen: 2, orders: [[0, 1], [0, 0], [0, 0]] });
    const r = furnaceToPt3(mod);
    // The C-2 note (largest period) bends by far the most: its sample holds the largest tone offset in the module.
    const m = r.module;
    let most = 0;
    for (let s = 1; s < 32; s++) {
      const ptr = m[105 + 2 * s] | (m[106 + 2 * s] << 8);
      if (!ptr) continue;
      for (let f = 0; f < m[ptr + 1]; f++) most = Math.max(most, Math.abs((m[ptr + 2 + 4 * f + 2] | (m[ptr + 2 + 4 * f + 3] << 8)) << 16 >> 16));
    }
    expect(most).toBeGreaterThan(40);
  });
  it('shares one slot between vibrato bakes that stay within a few cents of each other once bent samples outnumber the slots', () => {
    // Vectrex_Torture ch0 f396-407: its vibrato sample fell just past the 31-slot cutoff and played flat. 60 notes with
    // the same 04 vibrato bake 60 different tone offset tables, but each plays every frame within cents of its neighbours.
    const mod = tinyModule();
    const rows = Array.from({ length: 64 }, (_, r) => ({ note: r < 60 ? 12 + r : -1, instrument: r < 60 ? 0 : -1, volume: -1, effects: r < 60 ? [{ type: 0x04, value: 0x4f }] : [] }));
    mod.patterns.set('0_0_0', { rows } as never);
    Object.assign(mod.subsongs[0], { patLen: 64 });
    const r = furnaceToPt3(mod);
    expect(r.lossy.join(' | ')).not.toMatch(/vibrato or E5 pitch on some notes \(dropped/);
  });
  it('shares a near bake only within the tolerance of the true pitch, and picks the one closest to it', () => {
    // Vectrex_Torture ch1 f2082-2111: a bake already ~20c off the true pitch took a share 30c further off (50c, heard flat),
    // and the first matching bake became canonical even when a later one tracked the true pitch better.
    const bake = (...offs: number[]): number[] => [0, offs.length, ...offs.flatMap((o) => [1, 15, o & 0xff, (o >> 8) & 0xff])];
    const base = 30, exact = (): number => 0.3; // true period 30.3; own bake rounds to 30 (17c sharp)
    const own = bake(0, 0);
    const far = bake(-1, 0); // 29: 76c off on frame 0
    const sharpish = bake(1, 0); // 31: 40c flat on frame 0, 23c from own
    const close = bake(1, 1); // 31, 31
    expect(nearestBake([sharpish], own, base, exact, 35)).toBeUndefined(); // 40c from the true pitch is past 35c
    expect(nearestBake([far], own, base, exact, 60)).toBeUndefined();
    expect(nearestBake([far], own, base, exact, 80)).toBe(far);
    expect(nearestBake([own], sharpish, base, exact, 0)).toBe(own); // closer to the true pitch than its own bake: no detune
    const ok = bake(0, 1); // frame 1: 31 is 40c off the true pitch, though only 23c from the own bake
    expect(nearestBake([ok], own, base, exact, 35)).toBeUndefined();
    const own2 = bake(1, 1), exact2 = (): number => 0.6; // true 30.6: 31 is 22c flat, 30 is 34c sharp
    expect(nearestBake([own, close], own2, base, exact2, 35)).toBe(close); // both within 35c: the closer one, not the first
    expect(nearestBake([own], own2, base, exact2, 35)).toBe(own);
    expect(nearestBake([own], own2, base, exact2, 20)).toBeUndefined();
  });
  it('shares a bake whose envelope offset differs only within the tolerance, on envelope frames with noise off', () => {
    // Vectrex_Torture: the per-sample envelope offset (901ca4c3ef) split 64 bakes into 81, past the 31 slots.
    const envBake = (eo: number, b1 = 0x8f): number[] => [0, 1, (eo & 31) << 1, b1, 0, 0];
    const base = 30, exact = (): number => 0;
    expect(nearestBake([envBake(1)], envBake(0), base, exact, 35, 100)).toEqual(envBake(1)); // 101/100: 17c
    expect(nearestBake([envBake(1)], envBake(0), base, exact, 35, 0)).toBeUndefined(); // no auto envelope: b0 must match
    expect(nearestBake([envBake(3)], envBake(0), base, exact, 35, 100)).toBeUndefined(); // 103/100: 51c
    expect(nearestBake([envBake(1, 0x0f)], envBake(0, 0x0f), base, exact, 35, 100)).toBeUndefined(); // noise on: bits are the noise period
  });
  it('falls back to a bake of another shape (tick-rate stretch) only when no same-shape bake fits, comparing the played frames', () => {
    // Vectrex_Torture: bakes stretched to a new tick rate after F0/FD/FE could never share with song-rate bakes.
    const step = (o: number): number[] => [1, 15, o & 0xff, (o >> 8) & 0xff];
    const base = 30, exact = (): number => 0;
    const own = [0, 2, ...step(0), ...step(0)];
    const stretched = [0, 4, ...step(0), ...step(0), ...step(0), ...step(0)]; // same pitch every frame, other shape
    const off = [0, 4, ...step(0), ...step(0), ...step(2), ...step(2)]; // frames 2-3 (played by own's loop) 110c off
    expect(nearestBake([stretched], own, base, exact, 35)).toBe(stretched);
    expect(nearestBake([off], own, base, exact, 35)).toBeUndefined();
    const same = [0, 2, ...step(0), ...step(0)];
    expect(nearestBake([stretched, same], own, base, exact, 35)).toBe(same); // same shape wins
  });
  it('switches the sample with a 1-byte 0xD1..0xEF op on note rows and restates it at each pattern start', () => {
    // pt3player.asm PD_LP2: 0xD1..0xEF sets the sample alone; 0xF0..0xFF sets ornament + sample in 2 bytes.
    const mod = Object.assign(tinyModule(), { instruments: [{ macros: [{ code: 0, length: 4, loop: -1, release: 1, delay: 0, speed: 1, data: [15, 15, 8, 4] }] }] });
    const rows = (mod.patterns.get('0_0_0') as unknown as { rows: { note: number; instrument: number }[] }).rows;
    rows[1].note = 102; rows[2].note = 50; rows[2].instrument = 0;
    Object.assign(mod.subsongs[0], { ordersLen: 2, orders: [[0, 0], [0, 0], [0, 0]] });
    const m = furnaceToPt3(mod).module;
    // Both orders play one shared pattern: the sample state does not leak in from the previous order or the loop jump.
    expect(m[201]).toBe(m[202]);
    const patTab = m[103] | (m[104] << 8), a = m[patTab] | (m[patTab + 1] << 8);
    const chA = Array.from(m.subarray(a, m.indexOf(0, a)));
    // First note: ornament + sample (2 bytes). Release tail: sample 2 alone. Next note: sample 1 alone.
    expect(chA.filter((b) => b >= 0xf0)).toHaveLength(1);
    expect(chA).toContain(0xd2);
    expect(chA.indexOf(0xd1)).toBeGreaterThan(chA.indexOf(0xd2));
  });

  it('bakes 04 vibrato into the note sample tone offsets instead of dropping it', () => {
    // AY-3-8910_Jam ch C: 04xy on the note row. playback.cpp adds ((depth*vibTable[pos]*15)>>4)/15 to the pitch each tick.
    const mod = tinyModule();
    const rows = (mod.patterns.get('0_0_0') as unknown as { rows: { effects: { type: number; value: number }[] }[] }).rows;
    rows[0].effects = [{ type: 0x04, value: 0x48 }];
    const r = furnaceToPt3(mod);
    expect(r.lossy.filter((x) => /04|vibrato/.test(x))).toEqual([]);
    const m = r.module, ptr = m[105 + 2] | (m[106 + 2] << 8);
    const tones = Array.from({ length: m[ptr + 1] }, (_, f) => (m[ptr + 2 + 4 * f + 2] | (m[ptr + 2 + 4 * f + 3] << 8)) << 16 >> 16);
    expect(new Set(tones).size).toBeGreaterThan(2);
  });

  it('plays a 04 vibrato set on a row with no note from that row on, by a sample switch that keeps the position', () => {
    // Vectrex_Torture ch0 f396: 04 mid-note. pt3player.asm PD_SAM (0xD1..0xEF) sets the sample and keeps PsInSm.
    const mod = tinyModule();
    const rows = (mod.patterns.get('0_0_0') as unknown as { rows: { effects: { type: number; value: number }[] }[] }).rows;
    rows[2].effects = [{ type: 0x04, value: 0x48 }];
    const r = furnaceToPt3(mod);
    expect(r.lossy.filter((x) => /04|vibrato/.test(x))).toEqual([]);
    const m = r.module, patTab = m[103] | (m[104] << 8), a = m[patTab] | (m[patTab + 1] << 8);
    const chA = Array.from(m.subarray(a, m.indexOf(0, a)));
    expect(chA).toContain(0xd2);
    // Note frame 12 plays sample position 1 (2-frame sample, loop 1): the new sample bends from there, phase 0 at the 04 row.
    const ptr = m[105 + 4] | (m[106 + 4] << 8);
    const tones = Array.from({ length: m[ptr + 1] - 1 }, (_, f) => (m[ptr + 2 + 4 * (f + 1) + 2] | (m[ptr + 2 + 4 * (f + 1) + 3] << 8)) << 16 >> 16);
    expect(tones[0]).toBeLessThan(0);
    expect(new Set(tones).size).toBeGreaterThan(2);
  });

  it('keeps the vibrato position on a 03 note, resets it on a plain note (playback.cpp doNote)', () => {
    // remark_music ch1 f1428: 03 after a 04 84 note; the PT3 note byte restarts the sample, Furnace's vibrato runs on.
    const firstTone = (porta: boolean): number => {
      const mod = tinyModule();
      const rows = (mod.patterns.get('0_0_0') as unknown as { rows: { note: number; effects: { type: number; value: number }[] }[] }).rows;
      rows[0].effects = [{ type: 0x04, value: 0x88 }];
      rows[1].note = 50;
      if (porta) rows[1].effects = [{ type: 0x03, value: 0x10 }];
      const m = furnaceToPt3(mod).module, ptr = m[105 + 4] | (m[106 + 4] << 8);
      const chA = channelA(m), at = chA[chA.indexOf(0x50 + 38) - 1] === 0x03 ? chA[chA.indexOf(0x50 + 38) + 1] : 0; // C_SMPOS
      return (m[ptr + 2 + 4 * at + 2] | (m[ptr + 2 + 4 * at + 3] << 8)) << 16 >> 16;
    };
    // Row 1 starts at position 0 (plain: pitch up, tone < 0) or 6 ticks * rate 8 = 48 (03: 56 on its first tick, tone > 0).
    expect(firstTone(false)).toBeLessThan(0);
    expect(firstTone(true)).toBeGreaterThan(0);
  });

  it('sums an 00 arp effect with the instrument arp macro, as ay.cpp calcArp does', () => {
    // AY-3-8910_Jam ins 3: arp macro falls one semitone per tick; 00 on the row adds on top, never replaces it.
    const mod = Object.assign(tinyModule(), { instruments: [{ macros: [
      { code: 0, length: 1, loop: -1, delay: 0, speed: 1, data: [15] },
      { code: 1, length: 3, loop: -1, delay: 0, speed: 1, data: [5, 4, 3] },
    ] }] });
    const rows = (mod.patterns.get('0_0_0') as unknown as { rows: { effects: { type: number; value: number }[] }[] }).rows;
    rows[0].effects = [{ type: 0x00, value: 0x47 }];
    const m = furnaceToPt3(mod).module;
    const orns = Array.from({ length: 15 }, (_, n) => m[169 + 2 * n + 2] | (m[170 + 2 * n + 2] << 8)).filter((o) => o > 0 && o < m.length);
    const values = orns.flatMap((o) => Array.from({ length: m[o + 1] }, (_, k) => (m[o + 2 + k] << 24) >> 24));
    // First tick: macro 5 + arp stage 0 (0) = 5; a pure effect ornament would start on 0.
    expect(values).toContain(5);
  });
  it('clears the 00 arp on a note after a note off, as AY keyOffAffectsArp does', () => {
    // Vectrex_Torture ch0: 00 47 chord, note off, then a lead note with no effect plays plain in Furnace.
    const mk = (row2: { type: number; value: number }[]) => {
      const mod = tinyModule();
      const rows = (mod.patterns.get('0_0_0') as unknown as { rows: { note: number; effects: { type: number; value: number }[] }[] }).rows;
      rows[0].effects = [{ type: 0x00, value: 0x47 }];
      rows[1].note = 180;
      rows[2].note = 48;
      rows[2].effects = row2;
      return Buffer.from(furnaceToPt3(mod).module);
    };
    expect(mk([]).equals(mk([{ type: 0x00, value: 0 }]))).toBe(true);
  });
  it('plays only the arp macro while it runs under the old arp strategy, then the 00 effect', () => {
    // AY-3-8910_Jam (oldArpStrategy): ins 3 arp macro after a 7c arp row; ay.cpp sets note + macro step each tick the macro runs.
    const mod = Object.assign(tinyModule(), { compatFlags: { oldArpStrategy: true }, instruments: [{ macros: [
      { code: 0, length: 1, loop: -1, delay: 0, speed: 1, data: [15] },
      { code: 1, length: 3, loop: -1, delay: 0, speed: 1, data: [5, 4, 3] },
    ] }] });
    const rows = (mod.patterns.get('0_0_0') as unknown as { rows: { effects: { type: number; value: number }[] }[] }).rows;
    rows[0].effects = [{ type: 0x00, value: 0x47 }];
    const m = furnaceToPt3(mod).module;
    const orns = Array.from({ length: 15 }, (_, n) => m[169 + 2 * n + 2] | (m[170 + 2 * n + 2] << 8)).filter((o) => o > 0 && o < m.length);
    const seqs = orns.map((o) => Array.from({ length: m[o + 1] }, (_, k) => (m[o + 2 + k] << 24) >> 24).join(','));
    expect(seqs).toContain('5,4,3,0,4,7');
  });
  it('keeps the stale outVol for a note without a vol macro under brokenOutVol', () => {
    // AY-3-8910_Jam ch C: ins 3 (vol macro at 12) then ins 4 (wave macro only) with volume 4 sounds at 12 in Furnace.
    const mk = (broken: boolean) => {
      const mod = Object.assign(tinyModule(), { compatFlags: { brokenOutVol: broken }, instruments: [
        { macros: [{ code: 0, length: 2, loop: -1, delay: 0, speed: 1, data: [15, 12] }] },
        { macros: [{ code: 3, length: 1, loop: -1, delay: 0, speed: 1, data: [1] }] },
      ] });
      const rows = (mod.patterns.get('0_0_0') as unknown as { rows: { note: number; instrument: number; volume: number }[] }).rows;
      Object.assign(rows[2], { note: 50, instrument: 1, volume: 4 });
      return furnaceToPt3(mod).module;
    };
    const count = (m: Uint8Array, b: number) => m.filter((x) => x === b).length;
    expect(count(mk(true), 0xcc) - count(mk(false), 0xcc)).toBe(1);
    expect(count(mk(false), 0xc4) - count(mk(true), 0xc4)).toBe(1);
  });
  it('uses the value a non-looping auto-envelope macro ends on', () => {
    // AyMate ins 1: auto-envelope numerator [2, 1] holds 1 after the first tick.
    const mod = (num: number[]) => Object.assign(tinyModule(), { instruments: [{ macros: [
      { code: 3, length: 1, loop: -1, delay: 0, speed: 1, data: [5] },
      { code: 7, length: num.length, loop: 255, delay: 0, speed: 1, data: num },
      { code: 8, length: 1, loop: 255, delay: 0, speed: 1, data: [1] },
    ] }] });
    expect(Buffer.from(furnaceToPt3(mod([2, 1])).module).equals(Buffer.from(furnaceToPt3(mod([1])).module))).toBe(true);
  });
  it('writes the noise period the chip holds, not the one of the instrument that plays the noise', () => {
    // AY-3-8910_Jam: ins 0 sets noise 31 (R6 0) once, ins 3 on a later channel sets 22 (R6 9) in the same tick. ay.cpp has one
    // R6: the last write stays, so channel A's noise plays at 9. A later note on channel B (ins 2, R6 12) moves it again.
    const mac = (code: number, data: number[], loop = 255) => ({ code, length: data.length, loop, release: 255, delay: 0, speed: 1, data });
    const row = (note = -1, instrument = -1, effects: { type: number; value: number }[] = []) => ({ note, instrument, volume: -1, effects });
    const periods = (a: unknown[], b: ReturnType<typeof row>[]) => {
      const mod = Object.assign(tinyModule(), {
        instruments: [{ macros: a }, { macros: [mac(3, [1]), mac(2, [22])] }, { macros: [mac(3, [1]), mac(2, [19])] }],
        patterns: new Map([['0_0_0', { rows: [row(48, 0), row(), row(), row()] }], ['0_1_0', { rows: b }]]),
      });
      const r = furnaceToPt3(mod), m = r.module, ptr = m[105 + 2] | (m[106 + 2] << 8), loop = m[ptr], len = m[ptr + 1];
      const step = (f: number) => (f < len ? f : loop + ((f - loop) % (len - loop)));
      expect(r.lossy).toEqual([]);
      return Array.from({ length: 24 }, (_, f) => (m[ptr + 2 + 4 * step(f)] >> 1) & 31);
    };
    const noise = mac(3, [2], 0), steady = [row(48, 1), row(), row(), row()];
    expect(periods([noise, mac(2, [31])], steady)).toEqual(Array(24).fill(9));
    expect(periods([noise], steady)).toEqual(Array(24).fill(9)); // no noise macro: the register is left alone
    // Rows are 6 ticks: the change lands inside channel A's held note, so its one-step loop is unrolled.
    expect(periods([noise], [row(48, 1), row(), row(48, 2), row()])).toEqual([...Array(12).fill(9), ...Array(12).fill(12)]);
    // Effect 21 writes the register too.
    expect(periods([noise], [row(-1, -1, [{ type: 0x21, value: 11 }]), row(), row(), row()])).toEqual(Array(24).fill(20));
  });
});

/** Row length follows Furnace's speed state (playback.cpp: 09/0F in processRowPre, F0 in processRow, nextRow alternation). */
describe('furnaceToPt3 row length', () => {
  type Fx = { type: number; value: number };
  const withRows = (fx: Record<number, Fx[]>, sub: Record<string, unknown> = {}, extra: Record<string, unknown> = {}): FurnaceModule => {
    const mod = Object.assign(tinyModule(), extra);
    const rows = (mod.patterns.get('0_0_0') as unknown as { rows: { effects: Fx[] }[] }).rows;
    for (const [r, e] of Object.entries(fx)) rows[Number(r)].effects = e;
    Object.assign(mod.subsongs[0], sub);
    return mod;
  };
  it('0F in a one-speed song changes the only speed, no alternation', () => {
    // Furnace: 6, 3, 3, 3 ticks at 50 Hz.
    expect(furnaceToPt3(withRows({ 1: [{ type: 0x0f, value: 3 }] }, { speedPattern: [6] })).frames).toBe(15);
  });
  it('0F in an old two-speed file (no speed list) sets speed 2, which alternates', () => {
    // Furnace reads old files as two speeds (song.cpp): 6, 3, 6, 3.
    expect(furnaceToPt3(withRows({ 1: [{ type: 0x0f, value: 3 }] })).frames).toBe(18);
  });
  it('09 with grooves selects the groove and restarts it', () => {
    const grooves = [{ len: 2, val: [4, 2, ...Array(14).fill(0)] }];
    expect(furnaceToPt3(withRows({ 1: [{ type: 0x09, value: 0 }] }, { speedPattern: [6] }, { grooves })).frames).toBe(16);
  });
  it('F0 changes the tick rate from its row on', () => {
    // F0 250 = 100 Hz: rows 2 and 3 take 3 frames each.
    const r = furnaceToPt3(withRows({ 2: [{ type: 0xf0, value: 250 }] }, { speedPattern: [6] }));
    expect(r.frames).toBe(18);
    expect(r.lossy.join()).not.toMatch(/effect F0 ?$/m);
  });
});

describe('autoEnvPt3', () => {
  // Vectrex_Torture: tone period 416 at 1.5 MHz, ratio 1/2, envelope slide 8: ay.cpp writes 52 + 1 = 53 on every tick.
  const a = { num: 1, den: 2, fur: 416, add: 1, k: 1773400 / 1500000 };
  it('floors in Furnace units, adds the slide step, then converts the clock', () => {
    expect(autoEnvPt3(a)).toBe(63);
    expect(autoEnvPt3({ ...a, add: 0 })).toBe(61);
  });
  it('follows a bent tone period', () => {
    expect(autoEnvPt3(a, 432 / 416)).toBe(65);
  });
});

/** Furnace runs EC/FC/E7 at their tick and an ED row late (playback.cpp); PT3 has rows only, so the exporter cuts the row there. */
describe('furnaceToPt3 volume rise after volume 0 without a new note', () => {
  /** Sample switch bytes (0xD1..0xEF) and note or end bytes of channel A's first pattern, and the module. */
  const build = (vols: number[], off = -1): { bytes: number[]; m: Uint8Array } => {
    const mod = tinyModule();
    const rows = (mod.patterns.get('0_0_0') as unknown as { rows: { note: number; octave: number; volume: number }[] }).rows;
    vols.forEach((v, i) => { rows[i].volume = v; });
    if (off >= 0) rows[off].note = 180;
    const m = furnaceToPt3(mod).module, u16 = (a: number): number => m[a] | (m[a + 1] << 8), a = u16(u16(103));
    return { bytes: Array.from(m.slice(a, m.indexOf(0, a))), m };
  };
  it('starts a note at volume 0 on silent frames and swaps its own sample back at the rise (Second_Addition fade-in)', () => {
    const { bytes, m } = build([0, -1, 8, -1]);
    expect(bytes).not.toContain(0xc0);
    expect(bytes).toContain(0xc8);
    const own = bytes.filter((b) => b >= 0xd1 && b <= 0xef);
    expect(new Set(own).size).toBe(2);
    expect(bytes.indexOf(own[own.length - 1])).toBeLessThan(bytes.indexOf(0xc8));
    // Loop 1, 2 frames, both silent: the length and loop of the note's own two-frame sample.
    expect(Buffer.from(m).includes(Buffer.from([1, 2, 0x01, 0x90, 0, 0, 0x01, 0x90, 0, 0]))).toBe(true);
  });
  it('keeps a held note alive through volume 0 in the middle and at the same volume afterwards', () => {
    const { bytes } = build([8, 0, 8, -1]);
    expect(bytes).not.toContain(0xc0);
    expect(new Set(bytes.filter((b) => b >= 0xd1 && b <= 0xef)).size).toBe(2);
  });
  it('still releases a held note at volume 0 when nothing raises it before the next note off', () => {
    expect(build([8, 0, -1, -1]).bytes).toContain(0xc0);
    expect(build([8, 0, -1, 8], 2).bytes).toContain(0xc0);
  });
});

describe('furnaceToPt3 rows cut at delayed effects and fast slides', () => {
  type Fx = { type: number; value: number };
  type Row = { note: number; octave?: number; instrument: number; effects: Fx[] };
  const song = (edit: (rows: Row[]) => void): FurnaceModule => {
    const mod = tinyModule();
    edit((mod.patterns.get('0_0_0') as unknown as { rows: Row[] }).rows);
    return mod;
  };
  /** Channel A of the first pattern as [first frame, note byte] per note or release; slides gets the frame of each glissando. */
  const events = (mod: FurnaceModule, slides: number[] = []): Array<[number, number]> => {
    const b = furnaceToPt3(mod).module, u16 = (a: number): number => b[a] | (b[a + 1] << 8);
    let a = u16(u16(103)), frame = 0, skip = 1, delay = b[100];
    const out: Array<[number, number]> = [];
    const args: Record<number, number> = { 1: 3, 2: 5, 3: 1, 4: 1, 5: 2, 8: 3, 9: 1 };
    while (b[a] !== 0) {
      const cmds: number[] = [];
      for (;;) {
        const x = b[a++];
        if (x >= 0x50 && x <= 0xaf) { out.push([frame, x]); break; }
        if (x === 0xc0) { out.push([frame, x]); break; }
        if (x === 0xd0) break;
        if (x === 0xb1) skip = b[a++];
        else if (x >= 0xb2 && x <= 0xbf) a += 2;
        else if (x >= 0x10 && x <= 0x1f) a += x === 0x10 ? 1 : 3;
        else if (x >= 0xf0) a++;
        else if (x > 0 && x < 0x10) cmds.push(x);
      }
      for (const c of cmds.reverse()) { if (c === 9) delay = b[a]; if (c === 1) slides.push(frame); a += args[c]; }
      frame += skip * delay;
    }
    return out;
  };
  it('EC03 on row 0 releases the note at frame 3, not at the next row', () => {
    const r = song((rows) => { rows[0].effects = [{ type: 0xec, value: 3 }]; });
    expect(events(r)).toEqual([[0, expect.any(Number)], [3, 0xc0]]);
    expect(furnaceToPt3(r).frames).toBe(24);
    expect(furnaceToPt3(r).lossy.join()).not.toMatch(/effect EC/);
  });
  it('ED02 plays the row two ticks late, and a cut longer than the row lands in a later row', () => {
    expect(events(song((rows) => { rows[1] = { note: 50, instrument: 0, effects: [{ type: 0xed, value: 2 }] }; })).map((e) => e[0])).toEqual([0, 8]);
    expect(events(song((rows) => { rows[0].effects = [{ type: 0xec, value: 8 }]; }))[1]).toEqual([8, 0xc0]);
  });
  it('ED00 is ignored: the row plays on time', () => {
    expect(events(song((rows) => { rows[1] = { note: 50, instrument: 0, effects: [{ type: 0xed, value: 0 }] }; })).map((e) => e[0])).toEqual([0, 6]);
  });
  it('a 12-semitone slide in one row gets three glissando steps', () => {
    const slides: number[] = [];
    events(song((rows) => { rows[1].effects = [{ type: 0x02, value: 64 }]; rows[2].effects = [{ type: 0x02, value: 0 }]; }), slides);
    expect(slides.filter((f) => f >= 6 && f < 12)).toEqual([6, 8, 10]);
  });
});

describe('PT3 slots and bytes are shared before anything is dropped', () => {
  const macro = (code: number, data: number[], release?: number): object => ({ code, length: data.length, loop: -1, ...(release === undefined ? {} : { release }), delay: 0, speed: 1, data });
  const smps = (m: Uint8Array): string[] => Array.from({ length: 32 }, (_, i) => m[105 + 2 * i] | (m[106 + 2 * i] << 8)).filter((p) => p > 0)
    .map((p) => Array.from({ length: m[p + 1] }, (_, f) => m[p + 2 + 4 * f + 1] & 15).join(','));

  it('stores equal channel streams once', () => {
    const m = furnaceToPt3(tinyModule()).module, tab = m[103] | (m[104] << 8);
    const at = (c: number): number => m[tab + 2 * c] | (m[tab + 2 * c + 1] << 8);
    expect(at(2)).toBe(at(1));
    expect(at(0)).not.toBe(at(1));
  });

  /** n instruments that differ only in a one-step arp macro, each played once from C-3 up. */
  const constantArps = (n: number, second?: Cell): FurnaceModule => {
    const cells = Array.from({ length: n }, (_, i) => ({ note: 36, instrument: i, ...(i === 1 ? second : {}) }));
    return Object.assign(songOf(cells, [15], n), { instruments: Array.from({ length: n }, (_, i) => ({ macros: [macro(0, [15]), macro(1, [i + 1])] })) });
  };
  it('moves the note for a constant arp macro, so 20 of them need no ornament (Drifting in Colour ran out of 15)', () => {
    const r = furnaceToPt3(constantArps(20));
    expect(r.lossy).toEqual([]);
    // C-3 is PT3 note 24; every row plays its own semitone.
    expect(channelA(r.module).filter((x) => x >= 0x50 && x < 0xb0)).toEqual(Array.from({ length: 20 }, (_, i) => 0x50 + 25 + i));
  });
  it('keeps the arp in an ornament on a note a 03 slides from, whose target is the written note', () => {
    const a = channelA(furnaceToPt3(constantArps(3, { effects: [{ type: 0x03, value: 0x10 }] })).module);
    expect(a.filter((x) => x >= 0x50 && x < 0xb0).slice(0, 2)).toEqual([0x50 + 24, 0x50 + 24]);
  });

  it('plays a release tail that is the end of another sample from inside that sample (Drifting in Colour: 75 cut releases)', () => {
    const cells: Cell[] = [{}, { note: 48 }, { note: 101 }];
    const mod = Object.assign(songOf(cells.map((c, i) => ({ ...c, instrument: i === 0 ? 0 : i === 1 ? 1 : -1 })), [15], 6), {
      instruments: [{ macros: [macro(0, [15, 12, 9, 6, 3, 0])] }, { macros: [macro(0, [12, 9, 6, 3, 0], 0)] }],
    });
    const r = furnaceToPt3(mod), a = channelA(r.module);
    expect(r.lossy).toEqual([]);
    expect(smps(r.module)).toContain('15,12,9,6,3,0');
    expect(smps(r.module)).not.toContain('12,9,6,3,0');
    // C_SMPOS (command 3) on the release row, whose argument is position 1.
    expect(a.some((x, i) => x === 0x03 && a[i + 1] === 0x50 + 36 && a[i + 2] === 1)).toBe(true);
  });
  it('finds the start only when every later frame is equal, loops included', () => {
    const smp = (loop: number, vols: number[]): number[] => [loop, vols.length, ...vols.flatMap((v) => [0, v, 0, 0])];
    expect(tailStart(smp(3, [15, 9, 5, 0]), smp(2, [9, 5, 0]))).toBe(1);
    expect(tailStart(smp(0, [15, 9, 5, 0]), smp(2, [9, 5, 0]))).toBe(-1);
    expect(tailStart(smp(2, [15, 9, 5, 0]), smp(2, [9, 5, 0]))).toBe(-1);
    expect(tailStart(smp(3, [15, 9, 5, 0]), smp(3, [15, 9, 5, 1]))).toBe(-1);
  });
});

describe('what PT3 cannot hold is chosen by weight and reported by note', () => {
  const seq = (code: number, data: number[], loop = 255) => ({ code, type: 0, length: data.length, loop, release: 255, delay: 0, speed: 1, mode: 0, data });
  const ornamentsOf = (m: Uint8Array): number[][] => Array.from({ length: 16 }, (_, i) => {
    const a = m[169 + 2 * i] | (m[170 + 2 * i] << 8);
    return Array.from(m.subarray(a + 2, a + 2 + m[a + 1])).map((x) => (x << 24) >> 24);
  });
  /** One note per 4 rows, each with its own instrument. */
  const notesOf = (macros: object[][], order: number[], version = 236): FurnaceModule => {
    const n = order.length * 4;
    const rows = Array.from({ length: n }, (_, r) => ({ note: r % 4 === 0 ? 48 : -1, instrument: r % 4 === 0 ? order[r / 4] : -1, volume: -1, effects: [] }));
    return Object.assign(tinyModule(), {
      version, instruments: macros.map((x) => ({ macros: x })), patterns: new Map([['0_0_0', { rows }]]),
      subsongs: [{ speed1: 6, speed2: 6, hz: 50, patLen: n, ordersLen: 1, orders: [[0], [0], [0]] }],
    });
  };

  it('plays an LFO arpeggio macro as its curve, not its parameter bytes as notes (Drifting in Colour, instrument 32)', () => {
    const lfo = { ...seq(1, [38, 48, 0, 0, 0, 0, 0, 0, 0, 0, 0, 109, 0, 0, 0, 0]), type: 4 };
    const orns = ornamentsOf(furnaceToPt3(notesOf([[seq(0, [15]), lfo]], [0], 165)).module);
    // Bottom 38, top 48, speed 109 in the units of a version 165 file: two semitones per tick, up and down again.
    expect(orns[1]).toEqual([40, 42, 44, 46, 48, 46, 44, 42, 40, 38]);
  });
  it('holds an ADSR volume macro at its sustain level instead of reading its rates as volumes', () => {
    const adsr = { ...seq(0, [0, 15, 4096, 0, 256, 8, 0, 0, 256, 0, 0, 0, 0, 0, 0, 0]), type: 2 };
    const vols = (mac: object): number[] => {
      const m = furnaceToPt3(notesOf([[mac]], [0], 245)).module, a = m[107] | (m[108] << 8);
      return Array.from({ length: m[a + 1] }, (_, i) => m[a + 3 + 4 * i] & 15);
    };
    const v = vols(adsr);
    expect(v).toEqual([15, 14, 13, 12, 11, 10, 9, 8]);
  });
  it('keeps a drum re-hit by a repeating volume slide falling silent over a looping noise macro (Drifting in Colour, frame 3664)', () => {
    // 0A0F re-hit every row of 7 ticks over a 10 tick noise loop: 70 ticks do not fit the 64 of a sample.
    const m = notesOf([[seq(0, [15]), seq(2, [0, 5, 10, 15, 20, 26, 20, 15, 10, 5], 0), seq(3, [3])]], Array.from({ length: 8 }, () => 0));
    const rows = m.patterns.get('0_0_0')!.rows as unknown as { note: number; instrument: number; volume: number; effects: object[] }[];
    rows.forEach((x, i) => Object.assign(x, { note: i ? -1 : 48, instrument: i ? -1 : 0, volume: 15, effects: [{ type: 0x0a, value: 0x0f }] }));
    Object.assign(m.subsongs[0], { speed1: 7, speed2: 7 });
    const s = furnaceToPt3(m).module, a = s[107] | (s[108] << 8);
    const vol = Array.from({ length: s[a + 1] }, (_, i) => s[a + 3 + 4 * i] & 15);
    // The loop holds whole hits: loud and silent steps, never one held volume.
    expect((s[a + 1] - s[a]) % 7).toBe(0);
    expect(new Set(vol.slice(s[a])).size).toBeGreaterThan(2);
    expect(vol.slice(s[a])).toContain(0);
  });
  it('gives the 15 ornaments to the arpeggios that play most, and counts every note that loses its own', () => {
    // 16 arpeggios: number 0 to 14 play once, number 15 plays three times and comes last.
    const macros = Array.from({ length: 16 }, (_, i) => [seq(0, [15]), seq(1, [0, 3, 5 + i], 0)]);
    const r = furnaceToPt3(notesOf(macros, [...Array.from({ length: 16 }, (_, i) => i), 15, 15]));
    expect(ornamentsOf(r.module).some((x) => x.join() === '0,3,20')).toBe(true);
    expect(r.lossy.filter((x) => x.startsWith('arpeggio on some notes'))).toEqual([expect.stringMatching(/: 1$|without it\)$/)]);
  });
  it('names an envelope slide that PT3 rounds to whole periods', () => {
    const m = notesOf([[seq(0, [15]), seq(3, [5])]], [0, 0]);
    const rows = m.patterns.get('0_0_0')!.rows as unknown as { effects: object[] }[];
    // Period 12, up one step of an eighth per tick: a small period, where one whole step is over 100 cents.
    rows[0].effects = [{ type: 0x23, value: 12 }, { type: 0x26, value: 0x01 }];
    expect(furnaceToPt3(m).lossy.some((x) => x.startsWith('envelope slide more than'))).toBe(true);
    rows[0].effects = [{ type: 0x23, value: 0x80 }];
    expect(furnaceToPt3(m).lossy.some((x) => x.startsWith('envelope slide more than'))).toBe(false);
  });
});

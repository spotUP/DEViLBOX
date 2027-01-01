import { describe, it, expect } from 'vitest';
import { createHash } from 'node:crypto';
import { batchesToRegisterWrites, type DispatchRegBatch } from '../dispatchRegCapture';
import { exportToVGM, type RegisterWrite } from '../VGMExporter';
import { exportToPSG, exportToTAYM } from '../PSGExporter';
import { exportToSNDH, exportToYM } from '../SNDHExporter';
import { exportToS98 } from '../S98Exporter';
import { readS98Header } from '../../import/formats/S98Parser';
import { captureToFrames, encodeFrames } from '../zx/zxAyStream';
import { FurnaceDispatchPlatform } from '../../../engine/furnace-dispatch/platforms';
import { nativeAyClock, nativeAyYm2149 } from '../../furnace/ayClock';

const RATE = 44100;
/** The unrescaled single-chip Bulba stream TAYM embeds. */
const exportToTAYMStream = (w: RegisterWrite[]) => exportToPSG(w);

/** Deterministic AY song: 300 ticks at 50 Hz touching every register, envelope retriggers every 16 ticks. */
function song(slot?: number, seed = 1): DispatchRegBatch[] {
  let s = seed;
  const rnd = () => (s = (s * 1103515245 + 12345) & 0x7FFFFFFF) & 0xFF;
  const out: DispatchRegBatch[] = [];
  for (let t = 0; t < 300; t++) {
    const pairs: number[] = [];
    for (let r = 0; r < 13; r++) if (rnd() & 1) pairs.push(r, rnd());
    if (t % 16 === 0) pairs.push(13, t & 15);
    out.push({ platformType: FurnaceDispatchPlatform.AY8910, sample: 1000 + t * 882, pairs, ...(slot === undefined ? {} : { slot }) });
  }
  return out;
}

const sha = (b: Uint8Array) => createHash('sha256').update(b).digest('hex').slice(0, 16);
const exportsOf = (w: RegisterWrite[]): Record<string, string> => ({
  psg: sha(exportToPSG(w)),
  psgRescaled: sha(exportToPSG(w, { ayClock: 2000000 })),
  taym: sha(exportToTAYM(w, { ayClock: 2000000, title: 't' })),
  ym: sha(exportToYM(w, { title: 't', composer: 'c' })),
  sndh: sha(exportToSNDH(w, { title: 't', composer: 'c', year: '2026', ayClock: 2000000 })), // the YEAR tag holds this year otherwise
  vgm: sha(exportToVGM(w, { ayClock: 1773400, releaseDate: '2026-12-13' })), // the tag holds today's date otherwise
  s98: sha(exportToS98(w)),
  zx: sha(Uint8Array.from(encodeFrames(captureToFrames(w, RATE)).flatMap((f) => [...f]))),
});

// Hashes produced by the exporters before AY instances were split (commit 419fb25f14): a single-AY song must not change.
// S98 retaken when the v3 device count at 0x1C was filled in (was 0 = one YM2608); the old bytes are kept below.
const BEFORE: Record<string, string> = { "psg":"9b4bbe475a4f36fc", "psgRescaled":"12c37a82fe189a10", "taym":"0ec15b8f02d40f77", "ym":"dd934436110f8272", "sndh":"500cea0095499045", "vgm":"e2eeeff3213244ee", "s98":"e5fe0b45f85d6b09", "zx":"4c4c1b37bca6b32b" };

describe('single-AY exports are unchanged by the TurboSound split', () => {
  it('matches the pre-split bytes with and without a slot tag', () => {
    expect(exportsOf(batchesToRegisterWrites(song()))).toEqual(BEFORE);
    expect(exportsOf(batchesToRegisterWrites(song(0)))).toEqual(BEFORE);
  });

  it('S98 differs from the pre-count golden only in the device count at 0x1C', () => {
    const v = exportToS98(batchesToRegisterWrites(song()));
    expect(new DataView(v.buffer).getUint32(0x1C, true)).toBe(1);
    const old = v.slice(); old.set([0, 0, 0, 0], 0x1C);
    expect(sha(old)).toBe('fdb858d0672787b0');
    expect(readS98Header(v.buffer as ArrayBuffer).devices).toEqual([{ type: 1, clock: 2000000 }]);
  });
});

describe('TurboSound: two AY instances', () => {
  const single = batchesToRegisterWrites(song(0));
  const turbo = batchesToRegisterWrites([...song(0), ...song(1, 7)]);

  it('tags the second AY with chip index 1 in the port bits above 0x1FF', () => {
    const second = turbo.slice(single.length);
    expect(second.every((w) => w.port >> 9 === 1 && (w.port & 0x1FF) < 14)).toBe(true);
  });

  it('single-AY formats export the first chip only, never a mix', () => {
    expect(exportToPSG(turbo)).toEqual(exportToPSG(single));
    expect(exportToYM(turbo, { title: 't' })).toEqual(exportToYM(single, { title: 't' }));
    expect(exportToSNDH(turbo, { title: 't' })).toEqual(exportToSNDH(single, { title: 't' }));
  });

  it('TAYM writes two AY records with PSG0 and PSG1 of one frame count', () => {
    const t = exportToTAYM(turbo, { ayClock: 1773400 });
    const dv = new DataView(t.buffer);
    const chunks = new Map<string, Uint8Array>();
    for (let o = 16; o < t.length; o += 8 + dv.getUint32(o + 4, true)) {
      chunks.set(String.fromCharCode(...t.slice(o, o + 4)), t.slice(o + 8, o + 8 + dv.getUint32(o + 4, true)));
    }
    const trak = chunks.get('TRAK')!, chip = chunks.get('CHIP')!;
    expect(trak[12]).toBe(2);
    expect(chip.length).toBe(64);
    expect(String.fromCharCode(...chip.slice(24, 28), ...chip.slice(56, 60))).toBe('PSG0PSG1');
    expect(chip[4]).toBe(1); expect(chip[36]).toBe(1);
    // each stream decodes to frame_count frames: count FF (1) and FE n (4n) frame markers
    const frames = (p: Uint8Array) => {
      let n = 0;
      for (let i = 16; i < p.length - 1;) {
        if (p[i] === 0xFF) { n++; i++; } else if (p[i] === 0xFE) { n += 4 * p[i + 1]; i += 2; } else i += 2;
      }
      return n;
    };
    const fc = new DataView(trak.buffer, trak.byteOffset).getUint32(4, true);
    expect(frames(chunks.get('PSG0')!)).toBe(fc);
    expect(frames(chunks.get('PSG1')!)).toBe(fc);
    // PSG0 is the single-chip stream
    expect(chunks.get('PSG0')!.slice(0, -1)).toEqual(exportToTAYMStream(single));
  });

  it('VGM sets the dual-chip clock bit and addresses the second AY with register bit 0x80', () => {
    const v = exportToVGM(turbo, { ayClock: 1773400 });
    const dv = new DataView(v.buffer);
    expect(dv.getUint32(0x74, true)).toBe((1773400 | 0x40000000) >>> 0);
    const regs: number[] = [];
    for (let i = 0; i + 2 < v.length; i++) if (v[i] === 0xA0) regs.push(v[i + 1]);
    expect(regs.some((r) => r >= 0x80 && r < 0x8E)).toBe(true);
    expect(new DataView(exportToVGM(single, { ayClock: 1773400 }).buffer).getUint32(0x74, true)).toBe(1773400);
  });
  it('TAYM takes each CHIP record clock and YM2149 flag from its own chip', () => {
    const t = exportToTAYM(turbo, { ayClock: 1773400, ym2149: false, ayClock2: 1000000, ym2149Chip2: true });
    const dv = new DataView(t.buffer);
    let o = 16;
    while (String.fromCharCode(...t.slice(o, o + 4)) !== 'CHIP') o += 8 + dv.getUint32(o + 4, true);
    const c = o + 8;
    expect([dv.getUint32(c, true), t[c + 5], dv.getUint32(c + 32, true), t[c + 37]]).toEqual([1773400, 0, 1000000, 1]);
    expect(String.fromCharCode(...t.slice(c + 40, c + 46))).toBe('YM2149');
  });

  it('S98 writes the second AY as its own device with its own clock and command byte 0x02', () => {
    const v = exportToS98(turbo, { ayClock: 1773400, ayClock2: 2000000 });
    const dv = new DataView(v.buffer);
    // device table at 0x20: two YM2149-type (1) entries, then the type-0 terminator
    expect([dv.getUint32(0x20, true), dv.getUint32(0x24, true), dv.getUint32(0x30, true), dv.getUint32(0x34, true), dv.getUint32(0x40, true)])
      .toEqual([1, 1773400, 1, 2000000, 0]);
    expect(dv.getUint32(0x1C, true)).toBe(2);
    expect(readS98Header(v.buffer as ArrayBuffer).devices).toEqual([{ type: 1, clock: 1773400 }, { type: 1, clock: 2000000 }]);
    // walk the dump: commands 0x00 (device 0) and 0x02 (device 1); each stream equals its chip's own S98 dump
    const dump = (b: Uint8Array) => {
      const d = new DataView(b.buffer);
      const per = new Map<number, number[]>();
      for (let i = d.getUint32(0x14, true); b[i] !== 0xFD;) {
        if (b[i] === 0xFF) i++; else if (b[i] === 0xFE) i += 5;
        else { const k = per.get(b[i]) ?? []; k.push(b[i + 1], b[i + 2]); per.set(b[i], k); i += 3; }
      }
      return per;
    };
    const both = dump(v);
    expect([...both.keys()].sort()).toEqual([0, 2]);
    expect(both.get(0)).toEqual(dump(exportToS98(single)).get(0));
    const secondOnly = turbo.slice(single.length).map((w) => ({ ...w, port: w.port & 0x1FF }));
    expect(both.get(2)).toEqual(dump(exportToS98(secondOnly)).get(0));
  });

  it('reads the second AY clock and YM2149 flag from the song\'s second AY8910 system entry', () => {
    const native = { chipIds: [FurnaceDispatchPlatform.POKEY, FurnaceDispatchPlatform.AY8910, FurnaceDispatchPlatform.AY8910], chipFlags: ['', 'clockSel=3', 'clockSel=5\nchipType=1'] };
    expect([nativeAyClock(native), nativeAyClock(native, 1), nativeAyClock(native, 2)]).toEqual([2000000, 1000000, undefined]);
    expect([nativeAyYm2149(native), nativeAyYm2149(native, 1)]).toEqual([false, true]);
  });
});

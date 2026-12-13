import { describe, it, expect } from 'vitest';
import { exportToVGM, type RegisterWrite } from '../VGMExporter';
import { exportToS98 } from '../S98Exporter';
import { FurnaceChipType } from '../../../engine/chips/FurnaceChipEngine';
import { furnaceAyClock, nativeAyClock, nativePokeyNtsc, rescaleAyPeriod, rescaleAyWrites } from '../../furnace/ayClock';
import { exportToSNDH, exportToYM } from '../SNDHExporter';
import { exportToPSG, exportToTAYM } from '../PSGExporter';
import { exportToSAP, canExportSAP } from '../SAPExporter';
import { getAvailableFormats } from '../ChipExporter';
import { FurnaceDispatchPlatform } from '../../../engine/furnace-dispatch/platforms';

const writes: RegisterWrite[] = [
  { timestamp: 0, chipType: FurnaceChipType.AY, port: 0, data: 0x40 },
  { timestamp: 882, chipType: FurnaceChipType.AY, port: 8, data: 0x0f },
];
const u32 = (b: Uint8Array, o: number) => new DataView(b.buffer, b.byteOffset).getUint32(o, true);

describe('AY clock from Furnace chipFlags', () => {
  it('maps clockSel, customClock and the AY8930 sel 15 fallback', () => {
    expect(furnaceAyClock('clockSel=4')).toBe(1500000);
    expect(furnaceAyClock(undefined)).toBeCloseTo(1789772.7, 0);
    expect(furnaceAyClock('clockSel=3\ncustomClock=1234567')).toBe(1234567);
    expect(furnaceAyClock('clockSel=15', true)).toBeCloseTo(1789772.7, 0);
  });

  it('halves the clock for a YM2149 with halfClock and for the Sunsoft 5B (ay.cpp CHIP_DIVIDER 16)', () => {
    expect(furnaceAyClock('clockSel=3\nchipType=1\nhalfClock=true')).toBe(1000000);
    expect(furnaceAyClock('clockSel=3\nchipType=1\nhalfClock=1')).toBe(1000000);
    expect(furnaceAyClock('clockSel=3\nchipType=1\nhalfClock=false')).toBe(2000000);
    expect(furnaceAyClock('clockSel=3\nchipType=1')).toBe(2000000);
    expect(furnaceAyClock('customClock=4000000\nchipType=1\nhalfClock=true')).toBe(2000000);
    expect(furnaceAyClock('clockSel=3\nchipType=0\nhalfClock=true')).toBe(2000000); // AY-3-8910 has no SEL pin
    expect(furnaceAyClock('clockSel=3\nchipType=2')).toBe(1000000);
    expect(nativeAyClock({ chipIds: [FurnaceDispatchPlatform.AY8910], chipFlags: ['clockSel=3\nchipType=1\nhalfClock=true'] })).toBe(1000000);
  });

  it('finds the AY8910 among native chips', () => {
    expect(nativeAyClock({ chipIds: [FurnaceDispatchPlatform.AY8910], chipFlags: ['clockSel=4'] })).toBe(1500000);
    expect(nativeAyClock({ chipIds: [], chipFlags: [] })).toBeUndefined();
  });

  it('writes the song AY clock into the VGM header', () => {
    expect(u32(exportToVGM(writes, { ayClock: 1500000 }), 0x74)).toBe(1500000);
    expect(u32(exportToVGM(writes), 0x74)).toBe(1789773);
  });

  it('writes the song AY clock into the S98 device table', () => {
    expect(u32(exportToS98(writes, { ayClock: 1500000 }), 0x24)).toBe(1500000);
    expect(u32(exportToS98(writes), 0x24)).toBe(2000000);
  });
});

describe('AY period rescale for raw-register players (SNDH, YM, PSG, TAYM, ZX tape)', () => {
  const hz = (clock: number, p: number) => clock / (16 * Math.max(1, p));
  it('keeps tone, noise and envelope Hz, rounds, and clamps at 12/5/16 bits', () => {
    expect(rescaleAyPeriod(254, 1500000, 2000000, 4095)).toBe(339); // 254*4/3 = 338.67
    expect(rescaleAyPeriod(3, 1789773, 1773400, 31)).toBe(3);
    expect(rescaleAyPeriod(4000, 1500000, 2000000, 4095)).toBe(4095);
    expect(rescaleAyPeriod(30, 1500000, 2000000, 31)).toBe(31);
    expect(rescaleAyPeriod(60000, 1500000, 2000000, 65535)).toBe(65535);
    expect(rescaleAyPeriod(1000, 2000000, 1500000, 65535)).toBe(750);
    for (let p = 20; p < 4096; p += 37) {
      const q = rescaleAyPeriod(p, 1789773, 2000000, 4095);
      if (q < 4095) expect(Math.abs(1200 * Math.log2(hz(2000000, q) / hz(1789773, p)))).toBeLessThan(1200 * Math.log2(1 + 0.5 / q) + 1e-9);
    }
  });
  it('rewrites both bytes of a period from the tracked source state, other registers pass through', () => {
    const AY = FurnaceChipType.AY;
    const src: RegisterWrite[] = [
      { timestamp: 0, chipType: AY, port: 0, data: 254 }, { timestamp: 0, chipType: AY, port: 1, data: 0 },
      { timestamp: 0, chipType: AY, port: 6, data: 0xE0 | 30 }, { timestamp: 0, chipType: AY, port: 8, data: 15 },
      { timestamp: 0, chipType: AY, port: 11, data: 0x34 }, { timestamp: 0, chipType: AY, port: 12, data: 0x12 },
      { timestamp: 0, chipType: FurnaceChipType.OPN2, port: 0, data: 254 },
    ];
    const out = rescaleAyWrites(src, 1500000, 2000000, AY);
    const last = (port: number) => out.filter((w) => w.chipType === AY && w.port === port).at(-1)?.data;
    expect(last(0)! | (last(1)! << 8)).toBe(339);
    expect(last(6)).toBe(31);
    expect(last(8)).toBe(15);
    expect(last(11)! | (last(12)! << 8)).toBe(Math.round(0x1234 * 4 / 3));
    expect(out.find((w) => w.chipType === FurnaceChipType.OPN2)?.data).toBe(254);
    expect(rescaleAyWrites(src, 2000000, 2000000, AY)).toEqual(src);
  });
  it('SNDH frames carry the 2 MHz period, YM6 carries the song clock, PSG the 1.7734 MHz period', () => {
    const w: RegisterWrite[] = [{ timestamp: 0, chipType: FurnaceChipType.AY, port: 0, data: 254 }, { timestamp: 0, chipType: FurnaceChipType.AY, port: 1, data: 0 }];
    const sndh = exportToSNDH(w, { ayClock: 1500000 });
    const frame = [339 & 0xFF, 339 >> 8, 0, 0];
    expect(sndh.some((_, i) => frame.every((b, k) => sndh[i + k] === b))).toBe(true);
    expect(new DataView(exportToYM(w, { ayClock: 1500000 }).buffer).getUint32(22, false)).toBe(1500000);
    const psg = exportToPSG(w, { ayClock: 1500000 });
    expect([...psg.slice(17, 21)]).toEqual([0, Math.round(254 * 1773400 / 1500000) & 0xFF, 1, Math.round(254 * 1773400 / 1500000) >> 8]);
    expect([...exportToPSG(w).slice(17)]).toEqual([0, 254]); // unknown clock: raw, as before (reg 1 = 0 is unchanged, not sent)
  });
  it('a 1 MHz song doubles its periods for the 2 MHz ST; a 2 MHz song is byte-identical to the raw export', () => {
    const w: RegisterWrite[] = [
      { timestamp: 0, chipType: FurnaceChipType.AY, port: 0, data: 254 }, { timestamp: 0, chipType: FurnaceChipType.AY, port: 1, data: 0 },
      { timestamp: 0, chipType: FurnaceChipType.AY, port: 6, data: 10 }, { timestamp: 0, chipType: FurnaceChipType.AY, port: 11, data: 0x00 },
      { timestamp: 0, chipType: FurnaceChipType.AY, port: 12, data: 0x10 },
    ];
    const has = (b: Uint8Array, seq: number[]) => b.some((_, i) => seq.every((v, k) => b[i + k] === v));
    // ST frame order: regs 0..13; 1 MHz -> tone 508 (0x1FC), noise 20, envelope 0x2000
    expect(has(exportToSNDH(w, { ayClock: 1000000 }), [0xFC, 0x01, 0, 0, 0, 0, 20])).toBe(true);
    expect(has(exportToSNDH(w, { ayClock: 1000000 }), [0x00, 0x20])).toBe(true);
    expect(exportToSNDH(w, { ayClock: 2000000 })).toEqual(exportToSNDH(w));
  });
});

/** Header text and the per-frame POKEY registers the TYPE B player writes (binary blocks -> memory -> stream at $1100). */
function sapParts(sap: Uint8Array): { head: string; data: number[] } {
  const bin = sap.findIndex((b, i) => b === 0xff && sap[i + 1] === 0xff) + 2;
  const head = new TextDecoder().decode(sap.slice(0, bin));
  const mem = new Uint8Array(0x10000);
  for (let o = bin; o < sap.length;) {
    if (sap[o] === 0xff && sap[o + 1] === 0xff) o += 2;
    const start = sap[o] | (sap[o + 1] << 8), end = sap[o + 2] | (sap[o + 3] << 8);
    mem.set(sap.subarray(o + 4, o + 5 + end - start), start);
    o += 5 + end - start;
  }
  const width = head.includes('STEREO') ? 18 : 9;
  let p = 0x1100;
  const get = () => { const v = mem[p++]; if (p === 0xd000) p = 0xd800; return v; };
  const regs = new Array(width).fill(0);
  const data: number[] = [];
  for (let n = get(); n !== 0xff; n = get()) {
    for (let i = 0; i < n; i++) { const r = get(); regs[r < 0x10 ? r : r - 0x10 + 9] = get(); }
    data.push(...regs);
  }
  return { head, data };
}

describe('SAP timing from the Furnace POKEY clockSel', () => {
  it('clockSel 0 (Furnace default) is NTSC, 1 is PAL, no POKEY is undefined', () => {
    const P = FurnaceDispatchPlatform.POKEY;
    expect(nativePokeyNtsc({ chipIds: [P] })).toBe(true);
    expect(nativePokeyNtsc({ chipIds: [P], chipFlags: ['clockSel=1'] })).toBe(false);
    expect(nativePokeyNtsc({ chipIds: [FurnaceDispatchPlatform.AY8910] })).toBeUndefined();
  });

  const ticks: RegisterWrite[] = [
    { timestamp: 0, chipType: FurnaceChipType.POKEY, port: 0, data: 0x10 },
    { timestamp: 735, chipType: FurnaceChipType.POKEY, port: 0, data: 0x20 }, // tick 1 of a 60 Hz song
  ];

  it('a 60 Hz NTSC song (combat_vehicle_pokey.fur: clockSel 0, hz 60) keeps the default frame and no FASTPLAY', () => {
    const sap = exportToSAP(ticks, { ntsc: true, tickHz: 60, date: '2026' });
    expect([...sap]).toEqual([...exportToSAP(ticks, { ntsc: true, date: '2026' })]);
    expect(sapParts(sap).head).toContain('NTSC');
    expect(sapParts(sap).head).not.toContain('FASTPLAY');
  });

  it('a 60 Hz song on a PAL POKEY gets FASTPLAY 259 and one frame per tick, so tick 1 is not folded into frame 0', () => {
    const { head, data } = sapParts(exportToSAP(ticks, { tickHz: 60 }));
    expect(head).toContain('FASTPLAY 259'); // 1773447 / 114 / 60
    expect(head).not.toContain('NTSC');
    expect(data.length).toBe(2 * 9);
    expect([data[0], data[9]]).toEqual([0x10, 0x20]);
  });

  it('a 50 Hz song on an NTSC POKEY (314 lines/tick > 312) plays each tick twice at FASTPLAY 157', () => {
    const w: RegisterWrite[] = [ticks[0], { ...ticks[1], timestamp: 882 }];
    const { head, data } = sapParts(exportToSAP(w, { ntsc: true, tickHz: 50 }));
    expect(head).toContain('FASTPLAY 157');
    expect(data.length).toBe(3 * 9); // 100 Hz frames: tick 1 starts at frame 2
    expect([data[0], data[9], data[18]]).toEqual([0x10, 0x10, 0x20]);
  });
});

describe('SAP picks POKEY writes', () => {
  const pokey: RegisterWrite[] = [
    { timestamp: 0, chipType: FurnaceChipType.POKEY, port: 0, data: 0x55 },
    { timestamp: 0, chipType: FurnaceChipType.POKEY, port: 1, data: 0xaf },
    { timestamp: 882, chipType: FurnaceChipType.POKEY, port: 8, data: 0x01 },
  ];
  const other: RegisterWrite[] = [
    { timestamp: 0, chipType: FurnaceChipType.AY, port: 0, data: 0x11 },
    { timestamp: 441, chipType: FurnaceChipType.AY, port: 1, data: 0x22 },
  ];
  it('ignores other chips when POKEY writes exist', () => {
    expect(canExportSAP(pokey)).toBe(true);
    expect([...exportToSAP([...pokey, ...other])]).toEqual([...exportToSAP(pokey)]);
  });
  it('a TIA-only capture is not offered SAP and never lands in POKEY registers', () => {
    const tia = pokey.map((w) => ({ ...w, chipType: FurnaceChipType.TIA }));
    expect(canExportSAP(tia)).toBe(false);
    expect(canExportSAP(other)).toBe(false);
    expect(getAvailableFormats(tia)).not.toContain('sap');
    expect(getAvailableFormats(tia)).toContain('tiuna');
    expect(getAvailableFormats(pokey)).toContain('sap');
    expect(sapParts(exportToSAP([...tia, ...other])).data).toEqual(new Array(9).fill(0)); // one silent frame, no TIA/AY bytes
  });
  it('POKEY output bytes are unchanged (mono, 9-byte frames)', () => {
    expect(sapParts(exportToSAP(pokey)).data).toEqual([0x55, 0xaf, 0, 0, 0, 0, 0, 0, 0, 0x55, 0xaf, 0, 0, 0, 0, 0, 0, 0x01]);
  });
  it('a second POKEY (port bit 0x10) makes a STEREO file with 18-byte frames, chip 2 in bytes 9-17', () => {
    const second: RegisterWrite[] = [
      { timestamp: 0, chipType: FurnaceChipType.POKEY, port: 0x10, data: 0x33 },
      { timestamp: 882, chipType: FurnaceChipType.POKEY, port: 0x18, data: 0x40 },
    ];
    const { head, data } = sapParts(exportToSAP([...pokey, ...second]));
    expect(head).toContain('STEREO');
    expect(data.length).toBe(2 * 18); // 882 samples = frame 1 at 50 Hz
    expect(data.slice(0, 9)).toEqual([0x55, 0xaf, 0, 0, 0, 0, 0, 0, 0]); // first chip untouched by the second
    expect(data.slice(9, 18)).toEqual([0x33, 0, 0, 0, 0, 0, 0, 0, 0]);
    expect(data[18 + 8]).toBe(0x01);
    expect(data[18 + 17]).toBe(0x40);
    // single POKEY stays mono
    expect(new TextDecoder().decode(exportToSAP(pokey))).not.toContain('STEREO');
  });
});

describe('TAYM states the song clock', () => {
  it('writes CHIP.clock_hz = song AY clock and keeps raw periods', () => {
    const t = exportToTAYM(writes, { ayClock: 2000000 });
    const dv = new DataView(t.buffer);
    let chip = -1, psg = -1;
    for (let o = 16; o < t.length; o += 8 + dv.getUint32(o + 4, true)) {
      const tag = String.fromCharCode(...t.slice(o, o + 4));
      if (tag === 'CHIP') chip = o + 8;
      if (tag === 'PSG0') psg = o + 8;
    }
    expect(u32(t, chip)).toBe(2000000);
    // first frame sets reg 0 = 0x40 unscaled
    const body = [...t.slice(psg + 16)];
    expect(body.slice(0, 4)).toEqual([0xFF, 0x00, 0x40, ...body.slice(3, 4)]);
  });
});

describe('AY8930-only captures', () => {
  it('are offered VGM but not the plain-AY formats (SNDH, YM, PSG, TAYM, S98)', () => {
    const ay8930: RegisterWrite[] = [{ timestamp: 0, chipType: FurnaceChipType.AY8930, port: 0, data: 0x10 }];
    const f = getAvailableFormats(ay8930);
    expect(f).toContain('vgm');
    for (const x of ['sndh', 'ym', 'psg', 'taym', 's98'] as const) expect(f).not.toContain(x);
  });
});

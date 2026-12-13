import { describe, it, expect } from 'vitest';
import { createHash } from 'node:crypto';
import { batchesToRegisterWrites, type DispatchRegBatch } from '../dispatchRegCapture';
import { exportToVGM, type RegisterWrite } from '../VGMExporter';
import { exportToPSG, exportToTAYM } from '../PSGExporter';
import { exportToSNDH, exportToYM } from '../SNDHExporter';
import { exportToS98 } from '../S98Exporter';
import { captureToFrames, encodeFrames } from '../zx/zxAyStream';
import { FurnaceDispatchPlatform } from '../../../engine/furnace-dispatch/platforms';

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
  sndh: sha(exportToSNDH(w, { title: 't', composer: 'c', ayClock: 2000000 })),
  vgm: sha(exportToVGM(w, { ayClock: 1773400 })),
  s98: sha(exportToS98(w)),
  zx: sha(Uint8Array.from(encodeFrames(captureToFrames(w, RATE)).flatMap((f) => [...f]))),
});

// Hashes produced by the exporters before AY instances were split (commit 419fb25f14): a single-AY song must not change.
const BEFORE: Record<string, string> = { "psg":"9b4bbe475a4f36fc", "psgRescaled":"12c37a82fe189a10", "taym":"0ec15b8f02d40f77", "ym":"dd934436110f8272", "sndh":"500cea0095499045", "vgm":"e2eeeff3213244ee", "s98":"fdb858d0672787b0", "zx":"4c4c1b37bca6b32b" };

describe('single-AY exports are unchanged by the TurboSound split', () => {
  it('matches the pre-split bytes with and without a slot tag', () => {
    expect(exportsOf(batchesToRegisterWrites(song()))).toEqual(BEFORE);
    expect(exportsOf(batchesToRegisterWrites(song(0)))).toEqual(BEFORE);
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
});

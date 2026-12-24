/**
 * QUARTET-INSTR-WASM: quartet-wasm decodes a Quartet PSG 14-byte instrument definition into Furnace AY
 * macros, checked against the bytes of horror zombies from crypt.sqt (instrument 0 at 0x778:
 * f0 04 081f 0001 fe 00 ff 63 08 06 00 03 - tone, length 240, sweep step 1 down every 3 frames,
 * restart every 4 frames, volume sequence 8 at speed 6).
 */
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { readFileSync } from 'fs';
import { resolve } from 'path';
import { installWasmNodeFetch } from './helpers/dwNodeFetch';
import { decodeQuartetPsgInstruments } from '../formats/QuartetPsgInstrWasm';
import { quartetInstrumentOffsets } from '../formats/quartetPsgGrid';
import { parseQuartetFile } from '../formats/QuartetParser';

const FILE = resolve(__dirname, '../../../../public/data/songs/quartet-psg/horror zombies from crypt.sqt');
const buf = new Uint8Array(readFileSync(FILE));
const u16 = (p: number) => (buf[p] << 8) | buf[p + 1];

let restore: () => void;
beforeAll(() => { restore = installWasmNodeFetch('quartet', 'Quartet'); });
afterAll(() => restore());

describe('Quartet PSG instrument macros (quartet-wasm)', () => {
  it('decodes instrument 0 of horror zombies from crypt.sqt as the file bytes say', async () => {
    const def = quartetInstrumentOffsets(buf)[0];
    expect(def).toBe(0x778);
    const [d] = await decodeQuartetPsgInstruments(buf, [def]);
    expect(d).not.toBeNull();
    const ins = d!;
    // mixer 0xfe = tone only; flags 0 = no octave down, not held
    expect(buf[def + 6]).toBe(0xfe);
    expect(ins.wave).toBe(1);
    expect(ins.octaveDown).toBe(false);
    // length byte 0xf0: 240 frames sounding, then the frame routine silences the voice; no loop
    expect(ins.volume.length).toBe(buf[def] + 1);
    expect(ins.volume[ins.volume.length - 1]).toBe(0);
    expect(ins.loop).toBe(-1);
    // volume sequence 8 from the word table at 0x916, one step per 6 frames (speed byte +11);
    // the note-on writes seq[0], the first step reads seq[0] again, and the note-on call already runs the first frame
    // (quartetPsgTickExactUade.test.ts)
    const seq = u16(0x916 + 2 * buf[def + 10]);
    expect(seq).toBe(0x9a7);
    const speed = buf[def + 11];
    expect(ins.volume.slice(0, 2 * speed - 1)).toEqual(Array(2 * speed - 1).fill(buf[seq] & 15));
    expect(ins.volume[2 * speed - 1]).toBe(buf[seq + 1] & 15);
    // direction 0xff: period grows by the step word (1) every rate (3) frames, reset each restart (+1 = 4 frames)
    const step = u16(def + 4), rate = buf[def + 13], interval = buf[def + 1];
    expect([step, rate, interval]).toEqual([1, 3, 4]);
    expect(ins.period.slice(0, 8)).toEqual([0, 0, 1, 1, 0, 1, 1, 1]);
    // the rate counter is not reset by a restart, so a 4-frame restart window can hold two moves of a 3-frame rate
    expect(Math.max(...ins.period)).toBe(2 * step);
  });

  it('puts the decoded macros on the imported instrument', async () => {
    const song = await parseQuartetFile(buf.buffer.slice(0) as ArrayBuffer, 'horror zombies from crypt.sqt');
    const offsets = quartetInstrumentOffsets(buf);
    expect(song.instruments.length).toBeGreaterThan(0);
    for (const ins of song.instruments) {
      const macros = ins.furnace!.macros;
      expect(macros[0].code).toBe(0); // volume sequence first
      // wave macro = mixer byte +6 of this instrument's definition: bit 0 clear = tone, bit 3 clear = noise
      const mixer = buf[offsets[ins.id - 1] + 6];
      const wave = (mixer & 1 ? 0 : 1) | (mixer & 8 ? 0 : 2);
      expect(macros.find(m => m.code === 3)!.data).toEqual([wave]);
    }
  });
});

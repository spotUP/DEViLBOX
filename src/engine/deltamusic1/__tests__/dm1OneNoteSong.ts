import { readFileSync } from 'node:fs';

const SYNTH = 1; // 448 bytes of waves: 14 waves of 32 bytes

/** crusaders1.dm with one long note of a synth instrument on channel 1; wave n is a square of the given level. */
export function dm1OneNoteSong(note: number, table: number[], levels: Record<number, number>): ArrayBuffer {
  const data = new Uint8Array(readFileSync('public/data/songs/delta-music/crusaders1.dm'));
  const view = new DataView(data.buffer, data.byteOffset);
  const section = (n: number) => { let at = 104; for (let i = 0; i < n; i++) at += view.getUint32(4 + i * 4); return at; };
  const blocks = section(4), inst = section(5 + SYNTH);
  data.fill(0, blocks, section(5));
  data.set([SYNTH, note, 0, 0], blocks + data[section(0)] * 64);
  data.fill(0, inst, inst + 24);
  data[inst] = 64; // attack: full level at once
  data[inst + 8] = 64;
  view.setUint16(inst + 4, 0xffff); // sustain
  data.fill(0, inst + 30, inst + 78);
  data.set(table, inst + 30);
  data.fill(0, inst + 78, section(6 + SYNTH));
  for (const [wave, level] of Object.entries(levels)) {
    const at = inst + 78 + Number(wave) * 32;
    data.fill(level, at, at + 16);
    data.fill(256 - level, at + 16, at + 32);
  }
  return data.buffer.slice(data.byteOffset, data.byteOffset + data.byteLength) as ArrayBuffer;
}

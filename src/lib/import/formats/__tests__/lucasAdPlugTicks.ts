/**
 * The real player next to a LucasArts AdLib grid: the shipped AdPlug WASM plays the bytes, and every register it writes in
 * player update k must be what the cells of grid row k say. The model reads CELLS only, and the instruments they name.
 */
import type { TrackerCell } from '@/types';
import { noteValueToMidi } from '@/lib/tracker/noteValue';
import { joEffectsOf } from '../jesperOlsenCells';
import { CMF_FX } from '../cmfEffectGlyphs';
import type { LucasGrid } from '../lucasGrid';
import { adplugUpdates } from './cmfAdPlugTicks';

/** The chip's frequency numbers from C sharp up (mid.cpp), and the 11 registers of a sound in their order. */
const FNUMS = [0x16b, 0x181, 0x198, 0x1b0, 0x1ca, 0x1e5, 0x202, 0x220, 0x241, 0x263, 0x287, 0x2ae];
const REGISTERS = [0x20, 0x23, 0x40, 0x43, 0x60, 0x63, 0x80, 0x83, 0xe0, 0xe3];
/** my_midi_fm_vol_table of mididata.h. */
const LEVELS = [
  0, 11, 16, 19, 22, 25, 27, 29, 32, 33, 35, 37, 39, 40, 42, 43, 45, 46, 48, 49, 50, 51,
  53, 54, 55, 56, 57, 58, 59, 60, 61, 62, 64, 64, 65, 66, 67, 68, 69, 70, 71, 72, 73, 74,
  75, 75, 76, 77, 78, 79, 80, 80, 81, 82, 83, 83, 84, 85, 86, 86, 87, 88, 89, 89, 90, 91,
  91, 92, 93, 93, 94, 95, 96, 96, 97, 97, 98, 99, 99, 100, 101, 101, 102, 103, 103, 104, 104, 105,
  106, 106, 107, 107, 108, 109, 109, 110, 110, 111, 112, 112, 113, 113, 114, 114, 115, 115, 116, 117, 117, 118,
  118, 119, 119, 120, 120, 121, 121, 122, 122, 123, 123, 124, 124, 125, 125, 126, 126, 127,
];

export interface TickResult { notes: number; silent: number; checked: number; wrong: string[]; octaves: number[] }

export async function compareLucasWithAdPlug(bytes: Uint8Array, grid: Pick<LucasGrid, 'patterns' | 'sounds'>): Promise<TickResult> {
  const rows = grid.patterns.flatMap((p) => Array.from({ length: p.length }, (_, r) => p.channels.map((c) => c.rows[r])));
  const ticks = await adplugUpdates(bytes, rows.length - 1, 'song.laa');
  const regs = new Uint8Array(256);
  const on = new Array<boolean>(9).fill(false);
  const r: TickResult = { notes: 0, silent: 0, checked: 0, wrong: [], octaves: new Array<number>(8).fill(0) };
  const fx = (cell: TrackerCell, id: number): number | undefined => joEffectsOf(cell).find(([t]) => t === id)?.[1];
  if (rows[0].some((c) => c.note || joEffectsOf(c).length)) r.wrong.push('row 0 is not empty');

  // The last update meets the end of the song, and the player may go on into its start within the same update.
  for (let k = 1; k < rows.length - 1; k++) {
    const writes = ticks[k - 1], keyed = new Set<number>();
    const say = (text: string): void => { r.wrong.push(`update ${k}: ${text}`); };
    for (const [reg, v] of writes) {
      regs[reg] = v;
      if (reg >= 0xb0 && reg <= 0xb8 && v & 0x20) keyed.add(reg - 0xb0);
    }
    rows[k].forEach((cell, ch) => {
      const velocity = fx(cell, CMF_FX.velocity);
      if (velocity !== undefined) {
        r.checked++;
        const shown = fx(cell, CMF_FX.noteByte), midi = noteValueToMidi(cell.note);
        const stored = shown ?? (midi ?? -100) + 12;
        const sound = grid.sounds[cell.instrument - 1] ?? [], op = Math.floor(ch / 3) * 8 + ch % 3;
        const expect = (reg: number, want: number): void => { if (regs[reg] !== want) say(`voice ${ch} register ${reg.toString(16)} is ${regs[reg]}, cell says ${want}`); };
        const heard = stored >= 25;
        const volume = fx(cell, CMF_FX.channelVolume) ?? 127;
        const loud = Math.trunc(Math.sqrt(LEVELS[Math.min(127, Math.trunc(volume * velocity / 128) * 2)]) * 11) * 2;
        const level = heard ? 63 - (loud >> 2) & 0xff : 0x3f;
        REGISTERS.forEach((reg, i) => { if (i !== 2 && i !== 3) expect(reg + op, sound[i]); });
        expect(0xc0 + ch, sound[10]);
        expect(0x43 + op, level);
        expect(0x40 + op, sound[10] & 1 ? level : sound[2]);
        if (heard) {
          r.notes++;
          if (midi !== null) r.octaves[Math.floor(midi / 12) - 1]++;
          const f = FNUMS[(stored - 25) % 12], block = Math.floor((stored - 25) / 12) & 7;
          expect(0xa0 + ch, f & 0xff);
          if ((regs[0xb0 + ch] & 0x1f) !== (f >> 8 | block << 2)) say(`voice ${ch} block ${regs[0xb0 + ch]}`);
          if (midi !== null) {
            // The octave of the grid is the octave of the frequency the chip makes.
            const hz = (((regs[0xb0 + ch] & 3) << 8) | regs[0xa0 + ch]) * 2 ** ((regs[0xb0 + ch] >> 2 & 7) - 20) * 49716;
            if (Math.abs(69 + 12 * Math.log2(hz / 440) - midi) > 0.5) say(`voice ${ch} sounds ${hz} Hz, the cell is MIDI note ${midi}`);
          }
          if (!keyed.has(ch)) say(`voice ${ch} is not keyed`);
          on[ch] = true;
        } else {
          // It takes the voice, which cuts a note there, and makes no sound itself.
          r.silent++;
          on[ch] = false;
        }
        keyed.delete(ch);
        if (fx(cell, CMF_FX.keyOff) !== undefined) on[ch] = false;
      } else if (cell.note) { r.checked++; on[ch] = false; }
      if ((regs[0xb0 + ch] & 0x20) !== (on[ch] ? 0x20 : 0)) say(`voice ${ch} key ${regs[0xb0 + ch] & 0x20}, cells ${on[ch]}`);
    });
    for (const v of keyed) say(`the player keys voice ${v}, no cell shows it`);
  }
  return r;
}

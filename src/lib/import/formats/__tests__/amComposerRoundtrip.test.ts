/**
 * AM-Composer (.amc): the grid is one row per step of the four note streams (AmComposerParser.ts).
 * Unedited export is byte-identical; an edited note rewrites its period; a typed note adds an entry and moves every
 * offset behind the note streams; a cleared note removes its entry. Effect streams show in the first effect column
 * and an edited, typed or cleared effect survives export + reload.
 * Fixtures: public/data/songs/amc (real modules). Unverified by ear.
 */
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'fs';
import { join } from 'path';
import { AMC_RAW_ARPEGGIO_EFFTYP, parseAmComposerFile, readAmComposer } from '../AmComposerParser';
import { exportAmComposer } from '@/lib/export/AmComposerExporter';
import { noteToPeriod } from '@/lib/amiga/periodNotes';

function load(file: string) {
  const b = readFileSync(join(process.cwd(), 'public/data/songs/amc', file));
  const ab = b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength) as ArrayBuffer;
  const song = parseAmComposerFile(ab, file);
  if (!song) throw new Error(`${file}: not parsed`);
  return { raw: new Uint8Array(ab), song };
}
const cellAt = (song: ReturnType<typeof load>['song'], ch: number, step: number) => song.patterns[Math.floor(step / 64)].channels[ch].rows[step % 64];

describe('AM-Composer step grid', () => {
  it.each(['krymini jingle 1.amc', 'krymini title.amc'])('%s exports byte-exact when unedited', async (file) => {
    const { raw, song } = load(file);
    expect(song.patterns.reduce((n, p) => n + p.length, 0)).toBe(readAmComposer(raw)!.steps);
    const out = await exportAmComposer(song);
    expect(out.warnings).toEqual([]);
    expect(Buffer.from(out.data).equals(Buffer.from(raw))).toBe(true);
  });

  it('writes an edited note, a typed note and a cleared note, and the saved module loads as edited', async () => {
    const { raw, song } = load('krymini jingle 1.amc');
    const before = readAmComposer(raw)!;
    const [first, second] = before.notes[0];
    expect(cellAt(song, 0, first.step).note).toBeGreaterThan(0);
    const empty = first.step + 1;
    expect(cellAt(song, 0, empty).note).toBe(0);

    const edited = cellAt(song, 0, first.step).note + 2;
    cellAt(song, 0, first.step).note = edited;
    Object.assign(cellAt(song, 0, empty), { note: 25, instrument: 2 });
    Object.assign(cellAt(song, 0, second.step), { note: 0, instrument: 0, volume: 0 });

    const out = await exportAmComposer(song);
    expect(out.warnings).toEqual([]);
    // one entry added, one removed: same size, but the streams moved inside
    expect(out.data.length).toBe(raw.length);
    const after = readAmComposer(out.data)!;
    expect(after.notes[0].slice(0, 2)).toEqual([
      { ...first, period: noteToPeriod(edited) },
      { step: empty, instrument: 2, volume: 64, period: noteToPeriod(25) },
    ]);
    expect(after.notes[0].length).toBe(before.notes[0].length);
    expect(after.notes[0][2]).toEqual(before.notes[0][2]);
    expect(after.notes.slice(1)).toEqual(before.notes.slice(1));

    const reloaded = parseAmComposerFile(out.data.buffer.slice(0) as ArrayBuffer, 'x.amc')!;
    expect(cellAt(reloaded, 0, first.step).note).toBe(edited);
    expect(cellAt(reloaded, 0, empty)).toMatchObject({ note: 25, instrument: 2 });
    expect(cellAt(reloaded, 0, second.step).note).toBe(0);
  });

  it('moves the effect streams and samples when the note streams grow', async () => {
    const { raw, song } = load('krymini jingle 1.amc');
    const before = readAmComposer(raw)!;
    const empty = before.notes[0][0].step + 1;
    Object.assign(cellAt(song, 0, empty), { note: 25, instrument: 1 });
    const out = await exportAmComposer(song);
    expect(out.data.length).toBe(raw.length + 6);
    const u32 = (b: Uint8Array, o: number) => new DataView(b.buffer, b.byteOffset).getUint32(o);
    for (const o of [0x14, 0x28, 0x2c, 0x30, 0x34, 0x48, 0x58, 0x68]) expect(u32(out.data, o)).toBe(u32(raw, o) + 6);
    // the "no loop" offset points into the header ($3C), in front of the streams: it stays
    expect(u32(out.data, 0x4e)).toBe(u32(raw, 0x4e));
    const sample = u32(raw, 0x48);
    expect(Buffer.from(out.data.subarray(sample + 6)).equals(Buffer.from(raw.subarray(sample)))).toBe(true);
  });

  it('shows the effect streams and writes an edited, a typed and a cleared effect', async () => {
    const { raw, song } = load('krymini title.amc');
    const before = readAmComposer(raw)!;
    const [slide, arp] = [before.effects[2][0], before.effects[1][0]];
    expect(slide.command).toBe(2);
    expect(arp.command).toBe(4);
    // slide delta $0020 up, arpeggio $11D/$D6/$B4 = +5/+8 semitones
    expect(cellAt(song, 2, slide.step)).toMatchObject({ effTyp: 0x01, eff: 0x20 });
    expect(cellAt(song, 1, arp.step)).toMatchObject({ effTyp: 0x00, eff: 0x58 });
    const empty = slide.step + 1;
    expect(cellAt(song, 2, empty)).toMatchObject({ effTyp: 0, eff: 0 });

    Object.assign(cellAt(song, 2, slide.step), { effTyp: 0x02, eff: 0x10 });
    Object.assign(cellAt(song, 2, empty), { effTyp: 0x0c, eff: 0x20 });
    Object.assign(cellAt(song, 1, arp.step), { effTyp: 0, eff: 0 });

    const out = await exportAmComposer(song);
    expect(out.warnings).toEqual([]);
    expect(out.data.length).toBe(raw.length + 6 - 20); // volume entry added, arpeggio entry removed
    const after = readAmComposer(out.data)!;
    expect(after.notes).toEqual(before.notes);
    expect([after.effects[0], after.effects[3]]).toEqual([before.effects[0], before.effects[3]]);
    expect(after.effects[1]).toEqual(before.effects[1].slice(1));
    const edited = after.effects[2].find((e) => e.step === slide.step)!;
    // delta -16, the hidden rate, ticks and start period kept
    expect(Array.from(edited.args)).toEqual([slide.args[0], 0xff, 0xf0, ...slide.args.slice(3)]);
    expect(after.effects[2].find((e) => e.step === empty)).toEqual({ step: empty, command: 3, args: Uint8Array.from([0, 0, 0x20]) });
    expect(after.effects[2].length).toBe(before.effects[2].length + 1);

    const reloaded = parseAmComposerFile(out.data.buffer.slice(0) as ArrayBuffer, 'x.amc')!;
    expect(cellAt(reloaded, 2, slide.step)).toMatchObject({ effTyp: 0x02, eff: 0x10 });
    expect(cellAt(reloaded, 2, empty)).toMatchObject({ effTyp: 0x0c, eff: 0x20 });
    expect(cellAt(reloaded, 1, arp.step)).toMatchObject({ effTyp: 0, eff: 0 });
    // the samples behind the streams moved with them
    const sample = new DataView(raw.buffer).getUint32(0x48);
    expect(Buffer.from(out.data.subarray(sample - 14)).equals(Buffer.from(raw.subarray(sample)))).toBe(true);
  });

  it('shows every arpeggio, J00 for periods that map to no note, and a cleared one stays cleared', async () => {
    for (const file of ['krymini jingle 1.amc', 'krymini title.amc']) {
      const { raw, song } = load(file);
      for (const [ch, list] of readAmComposer(raw)!.effects.entries()) {
        for (const e of list) expect(cellAt(song, ch, e.step).effTyp || cellAt(song, ch, e.step).eff, `${file} voice ${ch + 1} step ${e.step}`).toBeTruthy();
      }
    }
    const { raw, song } = load('krymini title.amc');
    const before = readAmComposer(raw)!;
    const arps = before.effects[2].filter((e) => e.command === 4);
    // voice 3: periods $8F, 0, $41F9 (and $97, $71, $C0C6) are not whole semitones up from the base
    expect(arps.map((e) => e.step)).toEqual([273, 275, 277, 279]);
    for (const e of arps) expect(cellAt(song, 2, e.step)).toMatchObject({ effTyp: AMC_RAW_ARPEGGIO_EFFTYP, eff: 0 });

    Object.assign(cellAt(song, 2, 273), { effTyp: 0, eff: 0 });
    Object.assign(cellAt(song, 2, 277), { effTyp: 0, eff: 0 });
    const out = await exportAmComposer(song);
    expect(out.warnings).toEqual([]);
    expect(out.data.length).toBe(raw.length - 2 * 20);
    const after = readAmComposer(out.data)!;
    expect(after.notes).toEqual(before.notes);
    expect(after.effects[2]).toEqual(before.effects[2].filter((e) => e.step !== 273 && e.step !== 277));
    const reloaded = parseAmComposerFile(out.data.buffer.slice(0) as ArrayBuffer, 'x.amc')!;
    expect(cellAt(reloaded, 2, 273)).toMatchObject({ effTyp: 0, eff: 0 });
    expect(cellAt(reloaded, 2, 275)).toMatchObject({ effTyp: AMC_RAW_ARPEGGIO_EFFTYP, eff: 0 });
    expect(cellAt(reloaded, 2, 277)).toMatchObject({ effTyp: 0, eff: 0 });
  });

  it('writes a typed set period and filter effect, and the saved module loads them back', async () => {
    const { raw, song } = load('krymini title.amc');
    const before = readAmComposer(raw)!;
    const taken = new Set(before.effects[0].map((e) => e.step));
    const [a, b] = [10, 11].map((s) => { let x = s; while (taken.has(x)) x += 2; return x; });
    const note = before.notes[0].map((n) => cellAt(song, 0, n.step).note).find((n) => n > 0 && noteToPeriod(n) > 0)!;
    Object.assign(cellAt(song, 0, a), { effTyp: 0x03, eff: note });
    Object.assign(cellAt(song, 0, b), { effTyp: 0x0e, eff: 0x01 });

    const out = await exportAmComposer(song);
    expect(out.warnings).toEqual([]);
    expect(out.data.length).toBe(raw.length + (3 + 3) + (3 + 1));
    const after = readAmComposer(out.data)!;
    const p = noteToPeriod(note);
    expect(after.effects[0].find((e) => e.step === a)).toEqual({ step: a, command: 1, args: Uint8Array.from([0, p >> 8, p & 0xff]) });
    expect(after.effects[0].find((e) => e.step === b)).toEqual({ step: b, command: 7, args: Uint8Array.from([1]) });
    expect(after.effects[0].length).toBe(before.effects[0].length + 2);
    const reloaded = parseAmComposerFile(out.data.buffer.slice(0) as ArrayBuffer, 'x.amc')!;
    expect(cellAt(reloaded, 0, a)).toMatchObject({ effTyp: 0x03, eff: note });
    expect(cellAt(reloaded, 0, b)).toMatchObject({ effTyp: 0x0e, eff: 0x01 });
  });
});

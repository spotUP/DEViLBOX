/**
 * TFMX (G5, G24): a note edit reaches the module and the module plays.
 *   - the encoder is the parser's inverse: a note cell typed without byte carriers encodes to a command word that decodes to the
 *     same note (the encoder was 24 semitones off the parser, so every typed note came out two octaves away after export);
 *   - the export is the module as loaded: unedited it is the file byte for byte (it was a from-scratch rebuild that dropped every
 *     pattern past 128), edited it differs only in the command words of the edited cells;
*   - a note typed on a row of the grid that is a wait command (F3 xx) becomes a note-with-wait command of the same wait, so the
 *     module keeps its size and timing (the TFMX worklet's live swap is measured in tfmxLiveSwap.test.ts).
 */
import { describe, it, expect, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { parseTFMXFile, tfmxCommandVoice, tfmxSetCommandVoice } from '../TFMXParser';
import { exportTFMX } from '@/lib/export/TFMXExporter';
import { setGridBaseline, baselineOf } from '@/lib/song/gridBaseline';
import { tfmxDescribeCell } from '@/components/tfmx/tfmxAdapter';

vi.mock('@/engine/ToneEngine', () => ({ getToneEngine: () => new Proxy({}, { get: () => () => Promise.resolve() }) }));

const FILE = 'public/data/songs/tfmx/mdat.hbtitle';
const buf = readFileSync(FILE);
const bytes = buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength) as ArrayBuffer;

describe('TFMX note edits', { timeout: 120000 }, () => {
  it('the encoder inverts the parser', async () => {
    const song = await parseTFMXFile(bytes.slice(0), 'mdat.hbtitle');
    const layout = song.uadePatternLayout!;
    let n = 0;
    song.patterns.forEach((pat) => pat.channels.forEach((ch) => ch.rows.forEach((cell) => {
      if (cell.note <= 0 || cell.note >= 97 || cell.effTyp === 0x03 || n > 300) return;
      const typed = { note: cell.note, instrument: cell.instrument, volume: cell.volume, effTyp: 0, eff: 0, effTyp2: 0, eff2: 0 };
      expect(layout.decodeCell!(layout.encodeCell!(typed as never)).note).toBe(cell.note);
      n++;
    })));
    expect(n, 'note cells checked (sentinel)').toBeGreaterThan(20);
  });

  it('FF (NOP) is not F3 (WAIT): its own grid code, name, and an FF byte back', async () => {
    const song = await parseTFMXFile(bytes.slice(0), 'mdat.hbtitle');
    const layout = song.uadePatternLayout!;
    const nop = layout.decodeCell!(new Uint8Array([0xFF, 0x00, 0x00, 0x00]));
    const wait = layout.decodeCell!(new Uint8Array([0xF3, 0x02, 0x00, 0x00]));
    expect(nop.effTyp).not.toBe(wait.effTyp);
    expect(tfmxDescribeCell(nop, 0)?.name).toBe('NOP (FF)');
    expect(tfmxDescribeCell(wait, 0)?.name).toBe('WAIT (F3)');
    // Grid cells carry no byte carriers: the canonical derivation must still give FF, not F3.
    const bare = (c: typeof nop) => ({ ...c, period: undefined, pan: undefined, cutoff: undefined }) as never;
    expect(layout.encodeCell!(bare(nop))[0]).toBe(0xFF);
    expect(layout.encodeCell!(bare(wait))[0]).toBe(0xF3);
  });

  it('FD (FLAG) is not F0 (END): its own grid code, name, and an FD byte back', async () => {
    const layout = (await parseTFMXFile(bytes.slice(0), 'mdat.hbtitle')).uadePatternLayout!;
    const flag = layout.decodeCell!(new Uint8Array([0xFD, 0x03, 0x00, 0x00]));
    const end = layout.decodeCell!(new Uint8Array([0xF0, 0x00, 0x00, 0x00]));
    expect(flag.effTyp).not.toBe(end.effTyp);
    expect(tfmxDescribeCell(flag, 0)?.name).toBe('FLAG (FD)');
    const bare = (c: typeof flag) => ({ ...c, period: undefined, pan: undefined, cutoff: undefined }) as never;
    expect(Array.from(layout.encodeCell!(bare(flag)))).toEqual([0xFD, 0x03, 0x00, 0x00]);
  });

  it('F4 (STOP) is not F6 (VIBR): its own grid code, name, and an F4 byte back', async () => {
    const layout = (await parseTFMXFile(bytes.slice(0), 'mdat.hbtitle')).uadePatternLayout!;
    const stop = layout.decodeCell!(new Uint8Array([0xF4, 0x00, 0x00, 0x00]));
    expect(stop.effTyp).not.toBe(0x04);
    expect(tfmxDescribeCell(stop, 0)?.name).toBe('STOP (F4)');
    expect(tfmxDescribeCell({ note: 0, effTyp: 0x04, eff: 0x23 }, 0)?.name).toBe('VIBR (F6)');
    const bare = (c: typeof stop) => ({ ...c, period: undefined, pan: undefined, cutoff: undefined }) as never;
    expect(layout.encodeCell!(bare(stop))[0]).toBe(0xF4);
  });

  it('FA (FADE) is not F7 (ENVE, grid code 0x0A): its own grid code, name, and an FA byte back', async () => {
    const layout = (await parseTFMXFile(bytes.slice(0), 'mdat.hbtitle')).uadePatternLayout!;
    const fade = layout.decodeCell!(new Uint8Array([0xFA, 0x05, 0x00, 0x40]));
    expect(fade.effTyp).not.toBe(0x0A);
    expect(tfmxDescribeCell(fade, 0)?.name).toBe('FADE (FA)');
    expect(tfmxDescribeCell({ note: 0, effTyp: 0x0A, eff: 0x40 }, 0)?.name).toBe('ENVE (F7)');
    const bare = (c: typeof fade) => ({ ...c, period: undefined, pan: undefined, cutoff: undefined }) as never;
    expect(layout.encodeCell!(bare(fade))[0]).toBe(0xFA);
  });

  it('every pattern command F0-FF gets a distinct grid code and exports back to its own command byte', async () => {
    const layout = (await parseTFMXFile(bytes.slice(0), 'mdat.hbtitle')).uadePatternLayout!;
    const bare = (c: object) => ({ ...c, period: undefined, pan: undefined, cutoff: undefined }) as never;
    const keys = new Map<string, number>();
    for (let b0 = 0xF0; b0 <= 0xFF; b0++) {
      const cell = layout.decodeCell!(new Uint8Array([b0, 0x01, 0x00, 0x00]));
      const key = `${cell.note}:${cell.effTyp}`;
      expect(keys.get(key), `F${(b0 & 0xF).toString(16).toUpperCase()} shares a grid code with another command`).toBeUndefined();
      keys.set(key, b0);
      expect(layout.encodeCell!(bare(cell))[0], `F${(b0 & 0xF).toString(16).toUpperCase()} exports as itself`).toBe(b0);
    }
  });

  it('exported unedited it is the file; a note on a wait row keeps the size and the wait', async () => {
    const song = await parseTFMXFile(bytes.slice(0), 'mdat.hbtitle') as unknown as Parameters<typeof exportTFMX>[0];
    (song as { tfmxFileData?: ArrayBuffer }).tfmxFileData = bytes.slice(0);
    setGridBaseline(baselineOf(song.patterns));
    const same = new Uint8Array(await (await exportTFMX(song)).data.arrayBuffer());
    expect(same.length).toBe(bytes.byteLength);
    expect(same.every((v, i) => v === new Uint8Array(bytes)[i]), 'unedited export is the module').toBe(true);

    // A wait row (F3 xx) of the first patterns: the cell shows the speed/wait effect and no note.
    const layout = song.uadePatternLayout!;
    let at: { p: number; ch: number; row: number } | null = null;
    outer: for (let p = 0; p < 4; p++) for (let ch = 0; ch < 4; ch++) {
      const rows = song.patterns[p]?.channels[ch]?.rows ?? [];
      for (let row = 1; row < rows.length; row++) {
        const off = layout.getCellFileOffset!(p, row, ch);
        if (off >= 0 && new Uint8Array(bytes)[off] === 0xf3 && rows[row].note === 0) { at = { p, ch, row }; break outer; }
      }
    }
    expect(at, 'a wait row in the first patterns').not.toBeNull();
    const above = song.patterns[at!.p].channels[at!.ch].rows.slice(0, at!.row).reverse().find((c) => c.note > 0 && c.note < 97)!;
    const cell = song.patterns[at!.p].channels[at!.ch].rows[at!.row];
    song.patterns[at!.p].channels[at!.ch].rows[at!.row] = { ...cell, note: above.note, instrument: above.instrument, period: undefined, pan: undefined, cutoff: undefined, resonance: undefined };
    const out = await exportTFMX(song);
    expect(out.warnings, out.warnings.join(';')).toEqual([]);
    const grown = new Uint8Array(await out.data.arrayBuffer());
    expect(grown.length).toBe(bytes.byteLength);
    const off = layout.getCellFileOffset!(at!.p, at!.row, at!.ch);
    expect(grown[off] & 0x80, 'a note with wait').toBe(0x80);
    expect(grown[off + 3], 'the wait of the F3 it replaced').toBe(new Uint8Array(bytes)[off + 1] + 1);
    const back = await parseTFMXFile(grown.slice().buffer as ArrayBuffer, 'mdat.hbtitle');
    expect(back.patterns[at!.p].channels[at!.ch].rows[at!.row].note).toBe(above.note);
    // The column is the voice: the command names the Paula voice of the column it was typed in (it was voice 0 whatever the column).
    expect(tfmxCommandVoice(grown, off, false), `a note typed in column ${at!.ch} plays on voice ${at!.ch}`).toBe(at!.ch);
    // Typed in the last column, and in a 7-voice song (voice 3 = command nibble 4, voice 7 = nibble 3).
    const layout4 = layout.encodeCell(song.patterns[at!.p].channels[at!.ch].rows[at!.row], undefined, 3);
    expect(tfmxCommandVoice(layout4, 0, false)).toBe(3);
    expect(tfmxCommandVoice(tfmxSetCommandVoice(new Uint8Array([0x10, 0, 0, 0]), 3, true), 0, true)).toBe(3);
    expect(tfmxCommandVoice(tfmxSetCommandVoice(new Uint8Array([0x10, 0, 0, 0]), 7, true), 0, true)).toBe(7);

  });

  // Song 31 of this file is steps 68-79; step 68 goes to step 8 (EFFE 0001), whose patterns the grid left out.
  it('a note in a step the song goes to outside its own steps is written to a pattern of that step', async () => {
    const name = 'mdat.turrican 2 level 1-desert';
    const file = new Uint8Array(readFileSync(`public/data/songs/tfmx/${name}`));
    const song = parseTFMXFile(file.slice().buffer as ArrayBuffer, name, 30);
    song.tfmxFileData = file.slice().buffer as ArrayBuffer;
    setGridBaseline(baselineOf(song.patterns));
    const p = song.tfmxNative!.gridSteps.indexOf(8);
    expect(p, 'step 8 is in the grid').toBeGreaterThan(-1);
    const cells = song.patterns[p].channels.flatMap((channel, ch) => channel.rows.map((cell, row) => ({ cell, ch, row, off: song.uadePatternLayout!.getCellFileOffset!(p, row, ch) })));
    const { cell, ch, row, off } = cells.find((c) => c.off >= 0 && c.cell.note > 1 && c.cell.note < 97)!;
    // the command stands in a pattern that the bytes of step 8 name
    const u32 = (at: number) => new DataView(file.buffer, file.byteOffset).getUint32(at);
    const trackstep = (u32(0x1d0) || 0x800) + 8 * 16, pointers = u32(0x1d4) || 0x400;
    const starts = [0, 2, 4, 6, 8, 10, 12, 14].map((i) => file[trackstep + i]).filter((pattern) => pattern < 0x80).map((pattern) => u32(pointers + pattern * 4));
    const lengths = starts.map((start) => { let end = start; while (![0xf0, 0xf4].includes(file[end])) end += 4; return end - start; });
    expect(starts.some((start, i) => off >= start && off <= start + lengths[i])).toBe(true);

    song.patterns[p].channels[ch].rows[row] = { ...cell, note: cell.note - 1, period: undefined, pan: undefined, cutoff: undefined, resonance: undefined };
    const out = new Uint8Array(await (await exportTFMX(song)).data.arrayBuffer());
    expect(out.length).toBe(file.length);
    expect([...out.keys()].filter((i) => out[i] !== file[i])).toEqual([off]);
    expect(out[off] & 0x3f).toBe((file[off] & 0x3f) - 1);
    expect(parseTFMXFile(out.slice().buffer as ArrayBuffer, name, 30).patterns[p].channels[ch].rows[row].note).toBe(cell.note - 1);
  });

  it('a cleared note is written as the one-jiffy wait F3 00 and reads back as an empty cell', async () => {
    const native = (await parseTFMXFile(bytes.slice(0), 'mdat.hbtitle')).tfmxNative!;
    const joined = (p: number, ch: number, row: number) => (native.gridStackOffsets?.[p] ?? []).some((_, i, s) => i % 3 === 0 && s[i + 1] === ch && s[i + 2] === row);
    const song = await parseTFMXFile(bytes.slice(0), 'mdat.hbtitle') as unknown as Parameters<typeof exportTFMX>[0];
    (song as { tfmxFileData?: ArrayBuffer }).tfmxFileData = bytes.slice(0);
    setGridBaseline(baselineOf(song.patterns));
    const layout = song.uadePatternLayout!;
    let at: { p: number; ch: number; row: number } | null = null;
    outer: for (let p = 0; p < 4; p++) for (let ch = 0; ch < 4; ch++) {
      const rows = song.patterns[p]?.channels[ch]?.rows ?? [];
      for (let row = 1; row < rows.length; row++) {
        const off = layout.getCellFileOffset!(p, row, ch);
        // A note alone in its row: a row of several commands writes one word for each of them.
        if (off >= 0 && rows[row].note > 0 && rows[row].note < 97 && !joined(p, ch, row)) { at = { p, ch, row }; break outer; }
      }
    }
    expect(at, 'a note cell in the first patterns (sentinel)').not.toBeNull();
    song.patterns[at!.p].channels[at!.ch].rows[at!.row] = { note: 0, instrument: 0, volume: 0, effTyp: 0, eff: 0, effTyp2: 0, eff2: 0 };
    const out = new Uint8Array(await (await exportTFMX(song)).data.arrayBuffer());
    const off = layout.getCellFileOffset!(at!.p, at!.row, at!.ch);
    expect(Array.from(out.slice(off, off + 4)), 'cleared cell is F3 00 00 00').toEqual([0xf3, 0, 0, 0]);
    const back = await parseTFMXFile(out.slice().buffer as ArrayBuffer, 'mdat.hbtitle');
    // The wait is shorter than the note it replaces, so the command's row can have another number.
    const backRow = back.patterns[at!.p].channels[at!.ch].rows.findIndex((_, row) => back.uadePatternLayout!.getCellFileOffset!(at!.p, row, at!.ch) === off);
    const cell = back.patterns[at!.p].channels[at!.ch].rows[backRow];
    expect([cell.note, cell.instrument, cell.effTyp, cell.eff]).toEqual([0, 0, 0, 0]);
  });
});

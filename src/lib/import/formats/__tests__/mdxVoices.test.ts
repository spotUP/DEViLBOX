/** MDX instruments carry the song's FM voices from the voice block (what MDXmini plays), one per voice @n selects. */
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'fs';
import { resolve } from 'path';
import { parseMDXFile, rebuildMDXChannels } from '../MDXParser';

const file = readFileSync(resolve(__dirname, '../../../../../public/data/songs/mdx/1943kaia.mdx'));
const song = parseMDXFile(file.buffer.slice(file.byteOffset, file.byteOffset + file.length));

describe('MDX voices -> instruments', () => {
  it('instruments get distinct patches from the voice block, not an empty template', () => {
    const fm = song.instruments.filter((i) => i.name.startsWith('Voice '));
    expect(fm.length).toBeGreaterThan(1);
    const patches = new Set(fm.map((i) => JSON.stringify([i.furnace?.algorithm, i.furnace?.feedback, i.furnace?.operators.map((o) => [o.tl, o.ar, o.mult])])));
    expect(patches.size).toBeGreaterThan(1);
    // An all-TL-127 voice is silent: every FM instrument has at least one audible operator.
    for (const i of fm) expect(Math.min(...(i.furnace?.operators.map((o) => o.tl) ?? [127]))).toBeLessThan(127);
  });

  it('cell instrument numbers point at the instrument built for that voice', () => {
    const ids = new Set(song.instruments.map((i) => i.id));
    for (const p of song.patterns) for (const c of p.channels) for (const r of c.rows) {
      if (r.note > 0 && r.note < 97) expect(ids.has(r.instrument)).toBe(true);
    }
  });

  it('ADPCM track @n is a PDX bank: its cells point at an ADPCM instrument, not the FM voice with that number', () => {
    // Minimal 9-track MDX: track A @1 o?c, ADPCM @1 one note, voice block holds voice 1. 1943kaia has no ADPCM notes.
    const tracks = [[0xFD, 1, 0x90, 0x0F, 0xF1, 0, 0], ...Array.from({ length: 7 }, () => [0xF1, 0, 0]), [0xFD, 1, 0x80, 0x0F, 0xF1, 0, 0]];
    const voice = [1, 0x3A, 0x0F, ...Array.from({ length: 24 }, (_, i) => (i >= 4 && i < 8 ? 0x10 : 0x1F))];
    const head = [0x54, 0x0D, 0x0A, 0x1A, 0x00];
    const base = head.length;
    const table: number[] = [];
    let at = 20; // table is 2 + 9*2 bytes, relative to base
    const body: number[] = [];
    for (const t of tracks) { table.push(at >> 8, at & 0xFF); body.push(...t); at += t.length; }
    const src = new Uint8Array([...head, at >> 8, at & 0xFF, ...table, ...body, ...voice]);
    expect(base + 20).toBe(head.length + 2 + table.length);
    const s = parseMDXFile(src.buffer);
    const adpcm = s.instruments.find((i) => i.name === 'ADPCM');
    expect(adpcm?.synthType).toBe('FurnaceOPM'); // no PDX: placeholder stays
    // With the PDX, bank 1 (@1) tone 5 (PDX slot 96 + 5) plays from grid note 5 + 4 = MIDI 20 as a sample.
    const withPdx = parseMDXFile(src.buffer, new Map([[96 + 5, new Int16Array([0, 16384, -16384, 0])]]));
    const kit = withPdx.instruments.find((i) => i.name === 'ADPCM');
    expect(kit?.id).toBe(adpcm?.id);
    expect(kit?.synthType).toBe('DrumKit');
    expect(kit?.drumKit?.keymap).toHaveLength(1);
    expect(kit?.drumKit?.keymap[0]).toMatchObject({ noteStart: 20, noteEnd: 20 });
    expect(kit?.drumKit?.keymap[0].sampleUrl).toMatch(/^data:audio\/wav/);
    expect([...rebuildMDXChannels(src, src, withPdx.patterns).bytes]).toEqual([...src]);
    const byId = new Map(s.instruments.map((i) => [i.id, i.name]));
    const named = (ch: number) => byId.get(s.patterns[0].channels[ch].rows[0].instrument);
    expect(named(0)).toBe('Voice 1');
    expect(named(8)).toBe('ADPCM');
    expect(new Set(s.instruments.map((i) => i.id)).size).toBe(s.instruments.length);
    // Instrument numbers are display only: unedited rebuild stays the source bytes.
    expect([...rebuildMDXChannels(src, src, s.patterns).bytes]).toEqual([...src]);
  });
});

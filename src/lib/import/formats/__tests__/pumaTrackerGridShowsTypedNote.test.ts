/**
 * Owner rule 2026-12-01 (docs/FORMAT_TYPED_NOTE_GRID.md): the grid shows the typed note. A PumaTracker order entry
 * adds a note transpose to its pattern; the layout's playTranspose reports it and the cell keeps the typed note (pumaNoteToGrid).
 */
import { describe, it, expect } from 'vitest';
import { readFileSync, readdirSync } from 'node:fs';
import { parsePumaTrackerFile } from '../PumaTrackerParser';
import { exportPumaTrackerFile } from '@/lib/export/PumaTrackerExporter';
import { setGridBaseline, baselineOf } from '@/lib/song/gridBaseline';
import { pumaTrackerEncoder } from '@/engine/uade/encoders/PumaTrackerEncoder';

function ab(f: string): ArrayBuffer { const b = readFileSync(f); return b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength) as ArrayBuffer; }

// Not liquid kids - lv1a.puma: every order entry's noteTranspose byte is 0. st-castle.puma (Modland, Pumatracker/-
// unknown) carries 23 non-zero order note transposes.
const F = 'public/data/songs/pumatracker/st-castle.puma';

describe('PumaTracker grid shows the typed note, not the transposed pitch', () => {
  it(`${F}: one file pattern shows the same notes under every order transpose`, async () => {
    const song = await parsePumaTrackerFile(ab(F), F);
    const layout = song.uadeVariableLayout!;
    const byFile = new Map<number, { notes: string; transposes: Set<number> }>();
    let transposed = 0;
    song.patterns.forEach((pat, p) => pat.channels.forEach((chan, ch) => {
      const fp = layout.trackMap[p]?.[ch];
      if (fp == null || fp < 0) return;
      const t = layout.playTranspose!(p, 0, ch);
      const notes = chan.rows.map((c) => c.note).join(',');
      if (t && /[1-9]/.test(notes)) transposed++;
      const at = byFile.get(fp);
      if (!at) { byFile.set(fp, { notes, transposes: new Set([t]) }); return; }
      expect(notes, `order ${p} ch ${ch}`).toBe(at.notes);
      at.transposes.add(t);
    }));
    expect(transposed, 'fixture must carry a non-zero note transpose on a note').toBeGreaterThan(0);
  });

  it(`${F}: order entries that play the same tracks with the same transposes share one grid pattern`, async () => {
    const song = await parsePumaTrackerFile(ab(F), F);
    const raw = new Uint8Array(ab(F));
    const entry = (ord: number) => raw.slice(80 + ord * 14, 80 + ord * 14 + 13).join(',');
    expect(song.patterns.length, 'fixture must repeat an order entry').toBeLessThan(song.songPositions.length);
    const byPattern = new Map<number, string>();
    song.songPositions.forEach((p, ord) => {
      const at = byPattern.get(p);
      if (at === undefined) byPattern.set(p, entry(ord));
      else expect(entry(ord), `order ${ord} shares pattern ${p}`).toBe(at);
    });
    expect(new Set(byPattern.values()).size, 'equal entries map to one pattern').toBe(byPattern.size);
  });

  // Neither corpus song sets an order instrTranspose, so order 0 of st-castle gets one (+3 on every channel).
  it(`${F}: the grid shows the typed instrument; the order instrument transpose stays in the order list`, async () => {
    const raw = new Uint8Array(ab(F));
    const plain = await parsePumaTrackerFile(ab(F), F);
    for (let ch = 0; ch < 4; ch++) raw[80 + ch * 3 + 1] = 3;
    const buf = raw.buffer.slice(0) as ArrayBuffer;
    const song = await parsePumaTrackerFile(buf, F);
    const p = song.songPositions[0];
    const layout = song.uadeVariableLayout!;
    let typed = 0;
    for (let ch = 0; ch < 4; ch++) {
      expect(layout.playInstrumentTranspose!(p, 0, ch)).toBe(3);
      song.patterns[p].channels[ch].rows.forEach((c, row) => {
        expect(c.instrument, `ch ${ch} row ${row}`).toBe(plain.patterns[plain.songPositions[0]].channels[ch].rows[row].instrument);
        if (c.instrument) typed++;
      });
    }
    expect(typed, 'order 0 must carry instruments').toBeGreaterThan(0);
    // Unedited: byte-exact, transpose bytes included.
    expect(Buffer.from(exportPumaTrackerFile(song)).equals(Buffer.from(raw))).toBe(true);
    // Rebuild path (a layout id the byte patcher does not accept) keeps the instrument transposes and typed instruments.
    const rebuilt = exportPumaTrackerFile({ ...song, uadeVariableLayout: { ...layout, formatId: 'rebuild' } } as never);
    const again = await parsePumaTrackerFile(rebuilt.buffer.slice(rebuilt.byteOffset, rebuilt.byteOffset + rebuilt.byteLength) as ArrayBuffer, F);
    const q = again.songPositions[0];
    for (let ch = 0; ch < 4; ch++) {
      expect(again.uadeVariableLayout!.playInstrumentTranspose!(q, 0, ch)).toBe(3);
      expect(again.patterns[q].channels[ch].rows.map((c) => c.instrument)).toEqual(song.patterns[p].channels[ch].rows.map((c) => c.instrument));
    }
    // An instrument edit stores the typed number, not typed minus the transpose. The byte patcher sees only cells that differ
    // from the load baseline, which applySong takes in the app.
    setGridBaseline(baselineOf(song.patterns));
    const ch = [0, 1, 2, 3].find((c) => song.patterns[p].channels[c].rows[0].instrument)!;
    expect(ch, 'order 0 row 0 must carry an instrument').toBeDefined();
    const want = song.patterns[p].channels[ch].rows[0].instrument === 1 ? 2 : 1;
    song.patterns[p].channels[ch].rows[0] = { ...song.patterns[p].channels[ch].rows[0], instrument: want };
    const edited = exportPumaTrackerFile(song);
    const back = await parsePumaTrackerFile(edited.buffer.slice(edited.byteOffset, edited.byteOffset + edited.byteLength) as ArrayBuffer, F);
    expect(back.patterns[back.songPositions[0]].channels[ch].rows[0].instrument).toBe(want);
    expect(back.uadeVariableLayout!.playInstrumentTranspose!(back.songPositions[0], 0, ch)).toBe(3);
    setGridBaseline(null);
  });

  it('the chip-RAM encoder packs an edited row as the parser reads it: instrument bits 4-0, effect bits 7-5', () => {
    const bytes = pumaTrackerEncoder.encodePattern([{ note: 0, instrument: 5, volume: 0, effTyp: 0x0C, eff: 40, effTyp2: 0, eff2: 0 }] as never, 0);
    expect(bytes[1] & 0x1F).toBe(5);
    expect(bytes[1] >> 5).toBe(1);
    expect(bytes[2]).toBe(40);
  });

  const DIR = 'public/data/songs/pumatracker';
  for (const name of readdirSync(DIR).filter((n) => n.endsWith('.puma'))) {
    it(`${name}: unedited load-export is byte-exact`, async () => {
      const buf = ab(`${DIR}/${name}`);
      const song = await parsePumaTrackerFile(buf, name);
      expect(Buffer.from(exportPumaTrackerFile(song)).equals(Buffer.from(new Uint8Array(buf)))).toBe(true);
    });
  }
});

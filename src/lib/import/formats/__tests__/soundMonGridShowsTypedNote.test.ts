/**
 * Regression: the BP SoundMon grid showed the SOUNDED note (the block's note byte plus the step's transpose),
 * so a block the song plays under several transposes showed different
 * notes at every position, and none of them the one SoundMon's editor shows. Owner decision 2026-12-01: the note
 * column shows the typed note; the step transpose lives in the step table (position list) and applies at play time
 * only (layout.playTranspose). Save writes a typed note back as its own byte, never less the transpose. The
 * instrument column keeps showing the sound heard (sound number plus sound transpose), by the same decision.
 *
 * Fixture: public/data/songs/bp-soundmon-2/aquarivs.bp (real module, step transposes and sound transposes).
 */
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'fs';
import { join } from 'path';
import { parseSoundMonFile } from '../SoundMonParser';
import { bpNoteToNote, noteToBpNote, soundMonStepIndex } from '../SoundMonNotes';
import { writeEditsIntoSoundMonModule } from '@/lib/export/soundMonExport';

const FILE = join(process.cwd(), 'public/data/songs/bp-soundmon-2/aquarivs.bp');
const s8 = (v: number) => (v << 24) >> 24;

async function load() {
  const data = new Uint8Array(readFileSync(FILE));
  const song = (await parseSoundMonFile(data.slice().buffer, 'aquarivs.bp'))!;
  const layout = song.uadePatternLayout!;
  const songLength = (data[30] << 8) | data[31];
  const stepsOff = layout.patternDataFileOffset - songLength * 16;
  const step = (p: number, ch: number) => {
    const o = stepsOff + soundMonStepIndex(p, ch) * 4;
    return { soundTranspose: s8(data[o + 2]), transpose: s8(data[o + 3]) };
  };
  return { data, song, layout, step };
}

describe('BP SoundMon grid shows the typed note', () => {
  it("every note is its block row's note byte under any step transpose; the instrument is the sound heard", async () => {
    const { data, song, layout, step } = await load();
    let transposed = 0, soundTransposed = 0;
    song.patterns.forEach((pat, p) => pat.channels.forEach((c, ch) => c.rows.forEach((cell, r) => {
      const off = layout.getCellFileOffset!(p, r, ch);
      if (off <= 0) return;
      const noteByte = s8(data[off]);
      if (noteByte === 0) return;
      const sample = data[off + 1] >> 4;
      const soundOff = (data[off + 1] & 0x0f) === 10 && (data[off + 2] & 0x0f) !== 0;
      const heard = sample > 0 ? sample + (soundOff ? 0 : step(p, ch).soundTranspose) : 0;
      expect(cell.note, `pos ${p} ch ${ch} row ${r}`).toBe(bpNoteToNote(noteByte));
      expect(cell.instrument, `pos ${p} ch ${ch} row ${r}`).toBe(heard >= 1 && heard <= 15 ? heard : 0);
      if (step(p, ch).transpose !== 0) transposed++;
      if (step(p, ch).soundTranspose !== 0 && sample > 0) soundTransposed++;
    })));
    expect(transposed, 'the fixture plays notes under a step transpose').toBeGreaterThan(0);
    expect(soundTransposed, 'the fixture plays sounds under a sound transpose').toBeGreaterThan(0);
  });

  it('the step transpose is on the layout, for play time', async () => {
    const { song, layout, step } = await load();
    const p = song.patterns.findIndex((_, i) => step(i, 0).transpose !== 0 && layout.getCellFileOffset!(i, 0, 0) > 0);
    expect(p).toBeGreaterThanOrEqual(0);
    expect(layout.playTranspose!(p, 0, 0)).toBe(step(p, 0).transpose);
  });

  it('save writes an edited note as its typed byte and keeps the step transpose', async () => {
    const { data, song, layout, step } = await load();
    const songLength = (data[30] << 8) | data[31];
    let site: { p: number; ch: number; r: number } | undefined;
    song.patterns.forEach((pat, p) => pat.channels.forEach((c, ch) => c.rows.forEach((cell, r) => {
      if (!site && cell.note > 0 && step(p, ch).transpose !== 0) site = { p, ch, r };
    })));
    expect(site).toBeDefined();
    const { p, ch, r } = site!;
    const patterns = song.patterns.map((pat) => ({ ...pat, channels: pat.channels.map((c) => ({ ...c, rows: c.rows.map((x) => ({ ...x })) })) }));
    const typed = patterns[p].channels[ch].rows[r].note + 2;
    patterns[p].channels[ch].rows[r].note = typed;
    const out = (await writeEditsIntoSoundMonModule(data, patterns, 'aquarivs.bp'))!;
    expect(out.warnings).toEqual([]);
    const reread = (await parseSoundMonFile(out.bytes.slice().buffer, 'aquarivs.bp'))!;
    expect(reread.patterns[p].channels[ch].rows[r].note).toBe(typed);
    const off = reread.uadePatternLayout!.getCellFileOffset!(p, r, ch);
    expect(s8(out.bytes[off])).toBe(noteToBpNote(typed));
    const stepsOff = layout.patternDataFileOffset - songLength * 16;
    expect(s8(out.bytes[stepsOff + soundMonStepIndex(p, ch) * 4 + 3])).toBe(step(p, ch).transpose);
  });
});

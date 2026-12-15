/**
 * The Player 4.0A: the grid is decoded from the file by the C++ codec (p40a-wasm), an edited note is written back by
 * the exporter, and the reloaded file reads the edit back. An unedited export is byte-identical to the original.
 */
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { parseThePlayer40File } from '../formats/ThePlayer40Parser';
import { applyThePlayer40GridEdits, loadP40aCodec, type CreateP40aEdit } from '../formats/thePlayer40Codec';
import { exportThePlayer40 } from '@/lib/export/ThePlayer40Exporter';

const ROOT = process.cwd();
const SONG = 'public/data/songs/packed-etc/gift of gods.p40a';

async function create(): Promise<CreateP40aEdit> {
  const mod = (await import(join(ROOT, 'public/p40a/P40aEdit.js'))) as { default: CreateP40aEdit };
  return (opts) => mod.default({ ...opts, locateFile: (f: string) => join(ROOT, 'public/p40a', f) });
}

describe('The Player 4.0A editable grid', () => {
  it('decodes, round-trips unedited bytes, writes and reads back an edit', async () => {
    const make = await create();
    await loadP40aCodec(make);
    const raw = new Uint8Array(readFileSync(join(ROOT, SONG)));
    const song = await parseThePlayer40File(raw.slice().buffer, 'gift of gods.p40a', make);
    expect(song).not.toBeNull();
    if (!song) return;
    expect(song.numChannels).toBe(4);
    expect(song.patterns.length).toBe(13);
    expect(song.songPositions.length).toBe(14);

    const same = await exportThePlayer40(song);
    expect(same.warnings).toEqual([]);
    expect(Buffer.from(same.data).equals(Buffer.from(raw))).toBe(true);

    const cell = song.patterns[0].channels[0].rows[0];
    const wanted = cell.note === 47 ? 48 : 47;
    cell.note = wanted;
    if (!cell.instrument) cell.instrument = 1;
    const edited = await exportThePlayer40(song);
    expect(edited.warnings).toEqual([]);
    expect(edited.data.length).toBeGreaterThan(raw.length);

    const back = await parseThePlayer40File(edited.data.slice().buffer, 'gift of gods.p40a', make);
    expect(back?.patterns[0].channels[0].rows[0].note).toBe(wanted);
    // every other cell is unchanged
    let diffs = 0;
    song.patterns.forEach((p, pi) => p.channels.forEach((ch, ci) => ch.rows.forEach((r, ri) => {
      const b = back?.patterns[pi].channels[ci].rows[ri];
      if (!b || b.note !== r.note || b.instrument !== r.instrument || b.effTyp !== r.effTyp || b.eff !== r.eff) diffs++;
    })));
    expect(diffs).toBe(0);
  });

  it('refuses a note the format cannot hold', async () => {
    const make = await create();
    await loadP40aCodec(make);
    const raw = new Uint8Array(readFileSync(join(ROOT, SONG)));
    const song = await parseThePlayer40File(raw.slice().buffer, 'gift of gods.p40a', make);
    if (!song) throw new Error('no song');
    song.patterns[0].channels[1].rows[0].note = 96;
    song.patterns[0].channels[1].rows[0].instrument = 1;
    const out = applyThePlayer40GridEdits(raw, song.patterns);
    expect(out.warnings.length).toBe(1);
    expect(out.warnings[0]).toMatch(/^The Player 4\.0A: voice 2, pattern 0, row 0: .*the edit was not written\.$/);
  });
});

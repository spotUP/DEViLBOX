/**
 * 8 Voices edit round trip: a note typed into a real song's grid goes through the store's edit route
 * (sendCellEditsToEngine -> 'voices8-module' -> C++ voices8_encode_cell, written into voices8FileData),
 * is saved by the product's native export (exportNativeSong -> exportVoices8) and reads back in its cell
 * after a reload through parseVoices8File; every other cell reads back equal.
 */
import { describe, it, expect, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { parseVoices8File } from '@lib/import/formats/Voices8Parser';
import { exportNativeSong, selectNativeExporter } from '@/lib/export/nativeExportRouter';
import { liveEditRoute, sendCellEditsToEngine } from '@/engine/replayer/liveCellEdits';
import type { TrackerSong } from '@/engine/TrackerReplayer';
import type { Voices8EditModule } from '@/engine/voices8/voices8Wasm';
import { createSamplerInstrument } from '@lib/import/formats/AmigaUtils';
import { samplePcm8 } from '@/lib/export/chipRamSamplePatch';

const ROOT = process.cwd();
const EDIT_JS = pathToFileURL(join(ROOT, 'public/voices8/Voices8Edit.js')).href;
const create = async (): Promise<Voices8EditModule> => {
  const mod = (await import(/* @vite-ignore */ EDIT_JS)) as { default: (o: object) => Promise<Voices8EditModule> };
  return mod.default({ locateFile: (f: string) => join(ROOT, 'public/voices8', f) });
};
// The browser loads the edit module from BASE_URL; here it comes from public/voices8.
vi.mock('@/engine/voices8/voices8Wasm', async (orig) => {
  const real = await orig<typeof import('@/engine/voices8/voices8Wasm')>();
  return { ...real, voices8EditModule: () => create() };
});

const NAME = 'Demo-SongI';
const raw = new Uint8Array(readFileSync(join(ROOT, 'public/data/songs/8 Voices', NAME)));
const load = async (b: Uint8Array) => parseVoices8File(b, NAME, create);
const rows = (s: TrackerSong) => s.patterns.map((p) => p.channels.map((c) => c.rows.map((r) => ({ ...r }))));
const save = async (s: TrackerSong) => {
  expect(selectNativeExporter(s)?.id).toBe('voices8');
  const res = await exportNativeSong(s);
  expect(res).not.toBeNull();
  expect(res!.warnings).toEqual([]);
  return res!.data;
};

describe('8 Voices edit round trip', () => {
  it('saves an unedited song byte-identical', async () => {
    expect(await save(await load(raw))).toEqual(raw);
  });

  it('reloads a changed note and a note with instrument and effect typed into an empty cell', async () => {
    const song = await load(raw);
    expect(liveEditRoute(song).route).toBe('voices8-module');
    const before = rows(song);
    const p = song.songPositions[0];
    const cells = before[p];
    let a: { ch: number; r: number } | null = null;
    let b: { ch: number; r: number } | null = null;
    cells.forEach((c, ch) => c.forEach((cell, r) => {
      if (!a && cell.note > 13 && cell.note < 48) a = { ch, r };
      if (!b && cell.note === 0 && cell.effTyp === 0) b = { ch, r };
    }));
    expect(a).not.toBeNull();
    expect(b).not.toBeNull();
    const e = a!, f = b!;
    const edit = (ch: number, r: number, patch: Partial<TrackerSong['patterns'][0]['channels'][0]['rows'][0]>) => {
      const cell = Object.assign(song.patterns[p].channels[ch].rows[r], patch);
      return { pattern: p, row: r, channel: ch, cell: { ...cell } };
    };
    const typedA = cells[e.ch][e.r].note + 1;
    await sendCellEditsToEngine(song, [edit(e.ch, e.r, { note: typedA }), edit(f.ch, f.r, { note: 37, instrument: 2, effTyp: 0x0f, eff: 4 })]);

    const got = rows(await load(await save(song)));
    expect(got[p][e.ch][e.r].note).toBe(typedA);
    const g = got[p][f.ch][f.r];
    expect({ note: g.note, instrument: g.instrument, effTyp: g.effTyp, eff: g.eff }).toEqual({ note: 37, instrument: 2, effTyp: 0x70f, eff: 4 });
    got[p][e.ch][e.r] = before[p][e.ch][e.r];
    got[p][f.ch][f.r] = before[p][f.ch][f.r];
    expect(got).toEqual(before);
  });

  it('lists the file\'s sample slots and reloads an edited name and sample', async () => {
    const song = await load(raw);
    expect(song.instruments.map((i) => i.name).slice(0, 3)).toEqual(['guitarlow', 'ddbassdrum', 'Snare']);
    expect(song.instruments[0].id).toBe(1);
    const before = samplePcm8(song.instruments[1].sample)!;
    expect(before.length).toBe(0x0d76);
    // A shorter, louder-at-start ddbassdrum renamed: the slot's length moves the later slots' bytes.
    const pcm = before.slice(0, 1000);
    pcm[0] = 100; pcm[1] = -100;
    song.instruments[1] = createSamplerInstrument(2, 'kick edit', new Uint8Array(pcm.buffer), 64, 8287, 0, 0);
    const back = await load(await save(song));
    expect(back.instruments[1].name).toBe('kick edit');
    expect(Array.from(samplePcm8(back.instruments[1].sample)!)).toEqual(Array.from(pcm));
    // Every other slot and the grid read back unchanged.
    const other = (s: TrackerSong) => s.instruments.filter((i) => i.id !== 2).map((i) => [i.name, Array.from(samplePcm8(i.sample)!)]);
    expect(other(back)).toEqual(other(await load(raw)));
    expect(rows(back)).toEqual(rows(song));
  });
});

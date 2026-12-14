/**
 * ProTrekkr export through the vendored Save_Ptk (ptk_save): an unedited export reloads to the same grid,
 * an edited cell reads back as written, and a cell written into the playing song (ptk_set_cell) survives
 * the restart the engine does at song end. Real songs of both file families.
 */
import { describe, it, expect, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { parseProTrekkrFile, protrekkrNoteToCell } from '@/lib/import/formats/ProTrekkrParser';
import { buildProTrekkrFile, encodeProTrekkrCell } from '@/lib/export/ProTrekkrExporter';
import { openProTrekkrSong, readProTrekkrField, writeProTrekkrField } from '@/engine/protrekkr/protrekkrGridWasm';
import type { TrackerSong } from '@/engine/TrackerReplayer';
import { liveEditRoute, sendCellEditsToEngine } from '@/engine/replayer/liveCellEdits';

const setCell = vi.fn();
vi.mock('@/engine/protrekkr/ProTrekkrEngine', () => ({
  ProTrekkrEngine: { hasInstance: () => true, getInstance: () => ({ setCell }) },
}));

const bufferOf = (file: string) => {
  const b = readFileSync(join(process.cwd(), 'public/data/songs', file));
  return b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength) as ArrayBuffer;
};
const grid = (s: TrackerSong) => s.patterns.map((p) => p.channels.map((c) => c.rows));
const toBuffer = (b: Uint8Array) => b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength) as ArrayBuffer;

describe.each(['protrekkr/primitive.ptk', 'noisetrekker-2/money.ntk'])('ProTrekkr export %s', (file) => {
  it('reloads an unedited export to the same grid and order', async () => {
    const song = await parseProTrekkrFile(bufferOf(file), file);
    const out = await buildProTrekkrFile(song);
    expect(String.fromCharCode(...out.subarray(0, 8))).toBe('PROTREKV');
    const back = await parseProTrekkrFile(toBuffer(out), file);
    expect(back.songPositions).toEqual(song.songPositions);
    expect(grid(back)).toEqual(grid(song));
  });

  it('reads an edited cell back as written', async () => {
    const song = await parseProTrekkrFile(bufferOf(file), file);
    const p = song.songPositions[0];
    const cell = song.patterns[p].channels[0].rows[3];
    Object.assign(cell, { note: 40, instrument: 2, volume: 0x30, effTyp: 0x08, eff: 0x40 });
    const back = await parseProTrekkrFile(toBuffer(await buildProTrekkrFile(song)), file);
    expect(back.patterns[p].channels[0].rows[3]).toMatchObject({ note: 40, instrument: 2, volume: 0x30, effTyp: 0x08, eff: 0x40 });
  });
});

describe('ptk_set_cell', () => {
  it('keeps a live edit across the restart at song end', async () => {
    const m = await openProTrekkrSong(new Uint8Array(bufferOf('protrekkr/primitive.ptk')));
    const bytes = m.HEAPU8.slice(m._ptk_cell(0, 5, 1), m._ptk_cell(0, 5, 1) + 42);
    bytes[0] = 64; bytes[1] = 3;
    const ptr = m._malloc(42);
    m.HEAPU8.set(bytes, ptr);
    m._ptk_set_cell(0, 5, 1, ptr);
    m._free(ptr);
    expect(m._ptk_restart()).toBe(1);
    const at = m._ptk_cell(0, 5, 1);
    expect([m.HEAPU8[at], m.HEAPU8[at + 1]]).toEqual([64, 3]);
  });
});

describe('ProTrekkr panning (cell byte 33)', () => {
  const file = 'protrekkr/primitive.ptk';
  const cells = (s: TrackerSong) => s.patterns.flatMap((p) => p.channels.flatMap((c) => c.rows));

  it('reads the panning under a set volume into cell.pan and writes it back', async () => {
    const song = await parseProTrekkrFile(bufferOf(file), file);
    const hidden = cells(song).filter((c) => (c.volume ?? 0) >= 0x10 && (c.volume ?? 0) <= 0x50 && c.pan !== undefined);
    expect(hidden.length).toBeGreaterThan(0);
    const back = await parseProTrekkrFile(toBuffer(await buildProTrekkrFile(song)), file);
    expect(cells(back).map((c) => c.pan)).toEqual(cells(song).map((c) => c.pan));
  });

  it('reads an edited panning back as written, volume untouched', async () => {
    const song = await parseProTrekkrFile(bufferOf(file), file);
    const p = song.songPositions[0];
    const cell = song.patterns[p].channels[0].rows[5];
    Object.assign(cell, { volume: 0x30, pan: 100 });
    const back = await parseProTrekkrFile(toBuffer(await buildProTrekkrFile(song)), file);
    expect(back.patterns[p].channels[0].rows[5]).toMatchObject({ volume: 0x30, pan: 100 });
  });
});

describe('ProTrekkr live edit', () => {
  it('routes a grid edit to ProTrekkrEngine.setCell with the cell bytes', async () => {
    const file = 'protrekkr/primitive.ptk';
    const song = await parseProTrekkrFile(bufferOf(file), file);
    expect(liveEditRoute(song).route).toBe('protrekkr-module');
    const p = song.songPositions[0];
    const cell = { ...song.patterns[p].channels[1].rows[2], note: 40, instrument: 3 };
    setCell.mockClear();
    await sendCellEditsToEngine(song, [{ pattern: p, row: 2, channel: 1, cell }]);
    expect(setCell).toHaveBeenCalledTimes(1);
    const [pattern, row, track, bytes] = setCell.mock.calls[0] as [number, number, number, Uint8Array];
    expect([pattern, row, track, bytes.length]).toEqual([p, 2, 1, 42]);
    const m = await openProTrekkrSong(new Uint8Array(song.protrekkrFileData!));
    expect(protrekkrNoteToCell(bytes[0])).toBe(40);
    expect(bytes[1]).toBe(2);
    // Everything but the edited note/instrument stays as the file has it.
    const at = m._ptk_cell(p, 2, 1);
    expect(Array.from(bytes.subarray(2))).toEqual(Array.from(m.HEAPU8.subarray(at + 2, at + 42)));
  });

  it('raw notes C-9..B-9 (108..119, above the grid) read as empty, never as a note off, and export keeps them', () => {
    expect(protrekkrNoteToCell(107)).toBe(96);
    for (let raw = 108; raw <= 119; raw++) expect(protrekkrNoteToCell(raw)).toBe(0);
    expect(protrekkrNoteToCell(120)).toBe(97);
    const base = new Uint8Array(42).fill(255);
    base[0] = 112; base[1] = 0;
    const out = encodeProTrekkrCell({ note: 0, instrument: 1, volume: 0, effTyp: 0, eff: 0, effTyp2: 0, eff2: 0 }, base, 1, 1);
    expect(out[0]).toBe(112);
  });
});

describe('ProTrekkr instrument parameters (Synth_Parameters via ptk_instrument_param)', () => {
  it('reads an edited synth parameter back after export', async () => {
    const file = 'protrekkr/primitive.ptk';
    const song = await parseProTrekkrFile(bufferOf(file), file);
    const inst = song.instruments.find((i) => i.synthType === 'ProTrekkrSynth' && i.parameters && 'vcf_cutoff' in i.parameters);
    expect(inst).toBeDefined();
    const params = inst!.parameters as Record<string, number>;
    const cutoff = params.vcf_cutoff === 17 ? 18 : 17;
    const wave = params.osc_1_waveform === 6 ? 1 : 6;
    params.vcf_cutoff = cutoff;
    params.osc_1_waveform = wave;
    const back = await parseProTrekkrFile(toBuffer(await buildProTrekkrFile(song)), file);
    expect(back.instruments.find((i) => i.id === inst!.id)?.parameters).toMatchObject({ vcf_cutoff: cutoff, osc_1_waveform: wave });
  });

  it('round-trips Synthprg, Sample_Vol and a split base note; sample_type is read-only', async () => {
    const file = 'protrekkr/primitive.ptk';
    const song = await parseProTrekkrFile(bufferOf(file), file);
    const inst = song.instruments.find((i) => i.synthType === 'ProTrekkrSynth' && i.parameters && 'synthprg' in i.parameters);
    expect(inst).toBeDefined();
    const params = inst!.parameters as Record<string, number>;
    const untouched = { ...params };
    const synthprg = params.synthprg === 0 ? 1 : 0;
    const vol = params.sample_vol === 64 ? 96 : 64;
    const note = params.basenote_0 === 48 ? 36 : 48;
    params.synthprg = synthprg; params.sample_vol = vol; params.basenote_0 = note;
    params.sample_type_0 = untouched.sample_type_0 ? 0 : 1;
    const back = (await parseProTrekkrFile(toBuffer(await buildProTrekkrFile(song)), file)).instruments.find((i) => i.id === inst!.id)?.parameters;
    expect(back).toMatchObject({ synthprg, sample_vol: vol, basenote_0: note, sample_type_0: untouched.sample_type_0 });
  });
});

describe('ProTrekkr song fields (ptk_set_field) through ptk_save', () => {
  // master, reverb and track effect fields the reverb/master and track effects panels edit
  const edits: [string, number, number][] = [
    ['master.volume', 0, 0.5],
    ['master.comp_threshold', 0, 40],
    ['master.comp_ratio', 0, 20],
    ['reverb.stereo_amount', 0, 33],
    ['track.flanger_on', 1, 1],
    ['track.flanger_delay', 1, 300],
    ['track.flanger_feedback', 1, -0.25],
    ['track.lfo_on', 2, 1],
    ['track.lfo_rate', 2, 0.005],
    ['track.compress', 3, 1],
    ['track.comp_threshold', 3, 25],
    ['track.comp_ratio', 3, 60],
    ['track.disto_threshold', 0, 16000],
    ['track.chorus_send', 0, 64],
  ];

  it('reloads every edited field as written', async () => {
    const m = await openProTrekkrSong(new Uint8Array(bufferOf('protrekkr/primitive.ptk')));
    for (const [name, i, v] of edits) writeProTrekkrField(m, name, i, v);
    const written = edits.map(([name, i]) => readProTrekkrField(m, name, i));
    const size = m._ptk_save();
    const saved = m.HEAPU8.slice(m._ptk_saved(), m._ptk_saved() + size);
    await openProTrekkrSong(saved);   // ptk_open drops the kept edits, so only the file carries them
    expect(edits.map(([name, i]) => readProTrekkrField(m, name, i))).toEqual(written);
    expect(written[edits.findIndex(([n]) => n === 'track.flanger_delay')]).toBe(300);
  });
});

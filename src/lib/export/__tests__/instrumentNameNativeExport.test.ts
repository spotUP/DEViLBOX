// An instrument renamed in an XM, IT or S3M kept its old name in the exported file: the loaded module is the song's
// document and nothing wrote the name into it, and a module built from the stores had no names at all.
// Rows a MOD or S3M cannot hold were dropped from the same files without a word.
import { beforeAll, describe, expect, it, vi } from 'vitest';
import { shimOpenMptScriptTag } from './openMptShim';
import { readFixture } from './exporterHarness.shared';
import type { FormatEnginePreferences } from '@stores/useSettingsStore';
import type { TrackerSong } from '@engine/TrackerReplayer';

vi.mock('@engine/ToneEngine', () => ({ getToneEngine: () => ({}) }));

const CORPUS = 'src/__tests__/fixtures/classifier-corpus';
const FILES = {
  // the editor shows the first sample's name here
  xm: 'public/data/songs/xm/flo boarding - level 1.xm',
  it: `${CORPUS}/dirty walk-necros.it`,
  s3m: 'public/data/songs/s3m/andante.s3m',
  mod: 'src/__tests__/fixtures/micro15-goto80.mod',
} as const;

const bufferOf = (b: Uint8Array): ArrayBuffer => b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength) as ArrayBuffer;

async function load(bytes: ArrayBuffer, name: string): Promise<TrackerSong> {
  const { tryPCTrackerParse } = await import('@lib/import/parsers/PCTrackerParsers');
  const { adoptOpenMPTModule } = await import('@lib/import/wasm/OpenMPTConverter');
  const song = (await tryPCTrackerParse(bytes, name, name, {} as FormatEnginePreferences, 0))!;
  expect(song).toBeTruthy();
  await adoptOpenMPTModule(song);
  return song;
}

async function exportBytes(song: TrackerSong): Promise<{ bytes: ArrayBuffer; warnings: string[] }> {
  const { exportNativeSong } = await import('../nativeExportRouter');
  const out = (await exportNativeSong(song))!;
  return { bytes: await new Response(out.data as BodyInit).arrayBuffer(), warnings: out.warnings };
}

const names = (song: TrackerSong) => song.instruments.map((i) => i.name.trim());

/** Every instrument and sample name the saved module holds, as the soundlib reads them. */
async function moduleNames(bytes: ArrayBuffer) {
  const osl = await import('@lib/import/wasm/OpenMPTSoundlib');
  expect(await osl.loadModule(bytes.slice(0))).toBeTruthy();
  return { instruments: await osl.getInstrumentNames(), samples: await osl.getSampleNames() };
}

beforeAll(() => shimOpenMptScriptTag());

describe.each(Object.entries(FILES))('%s', (format, rel) => {
  it('keeps a renamed instrument through export and reload', async () => {
    const source = bufferOf(readFixture(rel));
    const before = await moduleNames(source);
    const song = await load(source.slice(0), `song.${format}`);
    const target = song.instruments[1];
    target.name = 'renamed bås';
    const { bytes } = await exportBytes(song);
    const expected = names(song);

    expect(names(await load(bytes.slice(0), `song.${format}`)).slice(0, expected.length)).toEqual(expected);
    // Only the one edited name moved: instrument and sample names are separate in XM and IT.
    const after = await moduleNames(bytes);
    const moved = (a: string[], b: string[]) => a.filter((n, i) => n.trim() !== (b[i] ?? '').trim()).length;
    if (format === 'it') expect([moved(before.instruments, after.instruments), moved(before.samples, after.samples)]).toEqual([1, 0]);
    if (format === 'xm') expect([moved(before.instruments, after.instruments), moved(before.samples, after.samples)]).toEqual([0, 1]);
  });
});

it.each(['xm', 'it', 's3m'] as const)('an unedited %s still exports the bytes it was loaded from', async (format) => {
  const source = bufferOf(readFixture(FILES[format]));
  const { bytes } = await exportBytes(await load(source.slice(0), `song.${format}`));
  expect(Buffer.compare(Buffer.from(bytes), Buffer.from(source))).toBe(0);
});

it('an XM instrument whose sample has no name is renamed in the instrument itself', async () => {
  const source = bufferOf(readFixture(`${CORPUS}/airwolf-jogeir liljedahl.xm`));
  const before = await moduleNames(source);
  const song = await load(source.slice(0), 'song.xm');
  const target = song.instruments[1]; // named in the instrument only
  target.name = 'empty slot text';
  const { bytes } = await exportBytes(song);
  expect((await load(bytes.slice(0), 'song.xm')).instruments[1].name).toBe('empty slot text');
  const after = await moduleNames(bytes);
  expect(after.instruments[target.id - 1]).toBe('empty slot text');
  expect(after.samples).toEqual(before.samples);
});

it.each(['mod', 'xm', 'it', 's3m'] as const)('a %s built from the stores carries the instrument names', async (format) => {
  const { exportWithOpenMPT } = await import('../OpenMPTExporter');
  const song = await load(bufferOf(readFixture(FILES.s3m)), 'song.s3m');
  const instruments = song.instruments.slice(0, 5).map((i, n) => ({ ...i, name: `name ${n}` }));
  const out = await exportWithOpenMPT(song.patterns.slice(0, 1), instruments, [0], { format, moduleName: 'x' });
  const { samples } = await moduleNames(await new Response(out.data).arrayBuffer());
  expect(samples.slice(0, 5)).toEqual(['name 0', 'name 1', 'name 2', 'name 3', 'name 4']);
});

it.each([['mod', true], ['s3m', true], ['xm', false], ['it', false]] as const)('a 128-row pattern saved as %s: rows dropped and named %s', async (format, drops) => {
  const { exportWithOpenMPT } = await import('../OpenMPTExporter');
  const osl = await import('@lib/import/wasm/OpenMPTSoundlib');
  const song = await load(bufferOf(readFixture(FILES.s3m)), 'song.s3m');
  const pattern = { ...song.patterns[0], length: 128 };
  const out = await exportWithOpenMPT([song.patterns[0], pattern], [], [0, 1], { format, moduleName: 'x' });
  expect(await osl.loadModule(await new Response(out.data).arrayBuffer())).toBeTruthy();
  expect(await osl.getPatternNumRows(1)).toBe(drops ? 64 : 128);
  expect(out.warnings.filter((w) => /rows/.test(w))).toEqual(
    drops ? [`Pattern 1 has 128 rows but ${format.toUpperCase()} holds 64; extra rows truncated.`] : []);
});

it('a loaded S3M with a pattern made longer than 64 rows says so on export', async () => {
  const song = await load(bufferOf(readFixture(FILES.s3m)), 'song.s3m');
  const rows = song.patterns[0].length;
  song.patterns[0] = {
    ...song.patterns[0], length: 128,
    channels: song.patterns[0].channels.map((c) => ({ ...c, rows: [...c.rows, ...c.rows.slice(0, 128 - rows)] })),
  };
  const { warnings } = await exportBytes(song);
  expect(warnings).toEqual(['Pattern 0 has 128 rows but S3M holds 64; extra rows truncated.']);
});

// Instrument 2's first sample in the file is on no key of its note map: the rename went to the lowest mapped sample,
// and the reload showed the old name.
it('an XM instrument whose first sample is unmapped keeps its new name through export and reload', async () => {
  const source = bufferOf(readFixture('public/data/songs/xm/Organic - Lez Rok.xm'));
  const before = await moduleNames(source);
  const song = await load(source.slice(0), 'song.xm');
  song.instruments[1].name = 'first sample';
  const { bytes } = await exportBytes(song);
  expect((await load(bytes.slice(0), 'song.xm')).instruments[1].name).toBe('first sample');
  // The saved file drops unmapped samples, so sample slots renumber; the other instruments keep their names.
  const others = (n: string[]) => n.filter((_, i) => i !== 1);
  expect(others((await moduleNames(bytes)).instruments)).toEqual(others(before.instruments));
});

it('an unedited XM with an unmapped first sample exports the bytes it was loaded from', async () => {
  const source = bufferOf(readFixture('public/data/songs/xm/Organic - Lez Rok.xm'));
  const { bytes } = await exportBytes(await load(source.slice(0), 'song.xm'));
  expect(Buffer.compare(Buffer.from(bytes), Buffer.from(source))).toBe(0);
});

it('an edited XM keeps every sample, unmapped ones included, with the names the editor showed', async () => {
  // OpenMPT's XM writer saved only key-mapped samples: unmapped sample data was lost and slots renumbered.
  const samplesOf = async (bytes: ArrayBuffer) => {
    const osl = await import('@lib/import/wasm/OpenMPTSoundlib');
    expect(await osl.loadModule(bytes.slice(0))).toBeTruthy();
    const { numSamples } = await osl.getModuleInfo();
    const out: Array<[string, number]> = [];
    for (let s = 1; s <= numSamples; s++) {
      const info = await osl.getSampleInfo(s);
      out.push([info.name, info.length]);
    }
    return out;
  };
  const source = bufferOf(readFixture('public/data/songs/xm/Organic - Lez Rok.xm'));
  const before = await samplesOf(source);
  const song = await load(source.slice(0), 'song.xm');
  const shown = names(song);
  const pat = song.songPositions[0];
  const cell = { ...song.patterns[pat].channels[0].rows[0] };
  cell.note = cell.note === 49 ? 50 : 49;
  song.patterns[pat].channels[0].rows[0] = cell;
  const bridge = await import('@engine/libopenmpt/OpenMPTEditBridge');
  await bridge.syncCellEdit(pat, 0, 0, cell, cell);
  const { bytes } = await exportBytes(song);
  expect(Buffer.compare(Buffer.from(bytes), Buffer.from(source))).not.toBe(0);
  expect(await samplesOf(bytes)).toEqual(before);
  expect(names(await load(bytes.slice(0), 'song.xm'))).toEqual(shown);
});

it('an edited XM whose loader reused an empty sample slot writes that sample once', async () => {
  // The soundlib holds 3999 samples. Past that, the XM loader gives a new sample an earlier instrument's empty slot;
  // the writer still listed that slot under the earlier instrument too, so the sample was saved twice.
  // No song in the corpus has that many samples, so the file is built here.
  const parts: number[] = [];
  const u8 = (...b: number[]) => parts.push(...b.map((x) => x & 0xff));
  const u16 = (x: number) => u8(x, x >> 8);
  const u32 = (x: number) => u8(x, x >> 8, x >> 16, x >> 24);
  const str = (s: string, len: number) => u8(...Array.from({ length: len }, (_, i) => s.charCodeAt(i) || 0));
  const INSTRUMENTS = 125;
  str('Extended Module: ', 17); str('slots', 20); u8(0x1a); str('DEViLBOX', 20); u16(0x104);
  u32(276); u16(1); u16(0); u16(2); u16(1); u16(INSTRUMENTS); u16(1); u16(6); u16(125); str('', 256);
  u32(9); u8(0); u16(64); u16(5 + 127); u8(49, 1, 0, 0, 0); u8(...new Array(128 - 1).fill(0x80));
  for (let ins = 1; ins <= INSTRUMENTS; ins++) {
    // Instrument 1: one sample with data, then 31 empty ones; every other instrument: 32 samples with data.
    const hasData = (s: number) => ins > 1 || s === 0;
    u32(263); str(`ins ${ins}`, 22); u8(0); u16(32); u32(40); str('', 263 - 33);
    for (let s = 0; s < 32; s++) {
      u32(hasData(s) ? 2 + (s % 3) : 0); u32(0); u32(0); u8(64, 0, 0, 128, 0, 0); str(`i${ins} s${s}`, 22);
    }
    for (let s = 0; s < 32; s++) if (hasData(s)) u8(...new Array(2 + (s % 3)).fill(1));
  }
  const source = new Uint8Array(parts).buffer;

  const samplesOf = async (bytes: ArrayBuffer) => {
    const osl = await import('@lib/import/wasm/OpenMPTSoundlib');
    expect(await osl.loadModule(bytes.slice(0))).toBeTruthy();
    const { numSamples } = await osl.getModuleInfo();
    const out: string[] = [];
    for (let s = 1; s <= numSamples; s++) {
      const info = await osl.getSampleInfo(s);
      if (info.length > 0) out.push(`${info.name.trim()}:${info.length}`);
    }
    return out.sort();
  };
  const before = await samplesOf(source);
  expect(before).toContain('i125 s31:3'); // the sample that took instrument 1's empty slot
  const song = await load(source.slice(0), 'song.xm');
  const shown = names(song);
  const cell = { ...song.patterns[0].channels[0].rows[0], note: 50 };
  song.patterns[0].channels[0].rows[0] = cell;
  const bridge = await import('@engine/libopenmpt/OpenMPTEditBridge');
  await bridge.syncCellEdit(0, 0, 0, cell, cell);
  const { bytes } = await exportBytes(song);
  expect(Buffer.compare(Buffer.from(bytes), Buffer.from(source))).not.toBe(0);
  expect(await samplesOf(bytes)).toEqual(before);
  expect(names(await load(bytes.slice(0), 'song.xm'))).toEqual(shown);
}, 120_000);

it('a sample-mode IT shows sample names and keeps a renamed one through export and reload', async () => {
  // The same song with the header's instrument-mode flag (0x2C bit 2) cleared: the soundlib then loads no instruments.
  const source = bufferOf(readFixture(FILES.it));
  new Uint8Array(source)[0x2c] &= ~4;
  const before = await moduleNames(source);
  expect(before.instruments).toEqual(before.samples);
  const song = await load(source.slice(0), 'song.it');
  expect(names(song)).toEqual(before.samples.map((n) => n.trim()));
  song.instruments[1].name = 'sample mode name';
  const { bytes } = await exportBytes(song);
  expect((await load(bytes.slice(0), 'song.it')).instruments[1].name).toBe('sample mode name');
  const after = await moduleNames(bytes);
  expect(after.samples.filter((n, i) => n.trim() !== before.samples[i].trim())).toEqual(['sample mode name']);
});

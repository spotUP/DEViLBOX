/**
 * A module written from another format's song was silent in the format's player (Sound Factory, Delta Music 1 and 2: an
 * envelope of zeros never leaves level 0), or played other commands than the grid shows (OctaMED and MED: raw numbers;
 * formats with ProTracker commands: an effect above 0F cut to 4 bits). Real players, real songs.
 */
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import type { TrackerSong } from '@engine/TrackerReplayer';
import type { TrackerCell } from '@/types';
import { renderTicks } from '@/engine/__tests__/keyboardPreviewHarness';
import { loadSharedWorkletScripts, startWorklet } from '@/engine/__tests__/workletHarness';
import { emscriptenTransform } from '@/components/instruments/curves/__tests__/wasmRig';
import { parseMEDFile } from '@lib/import/formats/MEDParser';
import { readFixture, parseAs, invokeLayoutExport, normalizeExport } from './exporterHarness.shared';
import { LAYOUT_FIXTURES, NAMED_EXPORTERS } from './exporterFixtures.map';

const DIGI = NAMED_EXPORTERS.find((e) => e.id === 'digiBooster')!.fixture!;
/** A sampled song without its file, so every writer builds the module from the grid. */
const sampled = async (): Promise<TrackerSong> => ({
  ...await parseAs(DIGI, readFixture(DIGI)), uadeEditableFileData: undefined, uadePatternLayout: undefined, libopenmptFileData: undefined,
});
const exact = (b: Uint8Array): ArrayBuffer => Uint8Array.from(b).buffer;
const peak = (a: Float32Array): number => a.reduce((m, v) => Math.max(m, Math.abs(v)), 0);
const empty: TrackerCell = { note: 0, instrument: 0, volume: 0, effTyp: 0, eff: 0, effTyp2: 0, eff2: 0 };

/** The song with one pattern of 64 empty rows but for these cells on channel 1. */
function withCells(song: TrackerSong, cells: Record<number, Partial<TrackerCell>>): TrackerSong {
  const channels = song.patterns[0].channels.map((c, ch) => ({
    ...c, rows: Array.from({ length: 64 }, (_, r) => ({ ...empty, ...(ch === 0 ? cells[r] : undefined) })),
  }));
  return { ...song, patterns: [{ ...song.patterns[0], length: 64, channels }], songPositions: [0], songLength: 1, restartPosition: 0 };
}

interface SfWasm {
  HEAPU8: Uint8Array; HEAPF32: Float32Array;
  _malloc(n: number): number;
  _sf_create(p: number, n: number, rate: number): number;
  _sf_select_subsong(h: number, n: number): void;
  _sf_render_multi(h: number, a: number, b: number, c: number, d: number, frames: number): number;
}

/** Peak level of voice 1 in each of `ticks` player ticks (50 Hz) of the real Sound Factory player. */
async function soundFactoryLevels(file: Uint8Array, ticks: number): Promise<number[]> {
  const src = readFileSync('public/soundfactory/SoundFactory2.js', 'utf8');
  const create = new Function('self', `${src}\n;return createSoundFactory;`)({ location: { href: 'file:///sf/' } }) as (o: object) => Promise<SfWasm>;
  const m = await create({ wasmBinary: readFileSync('public/soundfactory/SoundFactory2.wasm') });
  const p = m._malloc(file.length);
  m.HEAPU8.set(file, p);
  const h = m._sf_create(p, file.length, 44100);
  m._sf_select_subsong(h, 0);
  const n = 882, b = [0, 1, 2, 3].map(() => m._malloc(n * 4));
  return Array.from({ length: ticks }, () => {
    m._sf_render_multi(h, b[0], b[1], b[2], b[3], n);
    return peak(m.HEAPF32.subarray(b[0] >> 2, (b[0] >> 2) + n));
  });
}

describe('a module built from another format sounds in its own player', () => {
  it('Sound Factory holds a looped note over empty rows until the note off', async () => {
    const song = await sampled();
    const looped = song.instruments.findIndex((i) => i.sample?.loop && i.sample.audioBuffer) + 1;
    expect(looped).toBeGreaterThan(0);
    const one = { ...withCells(song, { 0: { note: 49, instrument: looped }, 32: { note: 97 } }), initialSpeed: 6 };
    const levels = await soundFactoryLevels(await invokeLayoutExport('soundFactory', one), 64 * 6);
    expect(Math.min(...levels.slice(2, 31 * 6))).toBeGreaterThan(0.01);
    expect(Math.max(...levels.slice(33 * 6, 63 * 6))).toBeLessThan(0.001);
  }, 60_000);

  it.each([['deltaMusic1', 'deltamusic1', 'DeltaMusic1'], ['deltaMusic2', 'deltamusic2', 'DeltaMusic2']])('%s', async (id, dir, name) => {
    const song = await sampled();
    // This song has more samples than the 8 of Delta Music 2; that must not silence it.
    expect(song.instruments.length).toBeGreaterThan(8);
    const one = withCells(song, { 0: { note: 37, instrument: 1 } });
    const file = await invokeLayoutExport(id, one);
    loadSharedWorkletScripts();
    const { proc, send } = await startWorklet(dir, name, emscriptenTransform);
    await send({ type: 'loadModule', moduleData: exact(file) });
    await send({ type: 'play' });
    expect(peak(renderTicks(proc, 20))).toBeGreaterThan(0.01);
  }, 60_000);
});

type MedWriter = (song: TrackerSong, warnings: string[]) => Promise<TrackerSong>;
const medWriters: Record<string, MedWriter> = {
  MMD0: async (song, warnings) => parseMEDFile(exact(await normalizeExport((await import('../MEDExporter')).exportMED(song, warnings))), 'a.med'),
  MMD1: async (song, warnings) => {
    const out = await (await import('../OctaMEDExporter')).exportOctaMED(song);
    warnings.push(...out.warnings);
    return parseMEDFile(exact(await normalizeExport(out)), 'a.med');
  },
};
const hex = (n: number): string => n.toString(16).toUpperCase().padStart(2, '0');

describe.each(Object.keys(medWriters))('%s cells read back as the grid shows them', (kind) => {
  it.each([DIGI, 'public/data/songs/octamed-mmd1/funky nightmare.mmd1'])('%s', async (rel) => {
    const song = rel === DIGI ? await sampled() : parseMEDFile(exact(readFixture(rel)), 'a.med');
    const warnings: string[] = [];
    const back = await medWriters[kind](song, warnings);
    const wrong = new Set<string>();
    let notes = 0;
    // The MMD0 writer keeps the first 4 channels.
    song.patterns.forEach((pattern, p) => pattern.channels.slice(0, back.numChannels).forEach((channel, ch) => channel.rows.forEach((was, row) => {
      const now = back.patterns[p]?.channels[ch]?.rows[row];
      if (was.note > 0 && was.note < 97) notes++;
      if (was.note !== 97 && (was.note || 0) !== (now?.note ?? -1)) wrong.add(`note ${was.note} became ${now?.note}`);
      if ((was.instrument || 0) !== (now?.instrument ?? -1)) wrong.add(`instrument ${was.instrument} became ${now?.instrument}`);
      if ((was.effTyp || was.eff) && (was.effTyp !== now?.effTyp || was.eff !== now?.eff)
        && !warnings.some((w) => w.startsWith(`Effect ${hex(was.effTyp)} ${hex(was.eff)} `))) {
        wrong.add(`effect ${hex(was.effTyp)} ${hex(was.eff)} became ${hex(now?.effTyp ?? 0)} ${hex(now?.eff ?? 0)}`);
      }
    })));
    expect(notes).toBeGreaterThan(100);
    expect([...wrong]).toEqual([]);
  }, 60_000);

  it('leaves out and names an effect MED has no equal for, and keeps the others', async () => {
    const song = withCells(await sampled(), {
      0: { effTyp: 0x08, eff: 0x80 }, 1: { effTyp: 0x0F, eff: 0 }, 2: { effTyp: 0x0E, eff: 0x31 }, 3: { effTyp: 0x14, eff: 0x33 },
      4: { effTyp: 0x0C, eff: 0x20 }, 5: { effTyp: 0x0F, eff: 0x06 }, 6: { note: 40, instrument: 2, volume: 0x30 }, 7: { effTyp: 0x0A, eff: 0x04 },
    });
    const warnings: string[] = [];
    const rows = (await medWriters[kind](song, warnings)).patterns[0].channels[0].rows;
    expect(rows.slice(0, 8).map((c) => [c.note, c.instrument, c.effTyp, c.eff])).toEqual([
      [0, 0, 0, 0], [0, 0, 0, 0], [0, 0, 0, 0], [0, 0, 0, 0], [0, 0, 0x0C, 0x20], [0, 0, 0x0F, 0x06], [40, 2, 0x0C, 0x20], [0, 0, 0x0A, 0x04],
    ]);
    for (const e of ['08 80', '0F 00', '0E 31', '14 33']) expect(warnings.filter((w) => w.startsWith(`Effect ${e} `)), e).toHaveLength(1);
    expect(warnings).toHaveLength(4);
  }, 60_000);
});

describe('formats with ProTracker commands leave out an effect above 0F instead of writing another one', () => {
  const wide = async (): Promise<TrackerSong> => withCells(await sampled(), { 0: { note: 37, instrument: 1, effTyp: 0x14, eff: 0x33 }, 1: { effTyp: 0x04, eff: 0x34 } });
  const names = (warnings: string[]): string[] => warnings.filter((w) => w.startsWith('Effect 14 '));

  it.each([
    ['ims', 'IMSExporter', 'exportIMS'], ['kris', 'KRISExporter', 'exportKRIS'],
    ['unic', 'UNICExporter', 'exportUNIC'], ['quadraComposer', 'QuadraComposerExporter', 'exportQuadraComposer'],
  ])('%s', async (id, module, fn) => {
    const write = (await import(`../${module}.ts`))[fn] as (s: TrackerSong) => Promise<{ data: Blob; warnings: string[] }>;
    const out = await write(await wide());
    expect(names(out.warnings)).toHaveLength(1);
    const rows = (await parseAs(LAYOUT_FIXTURES[id], await normalizeExport(out))).patterns[0].channels[0].rows;
    expect([rows[0].effTyp, rows[0].eff]).toEqual([0, 0]);
    expect([rows[1].effTyp, rows[1].eff]).toEqual([0x04, 0x34]);
  }, 60_000);

  it('DTM, StarTrekker AM and DigiBooster name it too', async () => {
    const song = await wide();
    expect(names((await (await import('../DTMExporter')).exportDTM(song)).warnings)).toHaveLength(1);
    expect(names((await (await import('../StartrekkerAMExporter')).exportStartrekkerAM(song)).warnings)).toHaveLength(1);
    const warnings: string[] = [];
    (await import('../DigiBoosterExporter')).exportDigiBooster(song, warnings);
    expect(names(warnings)).toHaveLength(1);
  }, 60_000);
});

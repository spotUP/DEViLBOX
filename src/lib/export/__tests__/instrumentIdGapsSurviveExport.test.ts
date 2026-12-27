/**
 * A song whose instrument ids have gaps (an instrument was deleted) was exported with the wrong sound on every later
 * cell: the writers filled the file's instrument table from the list order, while a cell holds an id.
 *
 * Each format: a real song is exported whole, and again with one instrument taken out that no cell uses. Read back by
 * our importer, every cell must name the same instrument and hear the same sound in both. The same comparison with
 * `slots.off` (the writers as they were) must find a difference, or the case proves nothing.
 */
import { describe, it, expect, vi } from 'vitest';
import { join } from 'path';
import type { TrackerSong } from '@engine/TrackerReplayer';
import type { InstrumentConfig } from '@/types/instrument';
import { installWasmNodeFetches } from '@lib/import/__tests__/helpers/dwNodeFetch';
import { loadP40aCodec, type CreateP40aEdit } from '@lib/import/formats/thePlayer40Codec';
import { LAYOUT_EXPORTERS } from '../nativeExportRouter';
import { instrumentsBySlot, withInstrumentSlots } from '../instrumentSlots';
import { readFixture, parseAs, invokeLayoutExport, invokeNamedExport, normalizeExport } from './exporterHarness.shared';
import { LAYOUT_FIXTURES, NAMED_EXPORTERS } from './exporterFixtures.map';

const slots = vi.hoisted(() => ({ off: false }));
vi.mock('../instrumentSlots', async (original) => {
  const real = await original<typeof import('../instrumentSlots')>();
  return {
    instrumentsBySlot: (list: InstrumentConfig[]) => (slots.off ? list : real.instrumentsBySlot(list)),
    withInstrumentSlots: (song: TrackerSong) => (slots.off ? song : real.withInstrumentSlots(song)),
  };
});

installWasmNodeFetches([['amiga-hybrid', 'AmigaHybrid'], ['quartet', 'Quartet'], ['bd', 'Bd'], ['davidwhittaker', 'DavidWhittaker'], ['digmug', 'DigMugEdit'], ['dtl', 'Dtl'], ['p40a', 'P40aEdit'], ['adplug', 'AdPlugPlayer']]);
const p40a = (await import(join(process.cwd(), 'public/p40a/P40aEdit.js'))) as { default: CreateP40aEdit };
await loadP40aCodec((opts) => p40a.default({ ...opts, locateFile: (f: string) => join(process.cwd(), 'public/p40a', f) }));

interface Case {
  id: string;
  load: () => Promise<TrackerSong>;
  /** Exports the song and reads the file back with our importer. */
  roundTrip: (song: TrackerSong) => Promise<TrackerSong>;
  /** The writer takes parts of the loaded file that the song does not hold: leave the file in place. */
  needsSource?: boolean;
  /** The instrument taken out; default the first one that no cell uses, else the first. */
  gone?: number;
}

const exact = (b: Uint8Array): ArrayBuffer => Uint8Array.from(b).buffer;

const layoutCase = (id: string, more: Partial<Case> = {}, fixture = LAYOUT_FIXTURES[id]): Case => ({
  id,
  load: () => parseAs(fixture, readFixture(fixture)),
  roundTrip: async (song) => parseAs(fixture, await invokeLayoutExport(id, song)),
  ...more,
});
const namedCase = (id: string, more: Partial<Case> = {}): Case => {
  const fixture = NAMED_EXPORTERS.find((e) => e.id === id)!.fixture!;
  return {
    id,
    load: () => parseAs(fixture, readFixture(fixture)),
    roundTrip: async (song) => parseAs(fixture, await invokeNamedExport(id, song)),
    ...more,
  };
};
/** A sampled four-channel song, for writers whose own format has no song that reaches them. */
const sampled = () => namedCase('digiBooster').load();

/**
 * The SMUS importer numbers instruments in reading order and skips an INS1 without a name, so a gap moves every later id.
 * The file itself names them by register: number the song as the file does (register r = instrument r + 1).
 */
async function smusByRegister(file: Uint8Array): Promise<TrackerSong> {
  const registers: number[] = [];
  const v = new DataView(file.buffer, file.byteOffset, file.byteLength);
  for (let at = 12; at + 8 <= file.length; at += 8 + ((v.getUint32(at + 4) + 1) & ~1)) {
    if (String.fromCharCode(...file.subarray(at, at + 4)) === 'INS1' && v.getUint32(at + 4) > 4) registers.push(file[at + 8]);
  }
  const song = await parseAs(LAYOUT_FIXTURES.iffSmus, file);
  expect(registers.length).toBe(song.instruments.length);
  for (const cell of allCells(song)) if (cell.instrument > 0) cell.instrument = registers[cell.instrument - 1] + 1;
  song.instruments = song.instruments.map((inst, i) => ({ ...inst, id: registers[i] + 1, parameters: { ...inst.parameters, sonixIndex: registers[i] } }));
  return song;
}

const LAYOUT_CASES: Case[] = [
  ...['musicLine', 'digitalSymphony', 'kris', 'deltaMusic1', 'sonicArranger', 'tfmx', 'gameMusicCreator', 'quadraComposer',
    'digiBoosterPro', 'faceTheMusic', 'soundFactory', 'soundControl', 'c67', 'ims', 'stp'].map((id) => layoutCase(id)),
  // These formats have no "no instrument" beside a note: the file's 0 is instrument 1. A silenced cell reads back as 1, so
  // 1 has to stay in the song.
  ...['hippelCoSo', 'deltaMusic2', 'tcbTracker', 'composer667'].map((id) => layoutCase(id, { gone: 2 })),
  ...['stx', 'ult', 'unic'].map((id) => layoutCase(id, { needsSource: true })),
  // The usual fixture plays instrument 1 only.
  layoutCase('soundfx', {}, 'public/data/songs/soundfx/batdance.sfx'),
  // The only Synthesis song has two instruments and plays the first: play the second.
  layoutCase('synthesis', {
    load: async () => {
      const song = await parseAs(LAYOUT_FIXTURES.synthesis, readFixture(LAYOUT_FIXTURES.synthesis));
      for (const cell of allCells(song)) if (cell.instrument === 1) cell.instrument = 2;
      return song;
    },
  }),
  // The sounds sit in one list that every instrument carries, written whole; only the names came from the list order, and
  // the fixture stores none. Every instrument also carries the list of all names, where the one taken out is blank.
  layoutCase('sawteeth', {
    load: async () => {
      const song = await parseAs(LAYOUT_FIXTURES.sawteeth, readFixture(LAYOUT_FIXTURES.sawteeth));
      for (const inst of song.instruments) inst.name = `Sound ${inst.id}`;
      return song;
    },
    roundTrip: async (song) => {
      const back = await parseAs(LAYOUT_FIXTURES.sawteeth, await invokeLayoutExport('sawteeth', song));
      for (const inst of back.instruments) delete (inst.sawteeth as { instrumentNames?: string[] } | undefined)?.instrumentNames;
      return back;
    },
  }),
  // Instrument 1 stays: a track that names no register plays register 0.
  layoutCase('iffSmus', { gone: 2, roundTrip: async (song) => smusByRegister(await invokeLayoutExport('iffSmus', song)) }),
  // No song of the format here plays two sounds: the fixtures are empty templates, the one Chuck Biscuits song plays one, and howiedavies.nru is a Howie Davies rip.
  ...['chuckBiscuits', 'dsm_dyn', 'xmf', 'amosMusicBank'].map((id) => layoutCase(id, { load: () => sampled() })),
  layoutCase('nru', { load: () => sampled() }),
];

const CASES: Case[] = [
  ...LAYOUT_CASES,
  ...['octaMED', 'hivelyHVL', 'hivelyAHX', 'digiBooster'].map((id) => namedCase(id)),
  // FC has no "no instrument" beside a note either.
  namedCase('fc', { gone: 2 }),
  // The first sample no cell uses is 27, and after it the song plays only empty ones.
  namedCase('oktalyzer', { gone: 2 }),
  {
    id: 'dss',
    load: async () => (await import('@lib/import/formats/DigitalSoundStudioParser')).parseDigitalSoundStudioFile(readFixture('public/data/songs/digital-sound-studio/zrimay.dss'), 'zrimay.dss')!,
    roundTrip: async (song) => (await import('@lib/import/formats/DigitalSoundStudioParser')).parseDigitalSoundStudioFile(
      await normalizeExport(await (await import('../DSSExporter')).exportDSS(song)), 'zrimay.dss')!,
  },
  {
    id: 'dtm',
    load: async () => (await import('@lib/import/formats/DTMParser')).parseDTMFile(exact(readFixture('public/data/songs/digital-tracker-dtm/sonic subspace.dtm')), 'a.dtm'),
    roundTrip: async (song) => (await import('@lib/import/formats/DTMParser')).parseDTMFile(
      exact(await normalizeExport(await (await import('../DTMExporter')).exportDTM(song))), 'a.dtm'),
  },
  {
    id: 'startrekkerAM',
    load: async () => (await import('@lib/import/formats/StartrekkerAMParser')).parseStartrekkerAMFile(
      exact(readFixture('public/data/songs/startrekker-am/amsyntdemo.mod')), 'a.mod', exact(readFixture('public/data/songs/startrekker-am/amsyntdemo.mod.nt')))!,
    roundTrip: async (song) => {
      const out = await (await import('../StartrekkerAMExporter')).exportStartrekkerAM(song);
      return (await import('@lib/import/formats/StartrekkerAMParser')).parseStartrekkerAMFile(
        await out.modData.arrayBuffer(), 'a.mod', await out.ntData.arrayBuffer())!;
    },
  },
  {
    id: 'octaMEDFromSamples',
    load: sampled,
    roundTrip: async (song) => (await import('@lib/import/formats/MEDParser')).parseMEDFile(
      exact(await normalizeExport(await (await import('../OctaMEDExporter')).exportOctaMED(song))), 'a.med'),
  },
  {
    id: 'xm',
    load: sampled,
    roundTrip: async (song) => (await import('@lib/import/formats/XMParser')).parseXMFile(
      exact(await normalizeExport(await (await import('../XMExporter')).exportAsXM(song.patterns, song.instruments))), 'a.xm'),
  },
  {
    id: 'jamCrackerFromSamples',
    load: sampled,
    roundTrip: async (song) => (await import('@lib/import/formats/JamCrackerParser')).parseJamCrackerFile(
      exact((await import('../jamExport')).buildJamBytes(song).bytes), 'a.jam'),
  },
  {
    id: 'soundMonFromSamples',
    gone: 2, // the format holds 15 instruments and the first one no cell uses is 16
    load: sampled,
    roundTrip: async (song) => (await import('@lib/import/formats/SoundMonParser')).parseSoundMonFile(
      exact(await normalizeExport(await (await import('../soundMonExport')).exportSongToSoundMon(song))), 'a.bp'),
  },
];

const allCells = (song: TrackerSong) => song.patterns.flatMap((p) => p.channels.flatMap((c) => c.rows));

/** Everything that makes the sound, without ids and places in the file (the taken-out sample moves those). */
function sound(inst: InstrumentConfig | undefined): string {
  if (!inst) return 'none';
  return JSON.stringify(inst, (key, value: unknown) => {
    if (/^(id|uadeChipRam|metadata|url)$|offset|addr|ptr|base/i.test(key)) return undefined;
    if (value instanceof ArrayBuffer) return Buffer.from(value).toString('base64');
    if (ArrayBuffer.isView(value)) return Buffer.from(value.buffer, value.byteOffset, value.byteLength).toString('base64');
    return value;
  });
}

/** The song as the writer that builds the whole file sees it, with instrument `gone` silent, or out of the list too. */
async function songWithout(c: Case, takeOut: boolean): Promise<TrackerSong> {
  const song = await c.load();
  if (!c.needsSource) {
    for (const key of Object.keys(song)) {
      if (/FileData$|^startrekkerAMNtData$|^hivelyNative$|^sawteethStored$|^sawteethGridSource$/.test(key)) delete (song as unknown as Record<string, unknown>)[key];
    }
  }
  const used = new Set(allCells(song).map((cell) => cell.instrument).filter((n) => song.instruments.some((i) => i.id === n)));
  const last = Math.max(...used);
  const early = song.instruments.map((i) => i.id).filter((n) => n < last);
  const gone = c.gone ?? early.find((n) => !used.has(n)) ?? early[0];
  expect(early, `${c.id}: the song needs an instrument before its last used one`).toContain(gone);
  for (const cell of allCells(song)) if (cell.instrument === gone) cell.instrument = 0;
  if (takeOut) song.instruments = song.instruments.filter((i) => i.id !== gone);
  return song;
}

/** Cells whose instrument number or sound differs between the two files. */
function wrongCells(a: TrackerSong, b: TrackerSong): string[] {
  const soundsOf = (s: TrackerSong) => new Map(s.instruments.map((i) => [i.id, sound(i)]));
  const [sa, sb] = [soundsOf(a), soundsOf(b)];
  const [ca, cb] = [allCells(a), allCells(b)];
  const wrong: string[] = ca.length === cb.length ? [] : [`${ca.length} cells against ${cb.length}`];
  ca.forEach((cell, i) => {
    const n = cell.instrument ?? 0;
    const m = cb[i]?.instrument ?? 0;
    if (n !== m || (n > 0 && sa.get(n) !== sb.get(n))) wrong.push(`cell ${i}: ${n} ${sa.get(n)?.slice(0, 60)} against ${m} ${sb.get(m)?.slice(0, 60)}`);
  });
  return wrong;
}

describe('a song with a gap in its instrument ids keeps the instrument of every cell', () => {
  it('names only exporters that exist', () => {
    for (const c of LAYOUT_CASES) expect(LAYOUT_EXPORTERS[c.id], c.id).toBeDefined();
  });

  it.each(CASES.map((c) => [c.id, c] as const))('%s', async (_id, c) => {
    slots.off = false;
    const whole = await c.roundTrip(await songWithout(c, false));
    const gap = await c.roundTrip(await songWithout(c, true));
    expect(allCells(whole).some((cell) => (cell.instrument ?? 0) > 0)).toBe(true);
    expect(wrongCells(whole, gap).slice(0, 3)).toEqual([]);

    slots.off = true;
    try {
      const old = await c.roundTrip(await songWithout(c, true)).catch(() => null);
      expect(old === null || wrongCells(whole, old).length > 0, 'the old writer is right too: this case proves nothing').toBe(true);
    } finally {
      slots.off = false;
    }
  }, 120_000);

  it('MusicLine: every instrument of a rebuilt module, and a saved instrument file, keeps its own sample', async () => {
    const { parseMusicLineInstrument } = await import('@lib/import/formats/MusicLineParser');
    const { exportMusicLineInstrument } = await import('../MusicLineExporter');
    const c = CASES.find((x) => x.id === 'musicLine')!;
    const song = await c.load();
    delete (song as Partial<TrackerSong>).musiclineFileData;
    const pcm = (inst: InstrumentConfig | null | undefined) => (inst?.sample?.audioBuffer ? Buffer.from(inst.sample.audioBuffer).toString('base64') : 'none');
    const back = await c.roundTrip(song);
    // The raw-wave instruments are written at their shortened loop; the sampled ones come back whole.
    const sampledOnes = song.instruments.filter((i) => !i.metadata?.mlSynthConfig);
    expect(sampledOnes.length).toBeGreaterThan(3);
    for (const inst of sampledOnes) {
      expect(pcm(back.instruments.find((i) => i.id === inst.id)) === pcm(inst), `instrument ${inst.id} in the module`).toBe(true);
      expect(pcm(parseMusicLineInstrument(exportMusicLineInstrument(inst))) === pcm(inst), `instrument ${inst.id} alone`).toBe(true);
    }
  });

  it('Composer 669: a cell keeps its instrument number', async () => {
    const c = CASES.find((x) => x.id === 'composer667')!;
    const song = await c.load();
    delete (song as Partial<TrackerSong>).uadeEditableFileData;
    delete (song as Partial<TrackerSong>).libopenmptFileData;
    const back = await c.roundTrip(song);
    expect(new Set(allCells(song).map((cell) => cell.instrument)).size).toBeGreaterThan(10);
    expect(allCells(back).map((cell) => cell.instrument)).toEqual(allCells(song).map((cell) => cell.instrument));
  });

  it.each(['kris', 'soundMonFromSamples', 'dsm_dyn', 'digitalSymphony', 'xm'])('%s: samples come back as they were, also behind one with an odd length', async (id) => {
    const song = await sampled();
    const back = await CASES.find((x) => x.id === id)!.roundTrip(song);
    // High bytes of the 16-bit WAV = the 8-bit sample.
    const pcm = (s: TrackerSong, n: number) => new Uint8Array(s.instruments.find((i) => i.id === n)!.sample!.audioBuffer!.slice(44)).filter((_, k) => k & 1);
    expect(pcm(song, 2).length % 2).toBe(1);
    for (const n of [1, 2, 3, 4]) {
      const [was, now] = [pcm(song, n), pcm(back, n)];
      // An odd last byte is dropped or padded, and some importers clear the first word.
      expect(Math.abs(now.length - was.length), `length of sample ${n}`).toBeLessThan(2);
      const end = Math.min(was.length, now.length);
      expect(Buffer.from(now.slice(2, end)).equals(Buffer.from(was.slice(2, end))), `sample ${n}`).toBe(true);
    }
  });

  it('SidMon 1 writes no record of another instrument when the first one is deleted', async () => {
    const rel = LAYOUT_FIXTURES.sidmon1;
    const song = await parseAs(rel, readFixture(rel));
    const whole = await invokeLayoutExport('sidmon1', song);
    const without = await invokeLayoutExport('sidmon1', { ...song, instruments: song.instruments.slice(1) });
    expect(Buffer.from(without).equals(Buffer.from(whole))).toBe(true);
  });
});

describe('instrument table order', () => {
  const inst = (id: number): InstrumentConfig => ({ id, name: `i${id}`, type: 'sample', synthType: 'Sampler', effects: [], volume: 0, pan: 0 });

  it('leaves a list without gaps alone, so its file stays byte for byte the same', () => {
    const list = [inst(1), inst(2)];
    const song = { instruments: list };
    expect(instrumentsBySlot(list)).toBe(list);
    expect(withInstrumentSlots(song as TrackerSong)).toBe(song);
  });

  it('puts instrument n at entry n, with an empty one in a gap', () => {
    expect(instrumentsBySlot([inst(4), inst(2)]).map((i) => [i.id, i.name])).toEqual([[1, ''], [2, 'i2'], [3, ''], [4, 'i4']]);
  });
});

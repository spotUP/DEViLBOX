/**
 * Restoring an autosave decodes the stored module again (2026-10-06).
 *
 * Seen twice in one day: a crash-recovery restore brought back the grid and
 * engine fields of the decoder of the day it was saved - an MMD3 song with
 * uadeEditableFileData UADE cannot play, Sound Master cells with a retired
 * effect id showing as '?00'. The restore now runs the parse a fresh load runs
 * on the stored bytes, and keeps only what the user did.
 *
 * One reachability test through applySavedProject (the restore entry); the
 * keep-as-saved cases are decided in the pure function.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { readFileSync } from 'node:fs';
import { songFile } from '../../../test/songPath';

vi.mock('@/engine/ToneEngine', () => {
  const engine = {
    releaseAll: vi.fn(), disposeAllInstruments: vi.fn(), preloadInstruments: vi.fn(async () => {}),
    invalidateInstrument: vi.fn(), setBPM: vi.fn(),
  };
  return { getToneEngine: () => engine };
});
vi.mock('@stores/useInstrumentTypeStore', () => ({
  useInstrumentTypeStore: { getState: () => ({ resetClassified: () => {}, classifyInstruments: () => {} }) },
}));
const parseCalls = vi.hoisted(() => ({ n: 0, lastName: '' }));
vi.mock('@/lib/import/parseModuleToSong', async (importOriginal) => {
  const real = await importOriginal<typeof import('@/lib/import/parseModuleToSong')>();
  return {
    ...real,
    parseModuleToSong: (async (file: File, ...rest: unknown[]) => {
      parseCalls.n++;
      parseCalls.lastName = file.name;
      return (real.parseModuleToSong as (...a: unknown[]) => Promise<unknown>)(file, ...rest);
    }) as typeof real.parseModuleToSong,
  };
});

const NAME = 'bounty hunter - outro (remixed).mmd3';

function b64(buf: ArrayBuffer | Uint8Array): string {
  return Buffer.from(buf instanceof Uint8Array ? buf : new Uint8Array(buf)).toString('base64');
}

/** A project as the stale build saved it: the real song's bytes under the UADE field, one cell edited. */
async function staleProject() {
  const { parseMEDFile } = await import('@/lib/import/formats/MEDParser');
  const { baselineOf } = await import('@/lib/song/gridBaseline');
  const { makeEmptyTestSnapshot } = await import('@hooks/useProjectPersistence');
  const raw = readFileSync(songFile(NAME));
  const bytes = raw.buffer.slice(raw.byteOffset, raw.byteOffset + raw.byteLength) as ArrayBuffer;
  const song = parseMEDFile(bytes, NAME);

  const patterns = structuredClone(song.patterns);
  const baseline = baselineOf(patterns);
  const edited = { ...patterns[0].channels[0].rows[3], note: 49 };
  patterns[0].channels[0].rows[3] = edited;
  // A cell the stale decoder got wrong and the user never touched: the baseline holds the stale hash.
  const staleCell = { ...patterns[0].channels[1].rows[5], effTyp: 0x2a, eff: 0x77 };
  patterns[0].channels[1].rows[5] = staleCell;
  const { hashCell } = await import('@/lib/song/gridBaseline');
  const ch1 = patterns[0].channels.slice(0, 1).reduce((n, c) => n + c.rows.length, 0);
  baseline[0][ch1 + 5] = hashCell(staleCell);

  const project = makeEmptyTestSnapshot() as unknown as Record<string, unknown>;
  Object.assign(project, {
    patterns,
    instruments: song.instruments,
    patternOrder: song.songPositions,
    bpm: song.initialBPM,
    nativeEngineData: { uadeEditableFileData: b64(bytes) },
    nativeEngineMeta: { uadeEditableFileName: NAME },
    gridBaseline: baseline,
    mixer: { channels: [{ volume: 0.37 }] },
  });
  delete project.nativeCompanionFiles;
  return { project, edited, staleCell, fresh: song };
}

describe('restoring an autosave', () => {
  beforeEach(() => { parseCalls.n = 0; });

  it('decodes the stored module again: stale engine field gone, edited cell and mixer kept, stale cell replaced', async () => {
    const { project, edited, staleCell, fresh } = await staleProject();
    const { applySavedProject } = await import('@hooks/useProjectPersistence');
    const { useFormatStore } = await import('@stores/useFormatStore');
    const { useTrackerStore } = await import('@stores/useTrackerStore');
    const { useMixerStore } = await import('@stores/useMixerStore');

    expect(await applySavedProject(project as never, { fromRecovery: true })).toBe(true);

    expect(parseCalls.n).toBe(1);
    expect(parseCalls.lastName).toBe(NAME);
    const f = useFormatStore.getState();
    // The decoder of today routes MMD3 to libopenmpt: the UADE bytes of the stale save are gone.
    expect(f.uadeEditableFileData).toBeNull();
    expect(f.libopenmptFileData?.byteLength).toBeGreaterThan(0);

    const rows = useTrackerStore.getState().patterns[0].channels;
    expect(rows[0].rows[3].note).toBe(edited.note);
    expect(rows[1].rows[5]).toEqual(fresh.patterns[0].channels[1].rows[5]);
    expect(rows[1].rows[5]).not.toEqual(staleCell);
    expect(useMixerStore.getState().channels[0]?.volume).toBeCloseTo(0.37);
  }, 60000);

  it('keeps a song without stored module bytes as saved (its edits live in the patterns)', async () => {
    const { restoreFromStoredBytes } = await import('@/lib/song/restoreFromStoredBytes');
    const song = { patterns: [], engine: {} } as never;
    const out = await restoreFromStoredBytes(song, [[1]]);
    expect(out.redecoded).toBe(false);
    expect(out.song).toBe(song);
    expect(parseCalls.n).toBe(0);
  });

  it('carries the saved Sonix sidecars and UADE companions onto the re-decoded song (the next save keeps them)', async () => {
    const { restoreFromStoredBytes } = await import('@/lib/song/restoreFromStoredBytes');
    const { hashCell } = await import('@/lib/song/gridBaseline');
    const row = { note: 0, instrument: 0, volume: 0, effTyp: 0, eff: 0, effTyp2: 0, eff2: 0 };
    const patterns = [{ id: 'p0', name: '', length: 1, channels: [{ id: 'c0', name: '', rows: [row] }] }];
    const sidecars = [{ path: 'sonix/Instruments/1A.instr', data: new ArrayBuffer(4) }];
    const companions = new Map([['Instruments/1A.instr', new ArrayBuffer(4)]]);
    const saved = {
      patterns, instruments: [],
      engine: { sonixFileData: new ArrayBuffer(8), sourceFileName: 'Amazing3.smus', sonixSidecarFiles: sidecars, uadeCompanionFiles: companions },
    } as never;
    // A re-decode that does not rebuild the companions (it was only handed the UADE map).
    const parse = async () => ({ patterns: structuredClone(patterns), instruments: [] }) as never;
    const out = await restoreFromStoredBytes(saved, [[hashCell(row as never)]], parse);
    expect(out.redecoded).toBe(true);
    const eng = out.song.engine as unknown as Record<string, unknown>;
    expect(eng.sonixSidecarFiles).toBe(sidecars);
    expect(eng.uadeCompanionFiles).toBe(companions);
  });

  it('gives a restored SunTronic native song its PCM companions back (saved only as the UADE companion map)', async () => {
    const { decodeNativeEngineFields } = await import('@/lib/export/exporters');
    const pcm = new Uint8Array([1, 2, 3, 4]);
    const eng = decodeNativeEngineFields({ sunTronicSongFileData: b64(new Uint8Array(8)) }, undefined, false,
      { uadeCompanionFiles: [{ name: 'tank1.pcm', data: b64(pcm) }] });
    const list = eng.sunTronicCompanionPcm as Array<{ name: string; data: ArrayBuffer }>;
    expect(list.map((f) => f.name)).toEqual(['tank1.pcm']);
    expect(new Uint8Array(list[0].data)).toEqual(pcm);
    // A re-decode that drops the list (the user switched SunTronic to UADE) still gets the saved one.
    const { restoreFromStoredBytes } = await import('@/lib/song/restoreFromStoredBytes');
    const { hashCell } = await import('@/lib/song/gridBaseline');
    const row = { note: 0, instrument: 0, volume: 0, effTyp: 0, eff: 0, effTyp2: 0, eff2: 0 };
    const patterns = [{ id: 'p0', name: '', length: 1, channels: [{ id: 'c0', name: '', rows: [row] }] }];
    const saved = { patterns, instruments: [], engine: { ...eng, sourceFileName: 'tank1.pc' } } as never;
    const parse = async () => ({ patterns: structuredClone(patterns), instruments: [] }) as never;
    const out = await restoreFromStoredBytes(saved, [[hashCell(row as never)]], parse);
    expect(out.redecoded).toBe(true);
    expect((out.song.engine as unknown as Record<string, unknown>).sunTronicCompanionPcm).toBe(list);
  });

  it('keeps a song saved without a baseline: its edits cannot be told from the old decoder', async () => {
    const { project } = await staleProject();
    delete project.gridBaseline;
    const { applySavedProject } = await import('@hooks/useProjectPersistence');
    const { useFormatStore } = await import('@stores/useFormatStore');
    expect(await applySavedProject(project as never, { fromRecovery: true })).toBe(true);
    expect(parseCalls.n).toBe(0);
    expect(useFormatStore.getState().uadeEditableFileData?.byteLength).toBeGreaterThan(0);
  }, 60000);

  it('a restored JayTrax session shows today\'s decoder output, not the cells saved before a parser fix', async () => {
    const { parseModuleToSong } = await import('@/lib/import/parseModuleToSong');
    const { baselineOf, hashCell } = await import('@/lib/song/gridBaseline');
    const { restoreFromStoredBytes } = await import('@/lib/song/restoreFromStoredBytes');
    const raw = readFileSync(songFile('popcorn.jxs'));
    const bytes = raw.buffer.slice(raw.byteOffset, raw.byteOffset + raw.byteLength) as ArrayBuffer;
    const decoded = await parseModuleToSong(new File([bytes], 'popcorn.jxs'));
    const jxs = (decoded as unknown as Record<string, unknown>).jxsFileData as ArrayBuffer;
    expect(jxs.byteLength).toBeGreaterThan(0);

    // The save of the stale build: one cell the old parser got wrong (its hash is the baseline, so it is decoder output)
    // and one cell the user edited (its hash differs from the baseline).
    const patterns = structuredClone(decoded.patterns);
    const baseline = baselineOf(patterns);
    const stale = { ...patterns[0].channels[0].rows[2], note: 77, effTyp: 0x2a, eff: 0x77 };
    patterns[0].channels[0].rows[2] = stale;
    baseline[0][2] = hashCell(stale);
    const edited = { ...patterns[0].channels[1].rows[4], note: 49 };
    patterns[0].channels[1].rows[4] = edited;
    const rows0 = patterns[0].channels[0].rows.length;
    expect(baseline[0][rows0 + 4]).not.toBe(hashCell(edited));

    const saved = {
      patterns, instruments: decoded.instruments,
      engine: { jxsFileData: jxs, sourceFileName: 'popcorn.jxs' },
    } as never;
    const out = await restoreFromStoredBytes(saved, baseline);

    expect(out.reason).toBeUndefined();
    expect(out.redecoded).toBe(true);
    const rows = out.song.patterns[0].channels;
    expect(rows[0].rows[2]).toEqual(decoded.patterns[0].channels[0].rows[2]);
    expect(rows[0].rows[2]).not.toEqual(stale);
    expect(rows[1].rows[4]).toEqual(edited);
    expect((out.song.engine as unknown as Record<string, unknown>).sourceFileName).toBe('popcorn.jxs');
  }, 60000);
});

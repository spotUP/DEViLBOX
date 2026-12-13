/**
 * The branch bodies behind openSong (U4.1): SunVox, V2M, AdPlug, GoatTracker,
 * MIDI and the .dbx project each open through openSong, by their real file,
 * and the branch RAN (sentinel on the songBranches function, counted) and
 * handed its song to applySong once. One reachability test per branch; what a
 * branch does with its format is tested where that format lives.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve, dirname, basename } from 'node:path';
import { fileURLToPath } from 'node:url';

vi.mock('@/engine/ToneEngine', () => {
  const engine = {
    releaseAll: vi.fn(), disposeAllInstruments: vi.fn(), preloadInstruments: vi.fn(async () => {}),
    invalidateInstrument: vi.fn(), setBPM: vi.fn(), ensureInstrumentReady: vi.fn(),
  };
  return { getToneEngine: () => engine };
});
vi.mock('@/stores/useNotificationStore', () => ({ notify: { success: vi.fn(), error: vi.fn(), warning: vi.fn(), info: vi.fn() } }));
vi.mock('@/lib/modland/ModlandDetector', () => ({ checkModlandFile: vi.fn(async () => ({ found: true })), markKnownSource: vi.fn(), isKnownSource: () => true }));
vi.mock('@stores/useInstrumentTypeStore', () => ({
  useInstrumentTypeStore: { getState: () => ({ resetClassified: () => {}, classifyInstruments: () => {} }) },
}));
vi.mock('@/lib/songdb', () => ({ computeSongDBHash: () => '', lookupSongDB: async () => null }));
vi.mock('@/lib/song/songBranches', async (importOriginal) => {
  const real = await importOriginal<typeof import('@/lib/song/songBranches')>();
  return {
    ...real,
    loadSongFile: vi.fn(real.loadSongFile),
    loadV2MFile: vi.fn(real.loadV2MFile),
    loadAdPlugFile: vi.fn(real.loadAdPlugFile),
  };
});
// The AdPlug WASM does not load in node: the extractor is the one replaced piece, it returns the song it is told to.
const adplug = vi.hoisted(() => ({ song: null as unknown }));
vi.mock('@/lib/import/formats/AdPlugWasmExtractor', () => ({ extractAdPlugPatterns: vi.fn(async () => adplug.song) }));
vi.mock('@/lib/song/applySong', async (importOriginal) => {
  const real = await importOriginal<typeof import('@/lib/song/applySong')>();
  return { ...real, applySong: vi.fn(real.applySong) };
});

import { openSong } from '@/lib/song/openSong';
import * as branches from '@/lib/song/songBranches';
import { applySong } from '@/lib/song/applySong';
import { useTrackerStore } from '@/stores/useTrackerStore';
import { useInstrumentStore } from '@/stores/useInstrumentStore';
import { compressProject } from '@/lib/projectCompression';
import { emptyPattern } from '@/lib/import/formats/Sc68Parser';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../../../..');
const bytesOf = (rel: string): ArrayBuffer => {
  const b = readFileSync(resolve(ROOT, rel));
  return b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength) as ArrayBuffer;
};

const open = (name: string, bytes: ArrayBuffer) => openSong({ kind: 'bytes', name, bytes }, { origin: 'mcp' });

describe('every branch behind openSong is reached through it', { timeout: 120000 }, () => {
  beforeEach(() => {
    vi.mocked(branches.loadSongFile).mockClear();
    vi.mocked(branches.loadV2MFile).mockClear();
    vi.mocked(branches.loadAdPlugFile).mockClear();
    vi.mocked(applySong).mockClear();
  });

  // The editor mode of a branch comes from its format (applyEditorMode on the
  // song's engine fields): the branches that fill their own store without a
  // custom editor (SunVox has its own pattern view, V2M and MIDI play through
  // a feeder) open in the classic editor; only GoatTracker has an editor mode.
  it.each([
    ['MIDI', 'public/data/songs/midi/drum_song.mid', 'project', 'loadSongFile', 'classic'],
    ['SunVox', 'public/data/songs/sunvox/last blow.sunvox', 'sunvox', 'loadSongFile', 'classic'],
    ['V2M', 'src/__tests__/fixtures/open-song/test.v2m', 'v2m', 'loadV2MFile', 'classic'],
  ] as const)('%s opens through openSong and its branch applies the song once', async (_label, rel, kind, branch, editorMode) => {
    const r = await open(basename(rel), bytesOf(rel));
    expect(r).toMatchObject({ ok: true, kind, editorMode });
    expect(vi.mocked(branches[branch])).toHaveBeenCalledTimes(1);
    expect(vi.mocked(applySong)).toHaveBeenCalledTimes(1);
    expect(useTrackerStore.getState().patterns.length).toBeGreaterThan(0);
  });

  it('GoatTracker opens through the one apply step: unloaded first, generation bumped, GTUltra store filled from the applied song', async () => {
    const rel = 'public/data/songs/goat-tracker-ultra/$3jammar-akhbar.sng';
    const { useSongLoadStore } = await import('@/stores/useSongLoadStore');
    const { useGTUltraStore } = await import('@/stores/useGTUltraStore');
    const { useFormatStore } = await import('@/stores/useFormatStore');
    useGTUltraStore.getState().setPendingSongData(null);
    const before = useSongLoadStore.getState().generation;
    let generationAtApply = -1;
    let appliedBytes = 0;
    const real = (await vi.importActual<typeof import('@/lib/song/applySong')>('@/lib/song/applySong')).applySong;
    vi.mocked(applySong).mockImplementationOnce(async (song, source) => {
      generationAtApply = useSongLoadStore.getState().generation;
      appliedBytes = song.engine.goatTrackerData?.byteLength ?? 0;
      await real(song, source);
    });

    const r = await open(basename(rel), bytesOf(rel));

    expect(r).toMatchObject({ ok: true, kind: 'goatTracker', editorMode: 'goattracker' });
    expect(vi.mocked(branches.loadSongFile)).toHaveBeenCalledTimes(1);
    expect(vi.mocked(applySong)).toHaveBeenCalledTimes(1);
    expect(generationAtApply).toBeGreaterThan(before);
    expect(appliedBytes).toBe(bytesOf(rel).byteLength);
    expect(useFormatStore.getState().goatTrackerData?.byteLength).toBe(appliedBytes);
    expect(useGTUltraStore.getState().pendingSongData?.byteLength).toBe(appliedBytes);
    expect(useGTUltraStore.getState().songName).toBe('$3jammar-akhbar');
    // The GoatTracker editor is the view, never the scope view: the mode is the format's.
    expect(useFormatStore.getState().editorMode).toBe('goattracker');
    expect(useFormatStore.getState().c64SidFileData).toBeNull();
  });

  it('AdPlug opens through openSong, extracts, and applies the song once', async () => {
    // a song to hand back: any parsed one, with the OPL fields an extraction carries
    expect((await open('drum_song.mid', bytesOf('public/data/songs/midi/drum_song.mid'))).ok).toBe(true);
    adplug.song = {
      name: 'adagio', format: 'AdPlug', patterns: structuredClone(useTrackerStore.getState().patterns), instruments: structuredClone(useInstrumentStore.getState().instruments),
      songPositions: [0], initialBPM: 125, initialSpeed: 6, adplugFileData: new ArrayBuffer(4), adplugFileName: 'ADAGIO.DFM',
    };
    vi.mocked(branches.loadSongFile).mockClear();
    vi.mocked(applySong).mockClear();

    const rel = 'src/__tests__/fixtures/open-song/ADAGIO.DFM';
    const r = await open(basename(rel), bytesOf(rel));

    expect(r, JSON.stringify(r)).toMatchObject({ ok: true, kind: 'adplug' });
    expect(vi.mocked(branches.loadAdPlugFile)).toHaveBeenCalledTimes(1);
    expect(vi.mocked(branches.loadSongFile)).not.toHaveBeenCalled();
    expect(vi.mocked(applySong)).toHaveBeenCalledTimes(1);
  });

  it('a .dbx project opens through openSong and applies as a project', async () => {
    const mod = 'public/data/songs/mod/a sleep so deep.mod';
    expect((await open('a sleep so deep.mod', bytesOf(mod))).ok).toBe(true);
    const patterns = useTrackerStore.getState().patterns;
    const instruments = useInstrumentStore.getState().instruments;
    const project = { metadata: { name: 'branch project' }, bpm: 125, speed: 6, patterns, instruments, patternOrder: patterns.map((_p, i) => i) };
    const dbx = compressProject(JSON.stringify(project));
    vi.mocked(branches.loadSongFile).mockClear();
    vi.mocked(applySong).mockClear();

    const r = await open('branch.dbx', dbx);

    expect(r).toMatchObject({ ok: true, kind: 'project' });
    expect(r.ok && r.message).toContain('branch project');
    expect(vi.mocked(branches.loadSongFile)).toHaveBeenCalledTimes(1);
    expect(vi.mocked(applySong)).toHaveBeenCalledTimes(1);
    expect(vi.mocked(applySong).mock.calls[0][1]).toBe('project');
  });

  describe('TD-3 pattern files', () => {
    const rel = 'public/data/songs/behringer-td-3/Acid Pattern 8.seq';
    const openTD3 = (replacePatterns: boolean) =>
      openSong({ kind: 'bytes', name: basename(rel), bytes: bytesOf(rel) }, { origin: 'mcp', td3: { replacePatterns } });

    it('replace mode opens through the one apply step: unloaded first, the song lands, stores hold only the TD-3 song', async () => {
      const { useSongLoadStore } = await import('@/stores/useSongLoadStore');
      const { useProjectStore } = await import('@/stores/useProjectStore');
      expect((await open('drum_song.mid', bytesOf('public/data/songs/midi/drum_song.mid'))).ok).toBe(true);
      vi.mocked(applySong).mockClear();
      const before = useSongLoadStore.getState().generation;
      let generationAtApply = -1;
      const real = (await vi.importActual<typeof import('@/lib/song/applySong')>('@/lib/song/applySong')).applySong;
      vi.mocked(applySong).mockImplementationOnce(async (song, source) => {
        generationAtApply = useSongLoadStore.getState().generation;
        await real(song, source);
      });

      const r = await openTD3(true);

      expect(r, JSON.stringify(r)).toMatchObject({ ok: true });
      expect(vi.mocked(applySong)).toHaveBeenCalledTimes(1);
      expect(generationAtApply).toBeGreaterThan(before);
      const instruments = useInstrumentStore.getState().instruments;
      expect(instruments.map((i) => i.synthType)).toEqual(['TB303']);
      const patterns = useTrackerStore.getState().patterns;
      expect(patterns.length).toBeGreaterThan(0);
      expect(patterns.every((p) => p.channels[0].instrumentId === instruments[0].id)).toBe(true);
      expect(useProjectStore.getState().metadata.author).toBe('TD-3 Import');
    });

    it('append mode stays an edit: no apply step, the loaded song keeps its instruments and gains the patterns', async () => {
      expect((await open('drum_song.mid', bytesOf('public/data/songs/midi/drum_song.mid'))).ok).toBe(true);
      const patternsBefore = useTrackerStore.getState().patterns.length;
      const instrumentsBefore = useInstrumentStore.getState().instruments.length;
      vi.mocked(applySong).mockClear();

      const r = await openTD3(false);

      expect(r, JSON.stringify(r)).toMatchObject({ ok: true });
      expect(vi.mocked(applySong)).not.toHaveBeenCalled();
      expect(useTrackerStore.getState().patterns.length).toBeGreaterThan(patternsBefore);
      expect(useInstrumentStore.getState().instruments.length).toBe(instrumentsBefore + 1);
    });

    // Reported 2026-10-21: appending to a new song played one empty pattern, then the TD-3 one.
    it('append mode onto a blank song plays the TD-3 pattern first, not the blank pattern', async () => {
      const tracker = useTrackerStore.getState();
      tracker.loadPatterns([emptyPattern(4, 64)]);
      tracker.setPatternOrder([0]);

      expect((await openTD3(false)).ok).toBe(true);

      const { patterns, patternOrder } = useTrackerStore.getState();
      expect(patternOrder[0]).toBe(0);
      expect(patterns[0].channels[0].rows.some((r) => r.note > 0)).toBe(true);
      expect(patternOrder.every((i) => patterns[i].channels.some((c) => c.rows.some((r) => r.note > 0)))).toBe(true);
    });

    // Census 2026-12-13: an open without the dialog's choice took the append branch, lost td3FileData and exported .xm.
    it('an open without a replace/append choice is a song load: unedited export is the source .seq, one note edit moves one pitch byte', async () => {
      const src = new Uint8Array(bytesOf('public/data/songs/behringer-td-3/Acid Pattern 1.seq'));
      expect((await openSong({ kind: 'bytes', name: 'Acid Pattern 1.seq', bytes: src.slice().buffer }, { origin: 'mcp' })).ok).toBe(true);
      const { liveTrackerSong } = await import('@/lib/song/liveSong');
      const { exportNativeSong } = await import('@/lib/export/nativeExportRouter');
      const out = await exportNativeSong(liveTrackerSong());
      expect(out?.filename.endsWith('.seq')).toBe(true);
      expect(Array.from(out!.data)).toEqual(Array.from(src));

      const tracker = useTrackerStore.getState();
      const p0 = tracker.patterns[0];
      const rows = p0.channels[0].rows.map((r, i) => (i === 0 ? { ...r, note: r.note + 1 } : r));
      tracker.loadPatterns([{ ...p0, channels: [{ ...p0.channels[0], rows }, ...p0.channels.slice(1)] }, ...tracker.patterns.slice(1)]);
      const edited = await exportNativeSong(liveTrackerSong());
      const diff = Array.from(edited!.data).flatMap((v, i) => (v === src[i] ? [] : [i]));
      expect(edited!.data.length).toBe(src.length);
      expect(diff).toEqual([37]); // first pitch, low nibble (0x0a -> 0x0b)
    });

    it('append mode onto a song with notes keeps its own order and adds the TD-3 patterns at the end', async () => {
      expect((await open('drum_song.mid', bytesOf('public/data/songs/midi/drum_song.mid'))).ok).toBe(true);
      const tracker = useTrackerStore.getState();
      const orderBefore = [tracker.patternOrder[0], tracker.patternOrder[0]];
      tracker.setPatternOrder(orderBefore);
      const patternsBefore = tracker.patterns.length;

      expect((await openTD3(false)).ok).toBe(true);

      const { patterns, patternOrder } = useTrackerStore.getState();
      expect(patternOrder.slice(0, 2)).toEqual(orderBefore);
      expect(patternOrder.slice(2)).toEqual(patterns.slice(patternsBefore).map((_, i) => patternsBefore + i));
    });
  });
});

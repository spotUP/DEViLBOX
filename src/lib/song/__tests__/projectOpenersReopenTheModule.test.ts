/**
 * A song edited in a tab, a revision, a session or a DJ deck came back without its cell layout: its own module format could
 * not be exported any more. Every opener of a saved song decodes the stored module again and puts the saved edits on it.
 */
import 'fake-indexeddb/auto';
import { readdirSync, readFileSync } from 'node:fs';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { importSong } from '@/engine/__tests__/helpers/liveSwapCheck';
import type { SavedSongFields } from '../savedSong';

vi.mock('@/engine/ToneEngine', () => {
  const engine = new Proxy({}, { get: () => () => Promise.resolve() });
  return { getToneEngine: () => engine };
});
vi.mock('@stores/useInstrumentTypeStore', () => ({
  useInstrumentTypeStore: { getState: () => ({ resetClassified: () => {}, classifyInstruments: () => {} }) },
}));
vi.mock('@/stores/useNotificationStore', () => ({ notify: { success: vi.fn(), error: vi.fn(), warning: vi.fn(), info: vi.fn() } }));
vi.mock('@/lib/modland/ModlandDetector', () => ({ checkModlandFile: vi.fn(async () => ({ found: true })) }));
vi.mock('@engine/uade/UADEEngine', async (orig) => ({ ...(await orig<object>()), UADEEngine: { getDeckInstance: () => ({}), hasInstance: () => false, getInstance: () => new Proxy({}, { get: () => () => Promise.resolve() }) } }));
vi.mock('@engine/TrackerReplayer', async (orig) => {
  // The two getters the snapshot reads are values in the replayer: a function there cannot be cloned into a tab or a revision.
  const values: Record<PropertyKey, unknown> = { hasReplacedInstruments: false, replacedInstrumentIds: [] };
  const replayer: object = new Proxy({}, { get: (_t, k) => (k in values ? values[k] : k === 'getSong' ? () => (globalThis as { __liveSong?: () => unknown }).__liveSong?.() ?? null : () => undefined) });
  return { ...(await orig<object>()), getTrackerReplayer: () => replayer, peekTrackerReplayer: () => replayer };
});
vi.mock('@/lib/songdb', () => ({ computeSongDBHash: () => '', lookupSongDB: async () => null }));

const S = 'public/data/songs/';
const SONG = `${S}synthesis/space sound.syn`;
const OTHER = 'src/lib/import/__tests__/fixtures/monotone/PRELUDE.MON';

const tracker = async () => (await import('@/stores/useTrackerStore')).useTrackerStore.getState();
const format = async () => (await import('@/stores/useFormatStore')).useFormatStore.getState();

async function openPath(file: string): Promise<void> {
  await importSong(file);
  (await format()).setSourceFileName(file.split('/').pop()!);
}

/** The open song as its own module file. */
async function exported(): Promise<Buffer | null> {
  const { exportNativeSong } = await import('@/lib/export/nativeExportRouter');
  const out = await exportNativeSong(null, {});
  return out && Buffer.from(out.data);
}

async function savedProject(): Promise<SavedSongFields> {
  const { songDbxBytes } = await import('@/lib/export/exporters');
  const { decompressProject } = await import('@/lib/projectCompression');
  return JSON.parse(decompressProject(songDbxBytes().bytes.slice().buffer as ArrayBuffer)) as SavedSongFields;
}

/** Each entry stores the open song its own way, opens another one, and opens the stored song again. */
const OPENERS: Record<string, () => Promise<void>> = {
  'a project object (project list, MCP)': async () => {
    const project = await savedProject();
    await openPath(OTHER);
    const { loadProjectFromObject } = await import('@hooks/useProjectPersistence');
    expect(await loadProjectFromObject(project)).toBe(true);
  },
  'a revision': async () => {
    const { saveOpenSongBeforeReplace, listLocalRevisions, loadLocalRevision } = await import('@hooks/useProjectPersistence');
    (await import('@/stores/useProjectStore')).useProjectStore.getState().markAsModified();
    await saveOpenSongBeforeReplace();
    const [newest] = await listLocalRevisions();
    expect(newest, 'the open song is a revision').toBeTruthy();
    await openPath(OTHER);
    expect(await loadLocalRevision(newest.key, newest.kind)).toBe(true);
  },
  'a song tab': async () => {
    const { useTabsStore } = await import('@/stores/useTabsStore');
    const first = useTabsStore.getState().activeTabId;
    await useTabsStore.getState().addTab();
    expect((await format()).uadePatternLayout ?? null, 'the new tab holds another song').toBeNull();
    useTabsStore.getState().setActiveTab(first);
  },
  'a session sync': async () => {
    const project = await savedProject();
    await openPath(OTHER);
    const { applyRemotePatch } = await import('@/lib/collaboration/SongSyncLayer');
    applyRemotePatch({ type: 'full_sync', project } as never);
  },
};

describe('a stored song keeps its module format through every opener', { timeout: 120_000 }, () => {
  beforeEach(() => openPath(SONG));

  it.each(Object.entries(OPENERS))('%s: the edited order and the export are back', async (_name, reopen) => {
    const { patternOrder, setPatternOrder } = await tracker();
    const order = [...patternOrder, patternOrder[0]];
    setPatternOrder(order);
    const edited = (await exported())!;
    await reopen();
    await vi.waitFor(async () => expect((await tracker()).patternOrder).toEqual(order), { timeout: 20_000 });
    expect((await format()).uadePatternLayout, 'the cell layout').toBeTruthy();
    expect((await exported())?.equals(edited), 'the export has the edit').toBe(true);
  });

  it.each(Object.entries(OPENERS))('%s: an unedited song is not marked as edited', async (_name, reopen) => {
    const { patternOrder } = await tracker();
    await reopen();
    await vi.waitFor(async () => expect((await tracker()).patternOrder).toEqual(patternOrder), { timeout: 20_000 });
    expect((await exported())?.equals(readFileSync(SONG)), 'the export is the original file').toBe(true);
  });

  it('a DJ deck decodes the module of a .dbx again and leaves the tracker song alone', async () => {
    const { patternOrder, setPatternOrder } = await tracker();
    const order = [...patternOrder, patternOrder[0]];
    setPatternOrder(order);
    const { songDbxBytes } = await import('@/lib/export/exporters');
    const { bytes } = songDbxBytes();
    await openPath(OTHER);
    const before = (await tracker()).patterns;
    const { parseModuleToSong } = await import('@/lib/import/parseModuleToSong');
    const deck = await parseModuleToSong(new File([bytes as BlobPart], 'saved.dbx'), 0, undefined, undefined, undefined, {} as never);
    expect(deck.songPositions).toEqual(order);
    expect(deck.uadePatternLayout, 'decoded again').toBeTruthy();
    expect((await tracker()).patterns).toBe(before);
  });
});

/** The gate for the openers a unit test cannot run (export dialog import, disc renderer) and for the next one somebody adds. */
it('nothing outside savedSong.ts applies a saved song without decoding its module again', () => {
  const calls: string[] = [];
  for (const entry of readdirSync('src', { recursive: true, withFileTypes: true })) {
    const path = `${entry.parentPath}/${entry.name}`;
    if (!entry.isFile() || !/\.tsx?$/.test(entry.name) || path.includes('__tests__') || path === 'src/lib/song/savedSong.ts') continue;
    if (/\bsavedSongToApply\s*[(}]/.test(readFileSync(path, 'utf8').replace(/\/\*[\s\S]*?\*\/|\/\/.*/g, ''))) calls.push(path);
  }
  expect(calls).toEqual([]);
});

/** Files with several tunes: a list where the file is drawn per tune, one over shared patterns, one command-stream file. */
const TUNES: Record<string, string> = {
  CustomMade: `${S}custommade/battle squadron hiscore.cm`,
  'Jesper Olsen': `${S}jesper-olsen/guldkornsexpressen ingame.jo`,
  'Hippel ST': `${S}hippel-st/astaroth.sog`,
  'David Whittaker': 'public/data/songs/david-whittaker/apb.dw',
};

describe('a project keeps the subsong it was saved on', { timeout: 120_000 }, () => {
  // David Whittaker's tunes are counted by its replayer wasm, which the app fetches from public/.
  beforeEach(() => { vi.stubGlobal('fetch', async (url: string) => new Response(readFileSync(`public${new URL(url, 'http://localhost').pathname}`))); });
  afterEach(() => { vi.unstubAllGlobals(); });
  const cells = async () => JSON.stringify((await tracker()).patterns.map((p) => p.channels.map((c) => c.rows.map((r) => [r.note, r.instrument, r.effTyp, r.eff]))));
  const shown = async () => { const f = await format(); return [f.uadeEditableSubsongs ? f.uadeEditableCurrentSubsong : null, f.fileSubsongs?.current ?? null]; };
  const open = async (name: string, bytes: Uint8Array, subsong?: number) => {
    const { openSong } = await import('@/lib/song/openSong');
    const r = await openSong({ kind: 'file', file: new File([bytes as BlobPart], name) }, { origin: 'drop', askForChoices: false, start: false, ...(subsong === undefined ? {} : { subsong }) });
    expect(r.ok, JSON.stringify(r).slice(0, 200)).toBe(true);
  };

  it.each(Object.entries(TUNES))('%s', async (_name, file) => {
    await openPath(OTHER);
    await open(file.split('/').pop()!, readFileSync(file), 1);
    const { switchSubsong, subsongStatus } = await import('@/lib/tracker/subsongSwitch');
    const status = subsongStatus(await format());
    expect(status?.count, 'the file holds several tunes').toBeGreaterThan(1);
    if (status!.current !== 1) await switchSubsong(1);
    const was = { cells: await cells(), shown: await shown(), order: (await tracker()).patternOrder, file: await exported() };
    expect(was.shown).toContain(1);

    const { songDbxBytes } = await import('@/lib/export/exporters');
    for (let round = 1; round <= 2; round++) { // the second save is made from the reopened song
      const { bytes } = songDbxBytes();
      await openPath(OTHER);
      await open('saved.dbx', bytes);
      expect(await shown(), `round ${round}`).toEqual(was.shown);
      expect((await tracker()).patternOrder).toEqual(was.order);
      expect(await cells() === was.cells, `round ${round}: the cells of the tune`).toBe(true);
      expect((await exported())?.equals(was.file!), `round ${round}: the export`).toBe(true);
    }
  });

  it('a project saved without the played subsong opens as saved, on the start tune', async () => {
    await openPath(TUNES['Hippel ST']);
    const project = await savedProject() as SavedSongFields & { nativeEngineMeta: Record<string, unknown> };
    const was = await cells();
    delete project.nativeEngineMeta.uadeEditableCurrentSubsong;
    const { reopenSavedSong } = await import('../savedSong');
    const song = await reopenSavedSong(project);
    expect(song.restoredEditsPending).toBeFalsy();
    const { applySong } = await import('../applySong');
    await applySong(song, 'project');
    expect(await cells() === was).toBe(true);
    expect(await shown()).toEqual([0, null]);
  });
});

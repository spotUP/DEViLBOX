/**
 * An edited klystrack song order was lost at the next cell edit, and neither the .kt file nor the next Play had it: the
 * order list is a projection of the channels' sequences and nothing wrote it back.
 *
 * Real songs, the store's own order actions, the real worklet behind KlysEngine, the real exporter. The exported file is
 * played by the real player and the notes of every row it plays are compared with the edited grid.
 */
import { existsSync, readFileSync } from 'node:fs';
import { beforeAll, describe, expect, it, vi } from 'vitest';
import { startWorklet } from './workletHarness';
import { loadKlysNodeHost, type KlysNodeHost } from './helpers/klysNodeHost';
import { KlysEngine, klysTransform, type KlysSongData } from '@/engine/klystrack/KlysEngine';
import { klysNativeWithSongData } from '@/engine/klystrack/klysSongData';
import { installKlysTrackerProjection, klysNoteToTracker, projectKlysSong } from '@/engine/klystrack/klysTrackerProjection';
import { editedModuleForPlay } from '@/engine/replayer/editedModuleForPlay';
import type { TrackerSong } from '@/engine/TrackerReplayer';
import type { Pattern } from '@/types';
import { parseKlystrack } from '@/lib/import/formats/KlysParser';
import { exportAsKlystrack } from '@/lib/export/KlysExporter';
import { useFormatStore } from '@stores/useFormatStore';
import { useTrackerStore } from '@stores/useTrackerStore';
import { useHistoryStore } from '@stores/useHistoryStore';
import { useCursorStore } from '@stores/useCursorStore';
import { notify } from '@stores/useNotificationStore';

vi.mock('@/hooks/useKlysSongData', () => ({ loadKlysSongData: async () => {} })); // the test loads the engine itself

interface Msg { type?: string; data?: ArrayBuffer }
const DIR = 'third-party/klystrack-src/examples/songs/';
const OCEAN = 'public/data/songs/klystrack/Ocean Loader III.kt';
const STARCHIPS = 'public/StarChips.kt';
/** The last three are in the klystrack source tree, which is not in git: skipped in a clean checkout. */
const SONGS = [OCEAN, STARCHIPS, `${DIR}Diverted_Experience.kt`, `${DIR}dr.happy.kt`, `${DIR}AmsterdamBoppe.kt`];
let host: KlysNodeHost;

/** Open a song in the stores with the real worklet standing behind KlysEngine. */
async function open(name: string) {
  const file = new Uint8Array(readFileSync(name)).slice().buffer;
  const w = await startWorklet('klystrack', 'Klystrack', klysTransform);
  await w.send({ type: 'loadSong', buffer: file.slice(0) });
  const posted = w.posted as unknown as Msg[];
  const data = posted.find((m) => m.type === 'songData') as unknown as KlysSongData;
  const sent: Promise<void>[] = [];
  vi.spyOn(KlysEngine, 'hasInstance').mockReturnValue(true);
  vi.spyOn(KlysEngine, 'getInstance').mockReturnValue(Object.assign(Object.create(KlysEngine.prototype) as object, {
    sendMessage: (m: unknown) => { sent.push(w.send(m)); },
    setSequenceSteps: () => {},
    serializeSong: async () => {
      await Promise.all(sent);
      posted.splice(0);
      await w.send({ type: 'serializeSong' });
      return posted.find((m) => m.type === 'serializeSongResult')!.data!;
    },
  }) as unknown as KlysEngine);
  const native = klysNativeWithSongData(parseKlystrack(file).klysNative!, data);
  useTrackerStore.setState({ patterns: [], patternOrder: [], currentPositionIndex: 0 });
  useFormatStore.setState({ klysNative: native, klysFileData: file, editorMode: 'klystrack' });
  installKlysTrackerProjection();
  await vi.waitFor(() => expect(useTrackerStore.getState().patterns).toHaveLength(projectKlysSong(native).patterns.length));
  await new Promise((r) => setTimeout(r, 40)); // the projection the store change asks for
  const song = { name: 'k', format: 'KT', klysFileData: file, patterns: [], songPositions: [] } as unknown as TrackerSong;
  return { file: new Uint8Array(file), song, native, grid: useTrackerStore.getState().patterns };
}

const exported = async (song: TrackerSong) => new Uint8Array(await (await exportAsKlystrack(song)).data.arrayBuffer());
/** Past the projection's delay and the edit's way to the engine. */
const settle = () => new Promise((r) => setTimeout(r, 60));

/** Play the file to its end; every row's notes against the grid (`positions`: its patterns in playing order). Rows compared. */
function compareWithPlayer(file: Uint8Array, positions: Pattern[], lead: number): number {
  const rows = positions.flatMap((p) => Array.from({ length: p.length }, (_, r) => p.channels.map((c) => c.rows[r].note)));
  host.load(file);
  const seen = new Set<number>();
  let now = host.status();
  for (let i = 0; i < rows.length * 100; i++) {
    host.renderPeak(200); // well under a tick
    const { row, channels } = now;
    now = host.status();
    if (now.row < row) break; // looped
    const want = rows[row - lead];
    // The player takes a row's entries on its first tick: the row's last reading is the one after that.
    if (now.row === row || !want) continue;
    seen.add(row);
    const got = channels.map(({ pattern, step }, ch) => {
      // Pattern 0 step 0 is also what a channel reports that plays nothing.
      if (pattern === 0 && step === 0 && want[ch] === 0) return 0;
      const s = host.getStep(pattern, step);
      return s ? klysNoteToTracker(s.note) : 0;
    });
    expect(got, `song row ${row}`).toEqual(want);
  }
  return seen.size / rows.length;
}

beforeAll(async () => { host = await loadKlysNodeHost(); }, 60_000);

type Edit = { name: string; run: (i: number) => void; order: (all: number[], i: number) => number[] };
const store = () => useTrackerStore.getState();
const EDITS: Edit[] = [
  { name: 'remove', run: (i) => store().removeFromOrder(i), order: (a, i) => a.filter((x) => x !== i) },
  { name: 'duplicate', run: (i) => store().duplicatePosition(i), order: (a, i) => [...a.slice(0, i + 1), ...a.slice(i)] },
  { name: 'insert', run: (i) => store().insertInOrder(i, 0), order: (a, i) => [i, ...a] },
  { name: 'move', run: (i) => store().reorderPositions(i, 0), order: (a, i) => [i, ...a.filter((x) => x !== i)] },
  { name: 'other pattern', run: (i) => store().setPatternOrder(store().patternOrder.map((p, k) => (k === i ? 0 : p))), order: (a, i) => a.map((p) => (p === i ? 0 : p)) },
];

describe('a klystrack order edit is in the exported file and in the next Play', () => {
  for (const name of SONGS) {
    // StarChips takes 96 s here; two cases below also use it. KLYS_ALL=1 runs it, needed after a change to klysOrder.ts.
    it.skipIf(!existsSync(name) || (name === STARCHIPS && !process.env.KLYS_ALL))(name, { timeout: 300_000 }, async () => {
      for (const edit of EDITS) {
        const { song, native, grid, file } = await open(name);
        expect(await exported(song), 'unedited').toEqual(file);
        expect(await editedModuleForPlay(song, { key: 'Klystrack', fileDataKey: 'klysFileData' } as never)).toBeNull();

        // The first position the file can hold this edit at.
        const warned = vi.spyOn(notify, 'warning').mockReturnValue(undefined as never);
        const all = grid.map((_, i) => i);
        const at = all.slice(1).find((i) => {
          warned.mockClear();
          edit.run(i);
          return warned.mock.calls.length === 0;
        });
        expect(at, `${edit.name}: every position refused`).toBeDefined();
        const positions = edit.order(all, at!).map((p) => grid[p]);
        await settle();

        const after = store();
        expect(after.patternOrder.map((p) => after.patterns[p].channels.map((c) => c.rows.map((r) => r.note))), `${edit.name}: grid`)
          .toEqual(positions.map((p) => p.channels.map((c) => c.rows.map((r) => r.note))));
        const out = await exported(song);
        const lead = Math.min(...native.sequences.flatMap((s) => s.entries.map((e) => e.position)));
        expect(compareWithPlayer(out, positions, lead), `${edit.name}: rows compared`).toBeGreaterThan(0.9);
        const play = await editedModuleForPlay(song, { key: 'Klystrack', fileDataKey: 'klysFileData' } as never);
        // Played, not compared by bytes: the saver leaves the padding bits after a packed wavetable unset, so two saves can differ.
        expect(play?.byteLength, `${edit.name}: next Play`).toBe(out.length);
        expect(compareWithPlayer(new Uint8Array(play!), positions, lead), `${edit.name}: next Play, rows compared`).toBeGreaterThan(0.9);
      }
    });
  }

  it('refuses an order that enters a pattern in the middle, and says why', { timeout: 60_000 }, async () => {
    const { song, native, grid, file } = await open(OCEAN);
    const warned = vi.spyOn(notify, 'warning').mockReturnValue(undefined as never);
    const order = [...store().patternOrder];
    const refused = order.filter((i) => { warned.mockClear(); store().placeCopyAtEnd(i); return warned.mock.calls.length > 0 || void store().setPatternOrder([...order]); });
    expect(refused.length).toBeGreaterThan(0);
    warned.mockClear();
    store().placeCopyAtEnd(refused[0]);
    expect(warned.mock.calls[0][0]).toMatch(/Channel \d+ .*: the edit was not written\.$/i);
    expect(store().patternOrder).toEqual(order);
    await settle();
    expect(useFormatStore.getState().klysNative!.sequences).toEqual(native.sequences);
    expect(store().patterns).toHaveLength(grid.length);
    // Taken-back edits leave a file that plays the loaded song.
    expect(compareWithPlayer(await exported(song), grid, 0)).toBeGreaterThan(0.9);
    expect(file.length).toBeGreaterThan(0);
  });

  it('takes two edits made before the grid is drawn again', { timeout: 60_000 }, async () => {
    const { song, grid } = await open(STARCHIPS);
    const warned = vi.spyOn(notify, 'warning').mockReturnValue(undefined as never);
    const at = grid.findIndex((_, i) => { warned.mockClear(); store().duplicatePosition(i); return warned.mock.calls.length === 0; });
    store().duplicatePosition(at);
    expect(warned).not.toHaveBeenCalled();
    await settle();
    const positions = [...grid.slice(0, at + 1), grid[at], ...grid.slice(at)];
    expect(store().patternOrder).toHaveLength(positions.length);
    expect(compareWithPlayer(await exported(song), positions, 0)).toBeGreaterThan(0.9);
  });

  it('undo takes an order edit out of the file, redo puts it back', { timeout: 60_000 }, async () => {
    const { song, native, grid } = await open(OCEAN);
    useHistoryStore.getState().clearHistory();
    const warned = vi.spyOn(notify, 'warning').mockReturnValue(undefined as never);
    const at = grid.findIndex((_, i) => { warned.mockClear(); store().duplicatePosition(i); return warned.mock.calls.length === 0; });
    await settle();
    expect(useHistoryStore.getState().undoStack, 'a refused edit leaves no step').toHaveLength(1);
    const edited = useFormatStore.getState().klysNative!.sequences;
    store().undoEdit();
    await settle();
    expect(useFormatStore.getState().klysNative).toMatchObject({ sequences: native.sequences, songLength: native.songLength, loopPoint: native.loopPoint });
    expect(store().patterns).toHaveLength(grid.length);
    expect(compareWithPlayer(await exported(song), grid, 0)).toBeGreaterThan(0.9);
    store().redoEdit();
    await settle();
    expect(useFormatStore.getState().klysNative!.sequences).toEqual(edited);
    expect(compareWithPlayer(await exported(song), [...grid.slice(0, at + 1), ...grid.slice(at)], 0)).toBeGreaterThan(0.9);
  });

  it('a new entry in the sequence matrix does not overwrite the one after it', { timeout: 60_000 }, async () => {
    const { song } = await open(STARCHIPS);
    const before = useFormatStore.getState().klysNative!.sequences[0].entries;
    const row = before[1].position + 1;
    const { klysSequenceChange } = await import('@/components/klystrack/klysEdit');
    klysSequenceChange(0, row, 'pattern', 1);
    await settle();
    host.load(await exported(song));
    expect(host.sequence(0)).toEqual([...before.slice(0, 2), { position: row, pattern: 1, noteOffset: 0 }, ...before.slice(2)]);
  });

  it('refuses to split or join a position: a join dropped the second one from the file', { timeout: 60_000 }, async () => {
    const { song, native, file } = await open(OCEAN);
    useHistoryStore.getState().clearHistory();
    const warned = vi.spyOn(notify, 'warning').mockReturnValue(undefined as never);
    useCursorStore.setState((s) => ({ cursor: { ...s.cursor, rowIndex: 4 } }));
    const last = store().patterns.length - 2;
    for (const edit of [() => store().splitPatternAtCursor(), () => store().joinPatterns()]) {
      warned.mockClear();
      store().setCurrentPattern(last);
      edit();
      await settle();
      expect(warned).toHaveBeenCalledTimes(1);
      expect(useFormatStore.getState().klysNative!.sequences).toEqual(native.sequences);
      expect(useHistoryStore.getState().undoStack).toHaveLength(0);
    }
    expect(await exported(song)).toEqual(file);
  });
});

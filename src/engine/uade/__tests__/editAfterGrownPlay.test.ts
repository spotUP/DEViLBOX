/**
 * An edit that makes the module longer goes into the bytes the next Play loads; every cell after it then sits further on in
 * chip RAM than in the opened file. A live edit made while that module plays has to land where the playing module has the cell.
 * Real songs through the real import, next-play bytes and live writer; chip RAM is a byte array, no 68k runs.
 */
import { describe, it, expect, vi, afterEach } from 'vitest';
import { readFileSync } from 'node:fs';
import type { TrackerCell } from '@/types';

vi.mock('@/engine/ToneEngine', () => {
  const engine = new Proxy({}, { get: () => () => Promise.resolve() });
  return { getToneEngine: () => engine };
});
vi.mock('@stores/useInstrumentTypeStore', () => ({
  useInstrumentTypeStore: { getState: () => ({ resetClassified: () => {}, classifyInstruments: () => {} }) },
}));
vi.mock('@/stores/useNotificationStore', () => ({ notify: { success: vi.fn(), error: vi.fn(), warning: vi.fn(), info: vi.fn() } }));
vi.mock('@/lib/modland/ModlandDetector', () => ({ checkModlandFile: vi.fn(async () => ({ found: true })) }));
vi.mock('@engine/TrackerReplayer', async (orig) => {
  const replayer: object = new Proxy({}, { get: (_t, k) => (k === 'getSong' ? () => (globalThis as { __liveSong?: () => unknown }).__liveSong?.() : () => undefined) });
  return { ...(await orig<object>()), getTrackerReplayer: () => replayer, peekTrackerReplayer: () => replayer };
});

// First: loaded through UADEEngine, the store would close an import cycle and bind the unmocked replayer.
import { useTrackerStore } from '@/stores/useTrackerStore';
import { UADEEngine } from '../UADEEngine';
import { UADEChipEditor } from '../UADEChipEditor';
import { getCellFileOffset } from '../UADEPatternEncoder';
import { writeCellToChipRam } from '../writeCellToChipRam';
import { parseStoneTrackerFile } from '@/lib/import/formats/StoneTrackerParser';
import { importSong } from '@/engine/__tests__/helpers/liveSwapCheck';

const LME = 'public/data/songs/leggless-music-editor/the punisher gameover.lme';
const CUSTOM_MADE = 'public/data/songs/custommade/cm.viking_child';
const STONE = 'public/data/songs/stonetracker/hypnosphere';
const RON_KLAREN = 'public/data/songs/ron-klaren/astra_2.rk';
const FCBSI = 'public/data/songs/future-composer-bsi/newtek.bsi';
const BASE = 0x1000;

interface Placed { p: number; c: number; r: number; cell: TrackerCell; offset: number }

/** Chip RAM with `module` loaded, the engine's own record of it included. */
function chipRamWith(module: Uint8Array): { engine: UADEEngine; inRam: (length: number) => Uint8Array } {
  const ram = new Uint8Array(BASE + module.length + 0x100);
  ram.set([0, 0, BASE >> 8, BASE & 0xff], 0x100);
  ram.set(module, BASE);
  const engine = {
    loadedModule: module.slice(),
    readMemory: async (at: number, n: number) => ram.slice(at, at + n),
    writeMemory: async (at: number, b: Uint8Array) => { ram.set(b, at); },
  } as unknown as UADEEngine;
  vi.spyOn(UADEEngine, 'getInstance').mockReturnValue(engine);
  vi.spyOn(UADEEngine, 'hasInstance').mockReturnValue(true);
  return { engine, inRam: (n) => ram.slice(BASE, BASE + n) };
}

afterEach(() => { vi.restoreAllMocks(); });

describe('a live edit after an edit that made the module longer', () => {
  /** The first edit makes the module longer, it is played, and the second edit goes to a cell behind the moved bytes. */
  async function editGrowPlayEdit(file: string, grow: (cells: Placed[]) => { at: Placed; edit: Partial<TrackerCell> }): Promise<void> {
    const opened = new Uint8Array(await importSong(file));
    const { liveTrackerSong } = await import('@/lib/song/liveSong');
    const { liveEditRoute, playingDescriptor } = await import('@/engine/replayer/liveCellEdits');
    const { engineLoadArgs } = await import('@/engine/replayer/NativeEngineRouting');
    const nextPlay = async () => {
      const song = liveTrackerSong();
      return new Uint8Array((await engineLoadArgs(song, playingDescriptor(song)!, false)).data as ArrayBuffer);
    };
    expect(liveEditRoute(liveTrackerSong())).toEqual({ route: 'chip-ram', engine: 'UADEEditable' });

    const layout = liveTrackerSong().uadePatternLayout!;
    const cells = liveTrackerSong().patterns.flatMap((pat, p) => pat.channels.flatMap((ch, c) =>
      ch.rows.map((cell, r) => ({ p, c, r, cell, offset: getCellFileOffset(layout, p, r, c) }))));
    const { setCell } = useTrackerStore.getState();
    const first = grow(cells);
    setCell(first.at.c, first.at.r, first.edit, first.at.p);
    const loaded = await nextPlay();
    expect(loaded.length, 'the first edit makes the module longer').toBeGreaterThan(opened.length);
    const { engine, inRam } = chipRamWith(loaded);

    const grown = layout.relayout!(loaded)!;
    const later = cells.find((n) => n.cell.note > 13 && n.cell.note < 97 && n.offset >= 0
      && getCellFileOffset(grown, n.p, n.r, n.c) !== n.offset)!;
    setCell(later.c, later.r, { note: later.cell.note - 1 }, later.p);
    const song = liveTrackerSong();
    await writeCellToChipRam(song, later.p, later.r, later.c, song.patterns[later.p]!.channels[later.c]!.rows[later.r]!);
    const expected = await nextPlay();
    expect(expected, 'the second edit changes the module').not.toEqual(loaded);
    // Only the cell's bytes in the playing module changed, to what the next play has there. CustomMade's next play also has the
    // edit in the copy of the track the insert left behind, which no player reads: so not a whole-file comparison.
    const at = getCellFileOffset(grown, later.p, later.r, later.c);
    const ram = inRam(loaded.length);
    const changed = [...ram.keys()].filter((i) => ram[i] !== loaded[i]);
    expect(changed.length).toBeGreaterThan(0);
    for (const i of changed) {
      expect(i).toBeGreaterThanOrEqual(at);
      expect(i).toBeLessThan(at + grown.bytesPerCell);
      expect(ram[i]).toBe(expected[i]);
    }

    const editor = new UADEChipEditor(engine);
    const save = vi.spyOn(editor, 'exportModule').mockResolvedValue();
    await editor.exportEditedModule(layout, 'x');
    expect(save).toHaveBeenCalledWith(BASE, expected.length, 'x');
  }

  it('Leggless Music Editor: an instrument put on a note that had none', () => editGrowPlayEdit(LME, (cells) => ({
    at: cells.find((n) => n.offset >= 0 && n.cell.note > 0 && n.cell.note < 97 && !n.cell.instrument)!, edit: { instrument: 1 },
  })), 60_000);

  it('CustomMade: a note put into a held one', () => editGrowPlayEdit(CUSTOM_MADE, (cells) => {
    const at = cells.find((n) => n.offset < 0 && !n.cell.note)!;
    return { at, edit: { note: cells.find((n) => n.c === at.c && n.cell.note > 0)!.cell.note } };
  }), 60_000);

  it.each([
    ['Ron Klaren', RON_KLAREN], ['Future Composer BSI', FCBSI],
  ])('%s: a note put into a held one, then an edit behind it', async (_name, file) => {
    await importSong(file);
    const { liveTrackerSong } = await import('@/lib/song/liveSong');
    const { liveEditRoute, playingDescriptor } = await import('@/engine/replayer/liveCellEdits');
    const { engineLoadArgs } = await import('@/engine/replayer/NativeEngineRouting');
    const { RonKlarenEngine } = await import('../../ronklaren/RonKlarenEngine');
    expect(liveEditRoute(liveTrackerSong()).route).toBe('chip-ram');
    const nextPlay = async () => {
      const song = liveTrackerSong();
      return new Uint8Array((await engineLoadArgs(song, playingDescriptor(song)!, false)).data as ArrayBuffer);
    };
    const opened = await nextPlay();
    const layout = liveTrackerSong().uadePatternLayout!;
    const cells: Placed[] = liveTrackerSong().patterns.flatMap((pat, p) => pat.channels.flatMap((ch, c) =>
      ch.rows.map((cell, r) => ({ p, c, r, cell, offset: getCellFileOffset(layout, p, r, c) }))));
    const { setCell } = useTrackerStore.getState();
    // The first held row that takes the note above it.
    let loaded = opened;
    for (const n of cells) {
      if (n.offset >= 0 || n.cell.note) continue;
      const above = cells.find((k) => k.p === n.p && k.c === n.c && k.r === n.r - 1 && k.cell.note > 13 && k.cell.note < 97);
      if (!above || !layout.insertNote!(opened, n.p, n.r, n.c, { ...n.cell, note: above.cell.note })) continue;
      setCell(n.c, n.r, { note: above.cell.note }, n.p);
      loaded = await nextPlay();
      break;
    }
    expect(loaded, 'the note is in the module of the next play').not.toEqual(opened);

    const grown = layout.relayout!(loaded)!;
    const later = cells.find((n) => n.cell.note > 13 && n.cell.note < 97 && n.offset >= 0 && getCellFileOffset(grown, n.p, n.r, n.c) !== n.offset)!;
    const at = getCellFileOffset(grown, later.p, later.r, later.c);
    const { inRam } = chipRamWith(loaded);
    const setNote = vi.fn();
    vi.spyOn(RonKlarenEngine, 'hasInstance').mockReturnValue(true);
    vi.spyOn(RonKlarenEngine, 'getInstance').mockReturnValue({ loadedModule: loaded.slice(), setCell: setNote, setTrackByte: vi.fn() } as unknown as ReturnType<typeof RonKlarenEngine.getInstance>);
    await writeCellToChipRam(liveTrackerSong(), later.p, later.r, later.c, { ...later.cell, note: later.cell.note - 1 });
    if (file === RON_KLAREN) { expect(setNote.mock.calls.map((c) => c[2])).toEqual([at]); return; }
    const ram = inRam(loaded.length);
    expect([...ram.keys()].filter((i) => ram[i] !== loaded[i])).toEqual([at]);
    expect(ram[at]).toBe(loaded[at] - 1);
  }, 60_000);

  it('Leggless Music Editor: an instrument changed and changed back leaves the first number in chip RAM', async () => {
    const opened = new Uint8Array(await importSong(LME));
    const { liveTrackerSong } = await import('@/lib/song/liveSong');
    const song = liveTrackerSong();
    const { inRam } = chipRamWith(opened);
    const p = song.patterns.findIndex((pat) => pat.channels.some((ch) => ch.rows.some((x) => x.note > 0 && x.instrument > 0)));
    const c = song.patterns[p].channels.findIndex((ch) => ch.rows.some((x) => x.note > 0 && x.instrument > 0));
    const r = song.patterns[p].channels[c].rows.findIndex((x) => x.note > 0 && x.instrument > 0);
    const cell = song.patterns[p].channels[c].rows[r];
    await writeCellToChipRam(song, p, r, c, { ...cell, instrument: cell.instrument === 1 ? 2 : 1 });
    expect(inRam(opened.length)).not.toEqual(opened);
    await writeCellToChipRam(song, p, r, c, cell);
    expect(inRam(opened.length)).toEqual(opened);
  }, 60_000);

  // StoneTracker plays on its own engine, never on UADE: its live edits have no chip RAM of their own to be off in.
  it('StoneTracker: no live edit goes to UADE', async () => {
    const { liveEditRoute } = await import('@/engine/replayer/liveCellEdits');
    const read = (f: string) => new Uint8Array(readFileSync(f));
    const song = parseStoneTrackerFile(read(`${STONE}.spm`), 'hypnosphere.spm', read(`${STONE}.sps`));
    expect(song.uadePatternLayout).toBeDefined();
    expect(liveEditRoute(song)).toEqual({ route: 'engine-swap', engine: 'StoneTracker' });
  });
});

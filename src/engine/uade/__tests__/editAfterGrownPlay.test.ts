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

  // StoneTracker plays on its own engine, never on UADE: its live edits have no chip RAM of their own to be off in.
  it('StoneTracker: no live edit goes to UADE', async () => {
    const { liveEditRoute } = await import('@/engine/replayer/liveCellEdits');
    const read = (f: string) => new Uint8Array(readFileSync(f));
    const song = parseStoneTrackerFile(read(`${STONE}.spm`), 'hypnosphere.spm', read(`${STONE}.sps`));
    expect(song.uadePatternLayout).toBeDefined();
    expect(liveEditRoute(song)).toEqual({ route: 'none', engine: 'StoneTracker' });
  });
});

/**
 * Sierra AdLib (.sci with its patch.003): every grid row next to the register writes of the real player (the shipped AdPlug
 * WASM) in the same player update, for every song in public/data/songs as loaded, and after an edit of each kind.
 */
import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import type { TrackerCell } from '@/types';
import type { TrackerSong } from '@/engine/TrackerReplayer';
import { noteValueToMidi } from '@/lib/tracker/noteValue';
import { adplugModuleForPlay, exportSierra } from '@/lib/export/CmfExporter';
import { selectNativeExporter } from '@/lib/export/nativeExportRouter';
import { baselineOf, setGridBaseline } from '@/lib/song/gridBaseline';
import { liveEditRoute } from '@/engine/replayer/liveCellEdits';
import { restoreFromStoredBytes } from '@/lib/song/restoreFromStoredBytes';
import { parseModuleToSong } from '../../parseModuleToSong';
import { invalidateAdPlugModule } from '../AdPlugWasmExtractor';
import { CMF_FX } from '../cmfEffectGlyphs';
import { joEffectsOf } from '../jesperOlsenCells';
import { SIERRA_FORMAT_ID, lucasGrid, lucasNotesNotPlayed, type LucasGrid } from '../lucasGrid';
import { adplugUpdates, editOnce, noteStarts, ROOT } from './cmfAdPlugTicks';

const DIR = path.join(ROOT, 'public/data/songs/ad-lib/Sierra');
const SONGS = readdirSync(DIR, { recursive: true }).map(String).filter((f) => f.endsWith('.sci')).sort();
/** Two songs of each game for the edits. */
const EDITED = SONGS.filter((f, i) => path.dirname(f) !== path.dirname(SONGS[i - 1] ?? '') || path.dirname(f) !== path.dirname(SONGS[i - 2] ?? ''));
const PLAIN = SONGS.find((f) => f.endsWith('kq1 dance.sci'))!;

const read = (f: string): Uint8Array => new Uint8Array(readFileSync(path.join(DIR, f)));
const patchOf = (f: string) => {
  const name = `${path.basename(f).slice(0, 3)}patch.003`;
  return { name, data: read(path.join(path.dirname(f), name)) };
};
const gridOf = (f: string, bytes = read(f)): LucasGrid => lucasGrid(bytes, path.basename(f), patchOf(f).data)!;
const load = (f: string, bytes = read(f)): Promise<TrackerSong> => {
  const patch = patchOf(f);
  return parseModuleToSong(new File([bytes.slice()], path.basename(f)), 0, undefined, undefined, new Map([[patch.name, patch.data.slice().buffer]])) as Promise<TrackerSong>;
};

/** The chip's frequency numbers from C sharp up (mid.cpp), and the 11 registers of a sound in their order. */
const FNUMS = [0x16b, 0x181, 0x198, 0x1b0, 0x1ca, 0x1e5, 0x202, 0x220, 0x241, 0x263, 0x287, 0x2ae];
const REGISTERS = [0x20, 0x23, 0x40, 0x43, 0x60, 0x63, 0x80, 0x83, 0xe0, 0xe3];

/** What differs between the player's registers and the cells. It reads cells only, and the instruments they name. */
async function compare(f: string, bytes: Uint8Array, grid: Pick<LucasGrid, 'patterns' | 'sounds'>): Promise<{ notes: number; wrong: string[] }> {
  const rows = grid.patterns.flatMap((p) => Array.from({ length: p.length }, (_, r) => p.channels.map((c) => c.rows[r])));
  const ticks = await adplugUpdates(bytes, rows.length - 1, path.basename(f), patchOf(f));
  const regs = new Uint8Array(256), on = new Array<boolean>(9).fill(false), wrong: string[] = [];
  let notes = 0;
  const has = (cell: TrackerCell, id: number): number | undefined => joEffectsOf(cell).find(([t]) => t === id)?.[1];
  if (rows[0].some((c) => c.note || joEffectsOf(c).length)) wrong.push('row 0 is not empty');
  // The last update meets the end of the song, and the player may go on into its start within the same update.
  for (let k = 1; k < rows.length - 1; k++) {
    const keyed = new Set<number>(), say = (text: string): void => { wrong.push(`update ${k}: ${text}`); };
    for (const [reg, v] of ticks[k - 1]) {
      regs[reg] = v;
      if (reg >= 0xb0 && reg <= 0xb8 && v & 0x20) keyed.add(reg - 0xb0);
    }
    rows[k].forEach((cell, ch) => {
      const stored = has(cell, CMF_FX.noteByte) ?? noteValueToMidi(cell.note);
      if (stored !== null) {
        const sound = grid.sounds[cell.instrument - 1] ?? [], op = Math.floor(ch / 3) * 8 + ch % 3;
        [...REGISTERS.map((reg) => reg + op), 0xc0 + ch].forEach((reg, i) => { if (regs[reg] !== sound[i]) say(`voice ${ch} register ${reg.toString(16)} is ${regs[reg]}, instrument ${cell.instrument} has ${sound[i]}`); });
        on[ch] = stored >= 13;
        if (on[ch]) {
          notes++;
          const fnum = FNUMS[(stored - 13) % 12], block = Math.floor((stored - 13) / 12) & 7;
          if (regs[0xa0 + ch] !== (fnum & 0xff) || (regs[0xb0 + ch] & 0x1f) !== (fnum >> 8 | block << 2)) say(`voice ${ch} pitch ${regs[0xa0 + ch]}/${regs[0xb0 + ch]}, cell is MIDI ${stored}`);
          const hz = (((regs[0xb0 + ch] & 3) << 8) | regs[0xa0 + ch]) * 2 ** ((regs[0xb0 + ch] >> 2 & 7) - 20) * 49716;
          if (stored < 108 && Math.abs(69 + 12 * Math.log2(hz / 440) - stored) > 0.5) say(`voice ${ch} sounds ${hz} Hz, the cell is MIDI note ${stored}`);
          if (!keyed.has(ch)) say(`voice ${ch} is not keyed`);
        }
        keyed.delete(ch);
        if (has(cell, CMF_FX.keyOff) !== undefined) on[ch] = false;
      } else if (cell.note) on[ch] = false;
      if (!!(regs[0xb0 + ch] & 0x20) !== on[ch]) say(`voice ${ch} key ${regs[0xb0 + ch] & 0x20}, cells ${on[ch]}`);
    });
    for (const v of keyed) say(`the player keys voice ${v}, no cell shows it`);
  }
  return { notes, wrong };
}

const EDITS: Record<string, (c: TrackerCell) => TrackerCell | null> = {
  note: (c) => (c.note > 0 && c.note < 95 ? { ...c, note: c.note + 1 } : null),
  clear: (c) => (c.note > 0 && c.note < 97 ? { ...c, note: 0, instrument: 0, effTyp: 0, eff: 0, effTyp2: 0, eff2: 0 } : null),
  instrument: (c) => (c.instrument ? { ...c, instrument: c.instrument === 1 ? 2 : 1 } : null),
};

beforeAll(() => {
  vi.spyOn(console, 'log').mockImplementation(() => {});
  vi.stubGlobal('fetch', async (url: string) => {
    const file = path.join(ROOT, 'public', url.split('?')[0]);
    return new Response(readFileSync(file), { headers: { 'Content-Type': file.endsWith('.wasm') ? 'application/wasm' : 'text/javascript' } });
  });
});
afterEach(() => setGridBaseline(null));
afterAll(() => { invalidateAdPlugModule(); vi.unstubAllGlobals(); vi.restoreAllMocks(); });

describe('Sierra AdLib: the grid is what the player plays', () => {
  it('every update of every song as loaded', async () => {
    expect(SONGS).toHaveLength(104);
    const wrong: Record<string, string[]> = {};
    // Hidden: a tenth note took the voice in the same update, so the chip never sounds the first.
    let notes = 0, hidden = 0;
    for (const f of SONGS) {
      const grid = gridOf(f), res = await compare(f, read(f), grid);
      if (res.wrong.length) wrong[f] = res.wrong.slice(0, 3);
      if (!res.notes) (wrong[f] ??= []).push('no notes');
      notes += res.notes;
      hidden += grid.hidden;
    }
    process.stdout.write(`[sierra] ${notes} notes in ${SONGS.length} songs, ${hidden} cut in the update they start\n`);
    expect(wrong).toEqual({});
  }, 180_000);

  it('every update after a note, clear and instrument edit, through the exporter', async () => {
    const made: Record<string, number> = {};
    for (const f of EDITED) for (const [kind, change] of Object.entries(EDITS)) {
      const song = await load(f), label = `${kind} in ${f}`;
      expect(song.uadePatternLayout?.formatId, label).toBe(SIERRA_FORMAT_ID);
      setGridBaseline(baselineOf(song.patterns));
      if (!editOnce(song, change)) continue;
      const out = await exportSierra(song);
      expect(out.warnings, label).toEqual([]);
      expect(Buffer.compare(out.data, read(f)), label).not.toBe(0);
      const grid = gridOf(f, out.data), loaded = gridOf(f).sounds;
      expect((await compare(f, out.data, grid)).wrong, label).toEqual([]);
      expect(noteStarts(grid, (i) => grid.sounds[i - 1].join()), label).toEqual(noteStarts(song, (i) => loaded[i - 1].join()));
      expect(Buffer.compare(new Uint8Array(adplugModuleForPlay(song, song.adplugFileData!)), out.data), label).toBe(0);
      made[kind] = (made[kind] ?? 0) + 1;
    }
    expect(EDITED).toHaveLength(8);
    expect(made.note).toBe(8);
    expect(made.clear).toBe(8);
    expect(made.instrument).toBeGreaterThan(3);
  }, 180_000);
});

describe('Sierra AdLib: loading, saving and refusals', () => {
  it('opens every song with its own grid and saves it unedited byte-identical', async () => {
    for (const f of SONGS) {
      const song = await load(f);
      expect(song.uadePatternLayout?.formatId, f).toBe(SIERRA_FORMAT_ID);
      expect(song.uadeCompanionFiles?.has(patchOf(f).name), f).toBe(true);
      expect(liveEditRoute(song), f).toEqual({ route: 'adplug-module', engine: null });
      expect(selectNativeExporter(song)?.id, f).not.toBe('adPlug');
      setGridBaseline(baselineOf(song.patterns));
      const out = await exportSierra(song);
      expect(Buffer.compare(out.data, read(f)), f).toBe(0);
      expect(out.warnings, f).toEqual([]);
    }
  }, 120_000);

  it('plays the edit of a saved project after it is opened again', async () => {
    const song = await load(PLAIN), baseline = baselineOf(song.patterns);
    setGridBaseline(baseline);
    expect(song.uadePatternLayout?.formatId).toBe(SIERRA_FORMAT_ID);
    expect(editOnce(song, EDITS.note)).toBe(true);
    const played = new Uint8Array(adplugModuleForPlay(song, song.adplugFileData!));
    expect(Buffer.compare(played, read(PLAIN))).not.toBe(0);
    const { patterns, instruments, adplugFileData, adplugFileName, adplugTicksPerRow, uadeCompanionFiles } = song;
    const back = await restoreFromStoredBytes({ patterns, instruments, engine: { adplugFileData, adplugFileName, adplugTicksPerRow, uadeCompanionFiles } } as unknown as Parameters<typeof restoreFromStoredBytes>[0], baseline);
    expect(back.reason).toBeUndefined();
    const reopened = { ...song, ...(back.song.engine as unknown as TrackerSong), patterns: back.song.patterns };
    expect((back.song.engine as unknown as TrackerSong).uadePatternLayout?.formatId).toBe(SIERRA_FORMAT_ID);
    setGridBaseline(back.baseline);
    expect(Buffer.compare(new Uint8Array(adplugModuleForPlay(reopened, reopened.adplugFileData!)), played)).toBe(0);
  });

  it('refuses what the stream has no bytes for, and has no grid without the instrument file', () => {
    const { layout, patterns, sounds } = gridOf(PLAIN);
    const cells = patterns.flatMap((p, pi) => p.channels.flatMap((c, ci) => c.rows.map((cell, r) => ({ pi, r, ci, cell }))));
    const empty = cells.find((c) => !c.cell.note)!, note = cells.find((c) => c.cell.note > 0 && c.cell.note < 97)!;
    const on = (at: typeof note, cell: Partial<TrackerCell>) => layout.effectPatches!(at.pi, at.r, at.ci, { ...at.cell, ...cell }).refusal;
    expect(on(empty, { note: 49 })).toMatch(/stores no byte/);
    expect(on(note, { instrument: sounds.length + 1 })).toBe(`the song has no instrument ${sounds.length + 1}`);
    expect(on(note, { note: 1 })).toMatch(/no pitch for this note/);
    expect(on(note, {})).toBeNull();
    expect(lucasGrid(read(PLAIN), PLAIN)).toBeNull();
    expect(lucasGrid(read(PLAIN), PLAIN, new Uint8Array(100))).toBeNull();
  });

  it('names a note the player would not play as the grid shows', () => {
    const bytes = read(PLAIN), patterns = structuredClone(gridOf(PLAIN).patterns);
    expect(lucasNotesNotPlayed(bytes, bytes, patterns)).toEqual([]);
    patterns.flatMap((p) => p.channels.flatMap((c) => c.rows)).find((c) => c.note > 0 && c.note < 95)!.note++;
    expect(lucasNotesNotPlayed(bytes, bytes, patterns)).toHaveLength(1);
  });
});

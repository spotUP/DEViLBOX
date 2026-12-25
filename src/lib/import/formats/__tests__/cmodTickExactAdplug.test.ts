/**
 * The formats AdPlug loads into its shared module player (AMUSIC, Surprise!, Master Tracker, Mlat, Digital-FM) and EdLib (.d00): an edit
 * reaches the register writes of the shipped AdPlug WASM at the tick its row plays, on the voice it was made on, and an
 * unedited song keeps its bytes. Before cmodGrid.ts and d00Grid.ts the player was given the loaded file whatever was edited.
 */
import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import type { TrackerCell } from '@/types';
import type { TrackerSong } from '@/engine/TrackerReplayer';
import { liveEditRoute } from '@/engine/replayer/liveCellEdits';
import { adplugModuleForPlay, exportAdPlugModule } from '@/lib/export/CmfExporter';
import { selectNativeExporter } from '@/lib/export/nativeExportRouter';
import { baselineOf, setGridBaseline } from '@/lib/song/gridBaseline';
import { NOTE_OFF_VALUE } from '@/lib/tracker/noteValue';
import { extractAdPlugPatterns, invalidateAdPlugModule } from '../AdPlugWasmExtractor';
import { adplugRun, ROOT } from './cmfAdPlugTicks';

const DIR = path.join(ROOT, 'public/data/songs/ad-lib');
const every = (readdirSync(DIR, { recursive: true }) as string[]).sort();
const read = (f: string) => new Uint8Array(readFileSync(path.join(DIR, f)));
const load = async (bytes: Uint8Array, f: string): Promise<TrackerSong> => (await extractAdPlugPatterns(bytes.slice().buffer as ArrayBuffer, path.basename(f))) as TrackerSong;

/** formatId, its songs, how many, and the kinds of edit no song of the format can take. */
const FORMATS: Array<[string, string[], number, string[]]> = [
  ['amusic', every.filter((f) => /\.(amd|xms)$/i.test(f)), 149, ['note off', 'slide']],
  ['surpriseAdlib', every.filter((f) => /\.(sa2|sat)$/i.test(f)), 102, ['slide']],
  ['masterTracker', every.filter((f) => /\.mtr$/i.test(f)), 19, ['slide']],
  ['mlatAdlib', every.filter((f) => /\.mad$/i.test(f)), 26, ['note off', 'instrument', 'effect', 'slide']],
  ['digitalFm', every.filter((f) => /\.dfm$/i.test(f)), 21, ['slide']],
  ['edlib', every.filter((f) => /\.d00$/i.test(f)), 141, []],
];

/** Songs AdPlug plays from a grid captured off the chip, as no order list of theirs gives patterns: no cell has a place in the file. */
const CAPTURED = ['AMusic/Void (AU)/mindflux bbs intro tune.amd', 'Digital FM/Rene Verhaag/digital-fm.dfm', 'Digital FM/VanDerNurd Music/happy tune.dfm', 'Digital FM/Vincent Voois/hammer.dfm'];

const BLANK = { note: 0, instrument: 0, volume: 0, effTyp: 0, eff: 0 };
const PLAYED = (c: TrackerCell) => c.note > 12 && c.note < 90;
type Change = (c: TrackerCell, song: TrackerSong) => TrackerCell | null;
const EDITS: Record<string, Change> = {
  // A tone slide reaches its note later than the row.
  note: (c) => (PLAYED(c) && c.effTyp !== 3 && c.effTyp !== 5 ? { ...c, note: c.note + 1 } : null),
  'note off': (c) => (PLAYED(c) ? { ...c, ...BLANK, note: NOTE_OFF_VALUE } : null),
  clear: (c) => (PLAYED(c) ? { ...c, ...BLANK } : null),
  'new note': (c) => (!c.note && !c.effTyp && !c.eff ? { ...c, note: 40 } : null),
  effect: (c, song) => {
    if (!PLAYED(c)) return null;
    // EdLib shows a volume only where it changes.
    if (song.uadePatternLayout?.formatId === 'edlib') return { ...c, effTyp: 0x0c, eff: 40 };
    for (const p of song.patterns) for (const v of p.channels) for (const r of v.rows) if (r.effTyp && (r.effTyp !== c.effTyp || r.eff !== c.eff)) return { ...c, effTyp: r.effTyp, eff: r.eff };
    return null;
  },
  slide: (c, song) => (song.uadePatternLayout?.formatId === 'edlib' && PLAYED(c) ? { ...c, effTyp: 1, eff: 3 } : null),
  instrument: (c) => (PLAYED(c) && c.instrument ? { ...c, instrument: c.instrument === 1 ? 2 : 1 } : null),
};

/** The first edit of a kind that fits in the first pattern the song plays, with the cells that read the same bytes. */
function editFirstPlayed(song: TrackerSong, change: Change): { p: number; r: number; voices: Set<number> } | null {
  const layout = song.uadePatternLayout!, p = song.songPositions[0];
  for (let r = 1; r < 24; r++) for (const [ch, c] of song.patterns[p].channels.entries()) {
    const was = c.rows[r], cell = change(was, song);
    if (!cell || layout.effectPatches!(p, r, ch, cell).refusal) continue;
    const shared = layout.sharedCells?.(p, r, ch, was, cell, song.patterns) ?? [];
    c.rows[r] = cell;
    for (const s of shared) Object.assign(song.patterns[s.pattern].channels[s.channel].rows[s.row], s.values);
    return { p, r: Math.min(r, ...shared.filter((s) => s.pattern === p).map((s) => s.row)), voices: new Set([ch, ...shared.map((s) => s.channel)]) };
  }
  return null;
}

/** The first cell the reloaded song shows otherwise than the edited grid; for EdLib the named instruments count too (the others carry one on in the grid). */
function otherCell(grid: TrackerSong, reloaded: TrackerSong): string | null {
  const edlib = grid.uadePatternLayout?.formatId === 'edlib';
  for (const [p, pattern] of grid.patterns.entries()) for (const [v, voice] of pattern.channels.entries()) for (const [r, a] of voice.rows.entries()) {
    const b = reloaded.patterns[p]?.channels[v].rows[r];
    if (!b || a.note !== b.note || a.effTyp !== b.effTyp || a.eff !== b.eff || (edlib && a.instrument && a.instrument !== b.instrument)) return `${p}/${v}/${r} ${[a, b].map((c) => c && [c.note, c.instrument, c.effTyp, c.eff].join(':')).join(' plays ')}`;
  }
  return null;
}

beforeAll(() => {
  vi.spyOn(console, 'log').mockImplementation(() => {});
  vi.stubGlobal('fetch', async (url: string) => {
    const file = path.join(ROOT, 'public', url.split('?')[0]);
    return new Response(readFileSync(file), { headers: { 'Content-Type': file.endsWith('.wasm') ? 'application/wasm' : 'text/javascript' } });
  });
});
afterEach(() => setGridBaseline(null));
afterAll(() => { invalidateAdPlugModule(); vi.unstubAllGlobals(); vi.restoreAllMocks(); });

describe.each(FORMATS)('%s', (formatId, songs, count, cannot) => {
  it('gives every song a layout that agrees with the player, and an unedited song its own bytes', async () => {
    expect(songs).toHaveLength(count);
    const without: string[] = [];
    for (const f of songs) {
      const song = await load(read(f), f);
      if (song.uadePatternLayout?.formatId !== formatId) { without.push(f); continue; }
      setGridBaseline(baselineOf(song.patterns));
      expect(selectNativeExporter(song)?.id, f).toBe('layoutExporter');
      expect(liveEditRoute(song), f).toEqual({ route: 'adplug-module', engine: null });
      const out = await exportAdPlugModule(song);
      expect(out.warnings, f).toEqual([]);
      expect(Buffer.compare(out.data, read(f)), f).toBe(0);
      expect(Buffer.compare(new Uint8Array(adplugModuleForPlay(song, song.adplugFileData!)), read(f)), f).toBe(0);
    }
    expect(without).toEqual(CAPTURED.filter((f) => songs.includes(f)));
  }, 600_000);

  it('plays one edit of each kind at its tick and changes nothing else', async () => {
    const made: Record<string, number> = {}, wrong: string[] = [];
    for (const f of songs.filter((_, i) => i % Math.ceil(songs.length / 24) === 0)) for (const [kind, change] of Object.entries(EDITS)) {
      const song = await load(read(f), f), at = `${kind} in ${f}`;
      if (!song.uadePatternLayout) continue;
      setGridBaseline(baselineOf(song.patterns));
      const place = editFirstPlayed(song, change);
      if (!place) continue;
      const out = await exportAdPlugModule(song);
      if (out.warnings.length) wrong.push(`${at}: ${out.warnings.join()}`);
      if (Buffer.compare(new Uint8Array(adplugModuleForPlay(song, song.adplugFileData!)), out.data)) wrong.push(`${at}: play and export differ`);
      const again = await load(out.data, f);
      const other = otherCell(song, again);
      if (other) wrong.push(`${at}, row ${place.r}: the player holds other cells: ${other}`);
      if (!again.uadePatternLayout) wrong.push(`${at}: no layout after the edit`);
      const before = await adplugRun(read(f), 1500, path.basename(f), 0), after = await adplugRun(out.data, 1500, path.basename(f), 0);
      const first = before.findIndex((u, i) => JSON.stringify(u.writes) !== JSON.stringify(after[i].writes));
      // The player counts the row on in the update that plays it.
      const plays = formatId === 'edlib' ? before.findIndex((u) => u.row === place.r) : before.findIndex((u, i) => u.row % 64 === (place.r + 1) % 64 && (i === 0 || before[i - 1].row % 64 === place.r));
      if (kind === 'effect' || kind === 'slide' || kind === 'instrument') { if (first >= 0 && first < plays) wrong.push(`${at}: heard at ${first}, row plays at ${plays}`); } else {
        if (first !== plays && (kind === 'note' || kind === 'new note')) wrong.push(`${at}: heard at ${first}, row plays at ${plays}`);
        const voices = new Set<number>();
        // Until the pattern ends: the same updates, and only the frequency registers of the edited voice.
        for (let i = 0; i < Math.min(plays + 200, 1500) && kind === 'note'; i++) for (const [a, b] of [[before[i], after[i]], [after[i], before[i]]]) {
          for (const [reg, value] of a.writes) if (!b.writes.some((w) => w[0] === reg && w[1] === value)) voices.add(reg >= 0xa0 && reg < 0xb9 ? reg & 15 : reg << 8);
        }
        if ([...voices].some((v) => !place.voices.has(v))) wrong.push(`${at}: writes of ${[...voices].map((v) => v.toString(16))} changed, edited ${[...place.voices]}`);
      }
      made[kind] = (made[kind] ?? 0) + 1;
    }
    console.info(formatId, made);
    expect(wrong).toEqual([]);
    expect(Object.keys(made).sort()).toEqual(Object.keys(EDITS).filter((k) => !cannot.includes(k)).sort());
  }, 900_000);
});

describe('what a cell cannot hold is refused with the reason', () => {
  it.each([
    ['amusic', { note: NOTE_OFF_VALUE }, 'AMUSIC has no note off'],
    ['amusic', { instrument: 27 }, 'AMUSIC has 26 instruments'],
    ['amusic', { note: 40, volume: 20 }, 'AMUSIC has no volume column'],
    ['surpriseAdlib', { instrument: 32 }, 'Surprise! Adlib Tracker has 31 instruments'],
    ['mlatAdlib', { note: 40, instrument: 1 }, 'Mlat Adlib Tracker sets no instrument in a pattern; every voice has its own'],
    ['digitalFm', { note: 40, instrument: 1, effTyp: 0x0d }, 'Digital-FM stores an instrument or an effect in a row, not both'],
    ['edlib', { note: 40, volume: 20 }, 'EdLib has no volume column'],
    ['edlib', { note: 1 }, 'the lowest note of EdLib is C#0'],
  ])('%s %o', async (formatId, typed, reason) => {
    const f = FORMATS.find(([id]) => id === formatId)![1].find((s) => /\.(amd|sa2|mad|dfm|d00)$/i.test(s))!;
    const song = await load(read(f), f), layout = song.uadePatternLayout!;
    const [p, ch, r] = song.patterns.flatMap((pat, i) => pat.channels.flatMap((c, v) => c.rows.map((cell, row) => [i, v, row, cell.note || cell.effTyp || cell.eff ? 1 : 0]))).find((x) => !x[3])!;
    expect(layout.effectPatches!(p, r, ch, { ...song.patterns[p].channels[ch].rows[r], ...BLANK, ...typed }).refusal).toBe(reason);
  });
});

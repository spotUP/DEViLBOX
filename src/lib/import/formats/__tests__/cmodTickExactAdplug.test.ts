/**
 * The formats AdPlug loads into its shared module player (AMUSIC, Surprise!, Master Tracker, Mlat, Digital-FM) and EdLib (.d00, .edl): an edit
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
import { restoreFromStoredBytes } from '@/lib/song/restoreFromStoredBytes';
import { NOTE_OFF_VALUE } from '@/lib/tracker/noteValue';
import { extractAdPlugPatterns, invalidateAdPlugModule } from '../AdPlugWasmExtractor';
import { adplugRun, ROOT } from './cmfAdPlugTicks';

const DIR = path.join(ROOT, 'public/data/songs/ad-lib');
const every = (readdirSync(DIR, { recursive: true }) as string[]).sort();
const fileOf = (f: string) => new Uint8Array(readFileSync(path.join(DIR, f)));
/** The D00 file each .edl unpacks to; it is what the song holds, plays and saves. */
const unpackedEdl = new Map<string, Uint8Array>();
const read = (f: string) => unpackedEdl.get(f) ?? fileOf(f);
/** The name AdPlug picks the player by. */
const named = (f: string) => path.basename(f).replace(/\.edl$/i, '.d00');
const load = async (bytes: Uint8Array, f: string): Promise<TrackerSong> => (await extractAdPlugPatterns(bytes.slice().buffer as ArrayBuffer, named(f))) as TrackerSong;

/** The .edl songs; the other 87 files of that name are damaged and AdPlug refuses them (adplugLoadError.test.ts). */
const PACKED = every.filter((f) => /\.edl$/i.test(f) && Buffer.from(fileOf(f).subarray(0, 4)).toString('hex') === '0006fefd');
/** formatId, its songs, how many, and the kinds of edit no song of the format can take. */
const FORMATS: Array<[string, string[], number, string[]]> = [
  ['amusic', every.filter((f) => /\.(amd|xms)$/i.test(f)), 149, ['note off', 'slide']],
  ['surpriseAdlib', every.filter((f) => /\.(sa2|sat)$/i.test(f)), 102, ['slide']],
  ['masterTracker', every.filter((f) => /\.mtr$/i.test(f)), 19, ['slide']],
  ['mlatAdlib', every.filter((f) => /\.mad$/i.test(f)), 26, ['note off', 'instrument', 'effect', 'slide']],
  ['digitalFm', every.filter((f) => /\.dfm$/i.test(f)), 21, ['slide']],
  ['edlib', every.filter((f) => /\.d00$/i.test(f)), 141, []],
  ['edlib', PACKED, 92, []],
  // A row of LOUDNESS holds a note or an effect; its effects are tried on rows of their own below.
  ['loudness', every.filter((f) => /\.lds$/i.test(f)), 184, ['effect', 'slide']],
  ['beniTracker', every.filter((f) => /\.pis$/i.test(f)), 28, ['note off', 'slide']],
];

const BLANK = { note: 0, instrument: 0, volume: 0, effTyp: 0, eff: 0 };
const PLAYED = (c: TrackerCell) => c.note > 12 && c.note < 90;
type Change = (c: TrackerCell, song: TrackerSong) => TrackerCell | null;
const EDITS: Record<string, Change> = {
  // A tone slide reaches its note later than the row.
  note: (c) => (PLAYED(c) && c.effTyp !== 3 && c.effTyp !== 5 ? { ...c, note: c.note + 1 } : null),
  'note off': (c) => (PLAYED(c) ? { ...c, ...BLANK, note: NOTE_OFF_VALUE } : null),
  clear: (c) => (PLAYED(c) ? { ...c, ...BLANK } : null),
  'new note': (c, song) => (!c.note && !c.effTyp && !c.eff ? { ...c, note: 40, ...(song.uadePatternLayout?.formatId === 'loudness' && { instrument: 1 }) } : null),
  effect: (c, song) => {
    if (!PLAYED(c)) return null;
    // A volume fits any EdLib row; an effect copied from another row may be a slide, tried below.
    if (song.uadePatternLayout?.formatId === 'edlib') return { ...c, effTyp: 0x0c, eff: 40 };
    for (const p of song.patterns) for (const v of p.channels) for (const r of v.rows) if (r.effTyp && (r.effTyp !== c.effTyp || r.eff !== c.eff)) return { ...c, effTyp: r.effTyp, eff: r.eff };
    return null;
  },
  slide: (c, song) => (song.uadePatternLayout?.formatId === 'edlib' && PLAYED(c) ? { ...c, effTyp: 1, eff: 3 } : null),
  instrument: (c) => (PLAYED(c) && c.instrument ? { ...c, instrument: c.instrument === 1 ? 2 : 1 } : null),
};

/** The LOUDNESS glide: the next note of the voice slides in from the last pitch, so a new target is heard when the slide gets there. */
const ADPLUG_GLIDE = 0x820;

/** The first edit of a kind that fits in the first pattern the song plays, with the cells that read the same bytes. */
function editFirstPlayed(song: TrackerSong, change: Change): { p: number; r: number; voices: Set<number>; slidesIn: boolean } | null {
  const layout = song.uadePatternLayout!, p = song.songPositions[0];
  for (let r = 1; r < 24; r++) for (const [ch, c] of song.patterns[p].channels.entries()) {
    const was = c.rows[r], cell = change(was, song);
    if (!cell || layout.effectPatches!(p, r, ch, cell).refusal) continue;
    const shared = layout.sharedCells?.(p, r, ch, was, cell, song.patterns) ?? [];
    c.rows[r] = cell;
    for (const s of shared) Object.assign(song.patterns[s.pattern].channels[s.channel].rows[s.row], s.values);
    return { p, r: Math.min(r, ...shared.filter((s) => s.pattern === p).map((s) => s.row)), voices: new Set([ch, ...shared.map((s) => s.channel)]), slidesIn: c.rows[r - 1].effTyp === ADPLUG_GLIDE };
  }
  return null;
}

/** The first cell the reloaded song shows otherwise than the edited grid. */
function otherCell(grid: TrackerSong, reloaded: TrackerSong): string | null {
  for (const [p, pattern] of grid.patterns.entries()) for (const [v, voice] of pattern.channels.entries()) for (const [r, a] of voice.rows.entries()) {
    const b = reloaded.patterns[p]?.channels[v].rows[r];
    if (!b || a.note !== b.note || a.effTyp !== b.effTyp || a.eff !== b.eff || (a.instrument ?? 0) !== (b.instrument ?? 0)) return `${p}/${v}/${r} ${[a, b].map((c) => c && [c.note, c.instrument, c.effTyp, c.eff].join(':')).join(' plays ')}`;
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

it('opens a packed EdLib song as the D00 file it plays, with the same register writes', async () => {
  const wrong: string[] = [];
  for (const f of PACKED) {
    const song = (await extractAdPlugPatterns(fileOf(f).buffer as ArrayBuffer, path.basename(f))) as TrackerSong, d00 = new Uint8Array(song.adplugFileData!);
    if (song.uadePatternLayout?.formatId !== 'edlib') { wrong.push(`${f}: no layout`); continue; }
    expect(song.adplugFileName).toBe(named(f));
    const packed = await adplugRun(fileOf(f), 3000, path.basename(f), 0), plain = await adplugRun(d00, 3000, song.adplugFileName!, 0);
    if (JSON.stringify(packed) !== JSON.stringify(plain)) wrong.push(`${f}: plays otherwise`);
    unpackedEdl.set(f, d00);
  }
  expect(wrong).toEqual([]);
}, 600_000);

describe.each([['.d00', 'edlib'], ['.edl', 'edlib'], ['.lds', 'loudness'], ['.pis', 'beniTracker']] as const)('a saved %s project', (ext, formatId) => {
  it('reopens with its layout, and an edit made before the save is still played', async () => {
    const f = every.find((s) => s.toLowerCase().endsWith(ext) && (ext !== '.edl' || PACKED.includes(s)))!;
    const song = (await extractAdPlugPatterns(fileOf(f).buffer as ArrayBuffer, path.basename(f))) as TrackerSong;
    const baseline = baselineOf(song.patterns), unedited = new Uint8Array(song.adplugFileData!);
    setGridBaseline(baseline);
    expect(editFirstPlayed(song, EDITS.note)).not.toBeNull();
    const played = new Uint8Array(adplugModuleForPlay(song, song.adplugFileData!));
    expect(Buffer.compare(played, unedited)).not.toBe(0);
    // A layout is functions; a project file does not hold it.
    const { patterns, instruments, uadePatternLayout: _, ...engine } = song;
    const back = await restoreFromStoredBytes({ patterns, instruments, engine } as unknown as Parameters<typeof restoreFromStoredBytes>[0], baseline);
    expect(back.reason).toBeUndefined();
    const reopened = { ...song, ...(back.song.engine as unknown as TrackerSong), patterns: back.song.patterns };
    expect((back.song.engine as unknown as TrackerSong).uadePatternLayout?.formatId).toBe(formatId);
    setGridBaseline(back.baseline);
    expect(Buffer.compare(new Uint8Array(adplugModuleForPlay(reopened, reopened.adplugFileData!)), played)).toBe(0);
  }, 60_000);
});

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
    expect(without).toEqual([]);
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
      const before = await adplugRun(read(f), 1500, named(f), 0), after = await adplugRun(out.data, 1500, named(f), 0);
      const first = before.findIndex((u, i) => JSON.stringify(u.writes) !== JSON.stringify(after[i].writes));
      // LOUDNESS can hold every note of a voice back by a number of updates (bytes 5 to 13 of the file).
      const late = formatId === 'loudness' ? Math.min(...[...place.voices].map((v) => read(f)[5 + v])) : 0;
      // The player counts the row on in the update that plays it.
      const plays = late + (formatId === 'edlib' ? before.findIndex((u) => u.row === place.r) : before.findIndex((u, i) => u.row % 64 === (place.r + 1) % 64 && (i === 0 || before[i - 1].row % 64 === place.r)));
      if (kind === 'effect' || kind === 'slide' || kind === 'instrument' || place.slidesIn) { if (first >= 0 && first < plays) wrong.push(`${at}: heard at ${first}, row plays at ${plays}`); } else {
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
    ['loudness', { note: 40 }, 'LOUDNESS stores every note with an instrument'],
    ['loudness', { note: 40, instrument: 1, effTyp: 0x0b }, 'LOUDNESS stores a note or an effect in a row, not both'],
    ['beniTracker', { note: NOTE_OFF_VALUE }, 'Beni Tracker has no note off'],
  ])('%s %o', async (formatId, typed, reason) => {
    const f = FORMATS.find(([id]) => id === formatId)![1].find((s) => /\.(amd|sa2|mad|dfm|d00|lds|pis)$/i.test(s))!;
    const song = await load(read(f), f), layout = song.uadePatternLayout!;
    const [p, ch, r] = song.patterns.flatMap((pat, i) => pat.channels.flatMap((c, v) => c.rows.map((cell, row) => [i, v, row, cell.note || cell.effTyp || cell.eff ? 1 : 0]))).find((x) => !x[3])!;
    expect(layout.effectPatches!(p, r, ch, { ...song.patterns[p].channels[ch].rows[r], ...BLANK, ...typed }).refusal).toBe(reason);
  });
});

describe('LOUDNESS', () => {
  const songs = FORMATS.find(([id]) => id === 'loudness')![1];

  it('keeps every other cell when an effect or a note is put inside a run of empty rows', async () => {
    let inside = 0;
    for (const f of songs.filter((_, i) => i % 12 === 0)) {
      const song = await load(read(f), f), layout = song.uadePatternLayout!;
      setGridBaseline(baselineOf(song.patterns));
      const p = song.songPositions[song.songPositions.length >> 1], rows = song.patterns[p].length;
      const place = song.patterns[p].channels.flatMap((c, ch) => c.rows.map((_, r) => ({ ch, r }))).find(({ ch, r }) => r > 0 && r < rows - 1 && [r - 1, r, r + 1].every((x) => layout.getCellFileOffset!(p, x, ch) < 0));
      if (!place) continue;
      inside++;
      const was = song.patterns[p].channels[place.ch].rows[place.r], cell = { ...was, effTyp: 15, eff: 9 };
      const shared = layout.sharedCells?.(p, place.r, place.ch, was, cell, song.patterns) ?? [];
      song.patterns[p].channels[place.ch].rows[place.r] = cell;
      for (const s of shared) Object.assign(song.patterns[s.pattern].channels[s.channel].rows[s.row], s.values);
      const out = await exportAdPlugModule(song);
      expect(out.warnings, f).toEqual([]);
      expect(out.data.length - read(f).length, f).toBe(4);
      expect(otherCell(song, await load(out.data, f)), f).toBeNull();
    }
    expect(inside).toBeGreaterThan(8);
  }, 300_000);

  it('shows the pitch the player keys on: stored note plus the transpose of the position', async () => {
    let notes = 0;
    for (const f of songs.filter((_, i) => i % 6 === 0)) {
      const bytes = read(f), song = await load(bytes, f), layout = song.uadePatternLayout!;
      const run = await adplugRun(bytes, 400, path.basename(f), 0), p = song.songPositions[0];
      for (const [ch, voice] of song.patterns[p].channels.entries()) {
        const r = voice.rows.findIndex((c) => PLAYED(c)), late = bytes[5 + ch];
        const before = song.patterns[p].channels[ch].rows.slice(0, r);
        // Tuning, glides and the channel delay move the frequency; a plain first note states it at once.
        if (r < 0 || r > 20 || late || before.some((c) => c.effTyp)) continue;
        const patch = 17 + (voice.rows[r].instrument! - 1 + layout.playInstrumentTranspose!(p, r, ch)) * 46;
        // Portamento, glide, finetune, vibrato, and an arpeggio or a fixed step.
        if ([12, 13, 14, 15, 20, 21].some((i) => bytes[patch + i])) continue;
        const at = run.findIndex((u, i) => u.row % 64 === (r + 1) % 64 && (i === 0 || run[i - 1].row % 64 === r));
        const low = run[at]?.writes.filter(([reg]) => reg === 0xa0 + ch).at(-1)?.[1], high = run[at]?.writes.filter(([reg]) => reg === 0xb0 + ch).at(-1)?.[1];
        if (low === undefined || high === undefined) continue;
        const hz = ((high & 3) << 8 | low) * 49716 / 2 ** (20 - (high >> 2 & 7));
        expect(Math.round(69 + 12 * Math.log2(hz / 440)), `${f} voice ${ch + 1} row ${r}`).toBe(voice.rows[r].note + 11 + layout.playTranspose!(p, r, ch));
        notes++;
      }
    }
    console.info('loudness pitches', notes);
    expect(notes).toBeGreaterThan(3);
  }, 120_000);
});

/**
 * An AdPlug cell shows what its row stores, so an edit comes back from the saved file as that one cell: the grid used to fill
 * instruments in on later rows, to hide an EdLib instrument or volume that changed nothing yet, and to lose the last pattern
 * of a Digital-FM song.
 */
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { extractAdPlugPatterns, invalidateAdPlugModule } from '../AdPlugWasmExtractor';
import type { TrackerSong } from '@/engine/TrackerReplayer';
import type { TrackerCell } from '@/types';

const root = path.resolve(__dirname, '../../../../..');
const AMD = 'AMusic/S.P.Y/wotrock.amd', DFM = 'Digital FM/Silent Mode/smkerem.dfm', D00 = 'EdLib D00/Drax/beyond minds.d00';
const read = (f: string): Uint8Array => new Uint8Array(readFileSync(path.join(root, 'public/data/songs/ad-lib', f)));
const load = async (b: Uint8Array, f: string): Promise<TrackerSong> => (await extractAdPlugPatterns(b.slice().buffer as ArrayBuffer, path.basename(f)))!;
const FIELDS = ['note', 'instrument', 'effTyp', 'eff'] as const;
const show = (c: TrackerCell): string => FIELDS.map((k) => c[k] ?? 0).join(' ');

/** The file with the cell in it, written as the exporter does. */
function write(song: TrackerSong, d: Uint8Array, [p, c, r]: number[], cell: TrackerCell): Uint8Array {
  const layout = song.uadePatternLayout!, { patches, refusal } = layout.effectPatches!(p, r, c, cell);
  expect(refusal).toBeNull();
  if (layout.growCell) { const out = layout.growCell(d, p, r, c, cell); if (typeof out === 'string') throw new Error(out); return out; }
  const out = d.slice();
  for (const [at, value] of patches) out[at] = value;
  return out;
}

/** Every place whose cell differs, as "p:c:r cell". */
function differing(a: TrackerSong, b: TrackerSong): string[] {
  expect(b.patterns.length).toBe(a.patterns.length);
  return a.patterns.flatMap((pat, p) => pat.channels.flatMap((ch, c) => ch.rows.flatMap((cell, r) => {
    const now = b.patterns[p].channels[c].rows[r];
    return show(cell) === show(now) ? [] : [`${p}:${c}:${r} ${show(now)}`];
  })));
}

/** Whether a slide or a vibrato of the note above still runs here: EdLib rows show it, so splitting such a note shows it on the new row. */
function goesOn(song: TrackerSong, [p, c, r]: number[]): boolean {
  for (let at = p * 64 + r - 1; at >= 0; at--) {
    const cell = song.patterns[at >> 6].channels[c].rows[at & 63];
    if ([1, 2, 4].includes(cell.effTyp)) return true;
    if (cell.note) return false;
  }
  return false;
}

const cellsOf = (song: TrackerSong) => song.patterns.flatMap((pat, p) => pat.channels.flatMap((ch, c) => ch.rows.map((cell, r) => ({ cell, at: [p, c, r] }))));

describe('an AdPlug cell shows what its row stores', () => {
  beforeAll(() => {
    vi.spyOn(console, 'log').mockImplementation(() => {});
    vi.stubGlobal('fetch', async (url: string) => {
      const file = path.join(root, 'public', url.split('?')[0]);
      return new Response(readFileSync(file), { headers: { 'Content-Type': file.endsWith('.wasm') ? 'application/wasm' : 'text/javascript' } });
    });
  });
  afterAll(() => { invalidateAdPlugModule(); vi.unstubAllGlobals(); vi.restoreAllMocks(); });

  it.each([
    [AMD, 'instrument', { instrument: 9 }], [AMD, 'effect', { effTyp: 15, eff: 4 }], [DFM, 'instrument', { instrument: 9 }],
    [D00, 'instrument', { instrument: 7 }], [D00, 'volume', { effTyp: 0x0c, eff: 0x3f }], [D00, 'note and instrument', { note: 40, instrument: 7 }],
  ])('%s: an %s put on empty rows comes back on those rows only', async (f, _what, typed) => {
    const d = read(f), song = await load(d, f), shared = song.uadePatternLayout!.sharedCells;
    const empty = cellsOf(song).filter(({ cell, at: [p, c, r] }) => show(cell) === '0 0 0 0' && !(f === D00 && goesOn(song, [p, c, r])) && !song.uadePatternLayout!.effectPatches!(p, r, c, { ...cell, ...typed }).refusal);
    expect(empty.length).toBeGreaterThan(20);
    for (let i = 0; i < 12; i++) {
      const { cell, at: [p, c, r] } = empty[Math.floor(i * empty.length / 12)], next = { ...cell, ...typed };
      const same = (shared?.(p, r, c, cell, next, song.patterns) ?? []).map((s) => `${s.pattern}:${s.channel}:${s.row} ${show({ ...song.patterns[s.pattern].channels[s.channel].rows[s.row], ...s.values })}`);
      expect(differing(song, await load(write(song, d, [p, c, r], next), f)).sort()).toEqual([`${p}:${c}:${r} ${show(next)}`, ...same].sort());
      // The same bytes played elsewhere: exactly the typed fields, nothing that merely follows from them.
      if (!('note' in typed)) for (const s of shared?.(p, r, c, cell, next, song.patterns) ?? []) expect(s.values).toEqual(typed);
    }
  }, 120_000);

  it('an EdLib instrument is taken off again', async () => {
    const d = read(D00), song = await load(d, D00);
    const { cell, at } = cellsOf(song).find((x) => x.cell.note && x.cell.note < 97 && x.cell.instrument)!;
    const again = await load(write(song, d, at, { ...cell, instrument: 0 }), D00);
    expect(again.patterns[at[0]].channels[at[1]].rows[at[2]]).toMatchObject({ note: cell.note, instrument: 0 });
  }, 60_000);

  it.each([
    ['AMusic/Void (AU)/mindflux bbs intro tune.amd', 14], ['Digital FM/Rene Verhaag/digital-fm.dfm', 1],
    ['Digital FM/VanDerNurd Music/happy tune.dfm', 1], ['Digital FM/Vincent Voois/hammer.dfm', 1], [DFM, 12],
  ])('%s shows its %i stored patterns, and an edit reaches the file', async (f, patterns) => {
    const d = read(f), song = await load(d, f);
    expect(song.patterns).toHaveLength(patterns);
    expect(song.uadePatternLayout).toBeDefined();
    const { cell, at } = cellsOf(song).filter((x) => x.cell.note > 12 && x.cell.note < 80).at(-1)!, next = { ...cell, note: cell.note + 1 };
    expect(differing(song, await load(write(song, d, at, next), f))).toContain(`${at.join(':')} ${show(next)}`);
  }, 60_000);
});

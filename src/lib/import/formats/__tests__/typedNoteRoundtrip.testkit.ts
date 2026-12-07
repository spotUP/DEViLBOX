/**
 * Shared typed-note round trip (docs/FORMAT_TYPED_NOTE_GRID.md, rule 4) for a format whose exporter is called directly:
 * a real song from public/data/songs is loaded with its parser (the grid baseline set as the product sets it at load),
 * a note + instrument the song already uses is typed into an empty grid cell, the song is saved with the format's
 * registered exporter (EditableFormatRegistry.builtins.ts) and re-parsed. The typed cell reads the note and instrument
 * back; every other cell reads back equal. A grid pattern with the same content as the edited one may be a second
 * timeline copy of the same stored pattern, so its cell at the typed (channel, row) may read either the old or the
 * typed value; all its other cells must still be equal. An unedited save reloads to the same grid (byte-exact where
 * the exporter promises it).
 *
 * Each format's <fmt>TypedNoteRoundtrip.test.ts is a thin wrapper around describeTypedNoteRoundtrip.
 */
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { setGridBaseline, baselineOf } from '@/lib/song/gridBaseline';
import type { TrackerSong } from '@/engine/TrackerReplayer';
import type { TrackerCell, Pattern } from '@/types';

type Saved = Uint8Array | ArrayBuffer | Blob;
interface SaveResult { data: Saved; warnings: string[] }
type Grid = TrackerCell[][][];

export interface TypedNoteCase {
  label: string;
  /** Song path under public/data/songs. */
  song: string;
  parse: (bytes: Uint8Array, name: string) => TrackerSong | null | Promise<TrackerSong | null>;
  save: (song: TrackerSong) => SaveResult | Promise<SaveResult>;
  /** The exporter returns the loaded bytes unchanged when no cell was edited. */
  byteExact?: boolean;
  /** Type into the channel of the copied note: the format binds instrument families to channels (C67 PCM vs FM). */
  sameChannel?: boolean;
  /** Cells the format can store a note on (Maniacs of Noise: lengths count in tempo steps); default every empty cell. */
  typeable?: (song: TrackerSong, p: number, ch: number, r: number) => boolean;
  /** The product's linked edits for a typed cell (useTrackerStore applies them): grid cells that share its stored bytes. */
  /** Known product limit that fails the typed-note case (ledger row); runs as it.fails until fixed. */
  knownLimit?: string;
  linked?: (song: TrackerSong, pattern: number, before: Pattern, after: Pattern) => Array<{ pattern: number; channel: number; row: number; values: Partial<TrackerCell> }>;
}

export const asArrayBuffer = (b: Uint8Array): ArrayBuffer => b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength) as ArrayBuffer;

const toBytes = async (d: Saved): Promise<Uint8Array> =>
  d instanceof Uint8Array ? d : d instanceof ArrayBuffer ? new Uint8Array(d) : new Uint8Array(await d.arrayBuffer());

const rows = (s: TrackerSong): Grid => s.patterns.map((p) => p.channels.map((c) => c.rows.map((r) => ({ ...r }))));

const isEmpty = (x: TrackerCell): boolean => !x.note && !x.instrument && !x.volume && !x.effTyp && !x.eff && !x.effTyp2 && !x.eff2;

function findCell(g: Grid, ok: (x: TrackerCell, p: number, ch: number, r: number) => boolean, onlyCh?: number): { p: number; ch: number; r: number } | null {
  for (let p = 0; p < g.length; p++) {
    for (let ch = 0; ch < g[p].length; ch++) {
      if (onlyCh !== undefined && ch !== onlyCh) continue;
      for (let r = 0; r < g[p][ch].length; r++) if (ok(g[p][ch][r], p, ch, r)) return { p, ch, r };
    }
  }
  return null;
}

export function describeTypedNoteRoundtrip(c: TypedNoteCase): void {
  const name = c.song.split('/').pop() ?? c.song;
  const raw = new Uint8Array(readFileSync(join(process.cwd(), 'public/data/songs', c.song)));

  const load = async (b: Uint8Array): Promise<TrackerSong> => {
    const s = await c.parse(b.slice(), name);
    expect(s).not.toBeNull();
    // The product sets the grid baseline when a song loads; baseline-aware exporters write the cells that differ from it.
    setGridBaseline(baselineOf(s!.patterns));
    return s!;
  };
  const save = async (s: TrackerSong): Promise<Uint8Array> => {
    const res = await c.save(s);
    expect(res.warnings).toEqual([]);
    return toBytes(res.data);
  };

  describe(`${c.label} typed note round trip: ${name}`, () => {
    it('saves an unedited song to the same grid', async () => {
      const song = await load(raw);
      const before = rows(song);
      const out = await save(song);
      if (c.byteExact) expect(Buffer.from(out).equals(Buffer.from(raw))).toBe(true);
      expect(rows(await load(out))).toEqual(before);
    }, 60_000);

    (c.knownLimit ? it.fails : it)('reloads a note typed in an empty cell, leaving every other cell', async () => {
      const song = await load(raw);
      const before = rows(song);
      const used = findCell(before, (x) => x.note > 0 && x.note < 97 && x.instrument > 0);
      expect(used, 'song has a note with an instrument').not.toBeNull();
      const u = before[used!.p][used!.ch][used!.r];
      const typed = { note: u.note, instrument: u.instrument };
      const t = findCell(before, (x, p, ch, r) => isEmpty(x) && (c.typeable?.(song, p, ch, r) ?? true), c.sameChannel ? used!.ch : undefined);
      expect(t, 'song has an empty cell').not.toBeNull();
      const { p: tp, ch: tch, r: tr } = t!;
      const prior = structuredClone(song.patterns[tp]);
      Object.assign(song.patterns[tp].channels[tch].rows[tr], typed);
      const links = c.linked?.(song, tp, prior, song.patterns[tp]) ?? [];
      for (const e of links) Object.assign(song.patterns[e.pattern].channels[e.channel].rows[e.row], e.values);

      const after = rows(await load(await save(song)));
      expect(after[tp]?.[tch]?.[tr]).toMatchObject(typed);

      const edited = JSON.stringify(before[tp]);
      const expected = before.map((pat) => pat.map((col) => col.map((x) => ({ ...x }))));
      expected[tp][tch][tr] = after[tp][tch][tr];
      before.forEach((pat, p) => {
        if (p === tp || JSON.stringify(pat) !== edited) return;
        // A timeline copy of the edited stored pattern: old or typed value.
        const got = after[p]?.[tch]?.[tr];
        if (got && got.note === typed.note && got.instrument === typed.instrument) expected[p][tch][tr] = got;
      });
      for (const e of links) {
        const got = after[e.pattern]?.[e.channel]?.[e.row];
        expect(got, `linked copy ${e.pattern}:${e.channel}:${e.row}`).toMatchObject(e.values);
        expected[e.pattern][e.channel][e.row] = got;
      }
      expect(after).toEqual(expected);
    }, 60_000);
  });
}

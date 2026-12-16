/**
 * Voodoo Supreme phase A: loading .vss files through parseModuleToSong yields the decoder's time-aligned grid
 * (display only; note write-back is phase B). Expected values were measured from the song bytes with the decoder:
 * voo8.vss: 787 rows (8 ticks per row, 50 Hz; 6289 at one tick per row), 365 / 599 / 481 / 562 notes per voice; silkworm.vss: 865 rows (6913),
 * 790 / 723 / 312 / 298 notes per voice. Pitch = periodToPitch of the replayer's table period (voo8 voice 0 first note: table
 * period 224 = pitch 36), shown lifted by 12 on both songs (octaveLift) because the lowest pitch is -11. Octave unverified
 * against audio.
 */
import { columnNotes } from '@/lib/tracker/noteColumns';
import { isPitchedNote } from '@/lib/tracker/noteValue';
import { describe, it, expect, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { TrackerSong } from '@/engine/TrackerReplayer';

const sentinel = vi.hoisted(() => ({ calls: 0 }));
vi.mock('../formats/voodooSupremeGrid', async (importOriginal) => {
  const orig = await importOriginal<typeof import('../formats/voodooSupremeGrid')>();
  return { ...orig, buildVoodooGrid: (...a: Parameters<typeof orig.buildVoodooGrid>) => { sentinel.calls++; return orig.buildVoodooGrid(...a); } };
});

const ROOT = process.cwd();
const rowsOf = (song: TrackerSong, voice: number) => song.patterns.flatMap((p) => p.channels[voice].rows);
const played = (song: TrackerSong, voice: number) => rowsOf(song, voice).flatMap((c) => columnNotes(c)).filter((n) => isPitchedNote(n));

async function load(path: string): Promise<TrackerSong> {
  const { parseModuleToSong } = await import('../parseModuleToSong');
  const raw = new Uint8Array(readFileSync(join(ROOT, path)));
  const before = sentinel.calls;
  const song = await parseModuleToSong(new File([raw], path.split('/').pop() as string));
  expect(sentinel.calls).toBeGreaterThan(before);
  expect(song.gridUnmatchedReason).toBeUndefined();
  return song;
}

describe('voodoo supreme import route', () => {
  it('voo8.vss', async () => {
    const song = await load('public/data/songs/voodoo/voo8.vss');
    expect(song.numChannels).toBe(4);
    expect(song.initialSpeed).toBe(8);
    expect(rowsOf(song, 0).length).toBe(787);
    expect([0, 1, 2, 3].map((v) => played(song, v).length)).toEqual([365, 599, 481, 562]);
    const first = song.patterns[0].channels.map((c) => c.rows.slice(0, 16).map((r) => r.note));
    expect(first[0]).toEqual([36, 36, 36, 36, 36, 36, 36, 36, 36, 36, 36, 36, 36, 36, 36, 36]);
    // row 0 cut on voices 1 and 2: the voice has not sounded yet, so it shows empty (its 0xFF byte is kept for export)
    expect(first[1]).toEqual([0, 39, 39, 39, 39, 39, 39, 39, 39, 39, 39, 39, 39, 39, 39, 39]);
    expect(first[2]).toEqual([0, 0, 43, 43, 0, 43, 43, 0, 43, 43, 0, 43, 44, 0, 44, 44]);
  });
  it('silkworm.vss', async () => {
    const song = await load('public/data/songs/voodoo-supreme/silkworm.vss');
    expect(rowsOf(song, 0).length).toBe(865);
    expect([0, 1, 2, 3].map((v) => played(song, v).length)).toEqual([790, 723, 312, 298]);
    expect(song.patterns[0].channels[0].rows[0].note).toBe(37);
    expect(song.patterns[0].channels[0].rows[1].note).toBe(97);
  });
});

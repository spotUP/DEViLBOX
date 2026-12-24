/**
 * An AProSys row lasts its step's duration times the tempo, and both can be edited while the song plays. The playhead
 * counted on with the row lengths of the start of the song, so it left the music at the edited row. Here the real
 * player gets the edited bytes in the middle of a song, as chip RAM does, and is followed tick by tick to its loop.
 */
import { describe, it, expect } from 'vitest';
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { songRowTicks, songTickGrid } from '@engine/replayer/tickGridFollow';
import { PlayedRowsClock } from '@engine/replayer/playedRowsClock';
import type { TrackerSong } from '@engine/TrackerReplayer';
import { parseAProSysFile, readSections } from '@/lib/import/formats/AProSysParser';
import { STEP_SIZE, STEP_FIELDS, STEP_VOICE_FIELDS, readField, writeField, type AProSysField } from '@/lib/import/formats/aProSysInstrument';
import { patchModuleByLayout } from '@/lib/export/layoutPatch';
import { baselineOf, extraBaselineOf, setGridBaseline } from '@/lib/song/gridBaseline';
import { tickGridPosition } from '@/lib/tracker/tickGridPosition';
import { NuadeHeadless } from '../nuadeHeadless';

const DIR = join(__dirname, '../../../../public/data/songs/aprosys');
const SONGS = (readdirSync(DIR, { recursive: true }) as string[]).filter((f) => f.endsWith('.aps')).sort();
const RATE = 48000;
const STEP = 960; // 20 ms, one player tick
const TICK_HZ = 709379 / 14187;
const LIMIT = RATE * 900;

const parse = (bytes: Uint8Array) => parseAProSysFile(bytes.slice().buffer as ArrayBuffer, 'song.aps');
const baseline = (song: TrackerSong) => setGridBaseline(baselineOf(song.patterns), extraBaselineOf(song.patterns));
/** `loaded`: the song the edited grid was decoded from (a table edit reads the grid again). */
interface Edit { bytes: Uint8Array; song: TrackerSong; loaded: TrackerSong }

/** Play, apply the edit when the player stands at (order, row), and list where the clock and the player differ. */
async function follow(raw: Uint8Array, at: { order: number; row: number }, edit: Edit) {
  const song = parse(raw);
  baseline(song);
  const unedited = songTickGrid(song);
  const clock = new PlayedRowsClock(song);
  const nu = await NuadeHeadless.create(RATE);
  nu.open(raw.slice(), 'song.aps', 'aprosys');
  nu.start(0);
  const wrong: string[] = [];
  let [checked, oldWrong, edited, wraps, held, last, lastOrder] = [0, 0, false, 0, 0, '', 0];
  for (let frame = 0; frame < LIMIT;) {
    const r = nu.render(STEP, true);
    frame += r.frames;
    if ((r.flags & 1) !== 0 || r.frames === 0) break;
    const s = nu.snapshot(frame);
    if (!s) continue;
    const tick = Math.floor((frame / RATE) * TICK_HZ) + 1; // row 0 starts in InitSound, so the interrupt at frame 0 is tick 1
    const now = `${s.order}:${s.row}`;
    const shown = clock.at(tick);
    if (`${shown.songPos}:${shown.row}` !== now && wrong.length < 5) wrong.push(`tick ${tick}: player ${now}, playhead ${shown.songPos}:${shown.row}`);
    const old = tickGridPosition(tick, unedited);
    if (`${old.songPos}:${old.row}` !== now) oldWrong++;
    checked++;
    if (!edited && s.order === at.order && s.row === at.row) {
      edited = true;
      const p = nu.m._malloc(edit.bytes.length);
      nu.m.HEAPU8.set(edit.bytes, p);
      expect((nu.m as unknown as { _nw_module_replace(p: number, n: number): number })._nw_module_replace(p, edit.bytes.length)).toBe(1);
      nu.m._free(p);
      baseline(edit.loaded);
      clock.change(edit.song);
    }
    if (s.order < lastOrder && ++wraps === 2) break;
    lastOrder = s.order;
    held = now === last ? held + 1 : 0;
    last = now;
    if (held > 50 * 30) break; // an order list past the last step holds its row
  }
  nu.close();
  return { wrong, checked, oldWrong, edited };
}

/** Type another tempo in a cell that holds one, at or after a place; null when the song has no tempo there. */
function tempoEdit(raw: Uint8Array, from: { order: number; row: number }): Edit | null {
  const song = parse(raw);
  baseline(song);
  const before = JSON.stringify(songRowTicks(song));
  for (let pos = from.order; pos < song.songPositions.length; pos++) {
    const pattern = song.songPositions[pos]!;
    for (let row = pos === from.order ? from.row + 2 : 0; row < song.patterns[pattern]!.length; row++) {
      for (let ch = 0; ch < 4; ch++) {
        const at = song.uadePatternLayout!.getCellFileOffset!(pattern, row, ch);
        if (at < 0 || !(raw[at + 2]! & 0x40)) continue;
        const level = raw[at + 2]! & 0x3f;
        const patterns = structuredClone(song.patterns);
        const cell = patterns[pattern]!.channels[ch]!.rows[row]!;
        cell.volume = 0x10 + (level === 5 ? 9 : 5);
        const next = { ...song, patterns };
        if (JSON.stringify(songRowTicks(next)) === before) continue;
        return { song: next, loaded: song, bytes: patchModuleByLayout(raw.slice().buffer as ArrayBuffer, song.uadePatternLayout!, patterns).bytes };
      }
    }
  }
  return null;
}

/**
 * The song with a tempo entry on its first note after a place. No song on disk plays one: the only tempo entry (in
 * futureinview!!!!!!.aps) holds no note, and the player reads a tempo when an entry starts a note.
 */
function withTempo(raw: Uint8Array, from: { order: number; row: number }): Uint8Array {
  const song = parse(raw);
  for (let pos = from.order; pos < song.songPositions.length; pos++) {
    const pattern = song.songPositions[pos]!;
    for (let row = pos === from.order ? from.row + 2 : 0; row < song.patterns[pattern]!.length; row++) {
      for (let ch = 0; ch < 4; ch++) {
        const at = song.uadePatternLayout!.getCellFileOffset!(pattern, row, ch);
        if (at < 0 || (raw[at]! & 0x3f) === 0x3f) continue;
        const bytes = raw.slice();
        bytes[at + 2] = (raw[at + 2]! & 0x80) | 0x40 | 7;
        if (tempoEdit(bytes, from)) return bytes;
      }
    }
  }
  return raw;
}

function stepEdit(raw: Uint8Array, step: number, field: AProSysField, change: (v: number) => number): Edit {
  const at = readSections(raw)![1]!.at + step * STEP_SIZE;
  const bytes = raw.slice();
  const record = [...raw.subarray(at, at + STEP_SIZE)];
  bytes.set(writeField(record, 0, field, change(readField(record, 0, field))), at);
  const song = parse(bytes);
  return { bytes, song, loaded: song };
}

const read = (f: string) => new Uint8Array(readFileSync(join(DIR, f)));
const AT = { order: 1, row: 3 };
const TEMPO_SONGS = SONGS.filter((f) => parse(read(f)).songPositions.length > 2 && tempoEdit(withTempo(read(f), AT), AT)).slice(0, 6);
const CLIFFS = 'Petter A. Urkedal/cliffs.aps';

describe('AProSys: the playhead follows an edit of the row lengths while the song plays', () => {
  it('has songs with a tempo in the grid', () => { expect(TEMPO_SONGS.length).toBeGreaterThan(2); });

  it.each(TEMPO_SONGS)('a tempo typed in the grid, %s', async (f) => {
    const raw = withTempo(read(f), AT);
    const r = await follow(raw, AT, tempoEdit(raw, AT)!);
    expect(r.edited).toBe(true);
    expect(r.wrong).toEqual([]);
    expect(r.checked).toBeGreaterThan(500);
    expect(r.oldWrong, 'the row lengths of the start of the song leave the music').toBeGreaterThan(0);
  }, 300000);

  it.each([
    ['Row Length of the playing step', 1, STEP_FIELDS[0]!, (v: number) => v + 1],
    ['Row Length of a later step', 2, STEP_FIELDS[0]!, (v: number) => v + 1],
    ['Rows of the playing step', 1, STEP_FIELDS[1]!, (v: number) => v - 2],
    ['Rows of a later step', 2, STEP_FIELDS[1]!, (v: number) => v - 2],
    ['a track of the playing step', 1, STEP_VOICE_FIELDS[0]![0]!, (v: number) => (v > 0 ? v - 1 : 1)],
  ] as const)('%s', async (_name, step, field, change) => {
    const raw = read(CLIFFS);
    const r = await follow(raw, AT, stepEdit(raw, step, field, change));
    expect(r.edited).toBe(true);
    expect(r.wrong).toEqual([]);
    expect(r.checked).toBeGreaterThan(500);
  }, 300000);
});

/**
 * Speedy System and Speedy A1 System grids vs the real replayers, tick by tick (nuade C ports, Nuade.wasm). Neither player
 * reports a song position, so the test counts ticks: grid row n starts at tick n * ticks-per-row. At every tick of the
 * whole song each voice must hold the note and the sample of the last grid note that sounded on its channel, so a wrong
 * note, instrument, order entry, speed or row time shows as a mismatch from that tick on. The same comparison proves a note
 * typed on an empty row (saved, reloaded, played) and the last row of an A1 song that a voice's end cell cuts.
 */
import { describe, it, expect, afterAll } from 'vitest';
import { readFileSync, readdirSync } from 'node:fs';
import { resolve } from 'node:path';
import { NuadeHeadless } from '@/engine/nuade/nuadeHeadless';
import type { TrackerSong } from '@/engine/TrackerReplayer';
import type { TrackerCell } from '@/types';
import { parseSpeedySystemFile } from '../SpeedySystemParser';
import { parseSpeedyA1File } from '../SpeedyA1SystemParser';
import { exportSpeedySystem } from '@/lib/export/SpeedySystemExporter';
import { exportSpeedyA1 } from '@/lib/export/SpeedyA1Exporter';
import { baselineOf, setGridBaseline } from '@/lib/song/gridBaseline';
import { sharedCellEdits } from '@/lib/song/sharedCellEdits';

const SONGS = resolve(process.cwd(), 'public/data/songs');
const RATE = 48000;
/** Both players: CIA timer 14187 at 709379 Hz (SS_TICK_LENGTH, SA1_TICK_LENGTH), not exactly 50 Hz. */
const TICK_FRAMES = RATE * 14187 / 709379;

const FORMATS = [
  {
    player: 'speedysystem', dir: 'speedy-system',
    // SnareDrum.ss is a sample that shares the extension: no SPEEDY-SYSTEM magic
    isSong: (b: Uint8Array) => String.fromCharCode(...b.subarray(0, 13)) === 'SPEEDY-SYSTEM',
    parse: parseSpeedySystemFile,
    // second byte 0xFF stops the voice, a sample number above 0x30 leaves it stopped: the old note stays (ss_module.c ss_cell_start)
    sounds: (c: TrackerCell) => c.note > 0 && c.eff !== 0xff && c.instrument > 0,
  },
  {
    player: 'speedya1system', dir: 'speedy-a1-system', isSong: () => true,
    parse: async (b: ArrayBuffer, n: string) => parseSpeedyA1File(b, n),
    sounds: (c: TrackerCell) => c.note > 0 && c.instrument > 0,
  },
];

async function check(h: NuadeHeadless, bytes: Uint8Array, name: string, player: string, song: TrackerSong, sounds: (c: TrackerCell) => boolean) {
  h.open(bytes, name, player);
  if (!h.start(0)) throw new Error(`nuade refused ${name}`);
  const mismatches: string[] = [];
  const held = Array.from({ length: 4 }, () => ({ note: -1, instrument: -1 }));
  // sample in the middle of each tick
  let frame = 0, ticks = 0, notes = 0;
  for (const pos of song.songPositions) {
    const pattern = song.patterns[pos];
    for (let row = 0; row < pattern.length; row++) {
      for (let tick = 0; tick < song.initialSpeed; tick++) {
        const middle = Math.round((ticks + 0.5) * TICK_FRAMES);
        h.render(middle - frame);
        frame = middle;
        const s = h.snapshot(frame);
        if (!s) throw new Error(`no snapshot ${name}`);
        for (let ch = 0; ch < 4; ch++) {
          const cell = pattern.channels[ch].rows[row];
          if (tick === 0 && sounds(cell)) { held[ch] = { note: cell.note - 1, instrument: cell.instrument - 1 }; notes++; }
          const v = s.voices[ch];
          if (held[ch].note < 0) continue;
          if ((v.note !== held[ch].note || v.instrument !== held[ch].instrument) && mismatches.length < 10) {
            mismatches.push(`${pos}:${row}.${tick} ch${ch} grid ${held[ch].note}/${held[ch].instrument} player ${v.note}/${v.instrument}`);
          }
        }
        ticks++;
      }
    }
  }
  h.close();
  return { mismatches, ticks, notes };
}

describe.each(FORMATS)('$player grid matches the nuade replayer per tick', ({ player, dir, isSong, parse, sounds }) => {
  const names = readdirSync(resolve(SONGS, dir)).filter((f) => !f.startsWith('.') && isSong(new Uint8Array(readFileSync(resolve(SONGS, dir, f))))).sort();

  it('finds its songs', () => expect(names.length).toBeGreaterThan(0));

  it.each(names)('%s', async (name) => {
    const bytes = new Uint8Array(readFileSync(resolve(SONGS, dir, name)));
    const song = await parse(bytes.slice().buffer, name);
    const r = await check(await NuadeHeadless.create(RATE), bytes, name, player, song, sounds);
    console.log(`TICKEXACT ${player} ${name}: ticks=${r.ticks} notes=${r.notes} mismatches=${r.mismatches.length}`);
    expect(r.mismatches).toEqual([]);
    expect(r.notes).toBeGreaterThan(1000);
  }, 300_000);
});

afterAll(() => setGridBaseline(null));

const grid = (s: TrackerSong) => s.patterns.map((p) => p.channels.map((c) => c.rows));

/** Types a cell as the tracker store does: the other grid cells of the same stored cell follow. */
function type(song: TrackerSong, p: number, ch: number, row: number, cell: Partial<TrackerCell>): void {
  const before = structuredClone(song.patterns[p]);
  Object.assign(song.patterns[p].channels[ch].rows[row], cell);
  for (const e of sharedCellEdits(song.uadeVariableLayout!, p, before, song.patterns[p], song.patterns)) {
    Object.assign(song.patterns[e.pattern].channels[e.channel].rows[e.row], e.values);
  }
}

describe('a note typed on an empty row is saved and the replayer plays it', () => {
  it('Speedy System: a pattern that outgrows its slot and ends in a run code', async () => {
    const [ss] = FORMATS;
    const name = 'pauker_rap_2.ss';
    const bytes = new Uint8Array(readFileSync(resolve(SONGS, ss.dir, name)));
    const song = await ss.parse(bytes.slice().buffer, name);
    const before = structuredClone(grid(song));
    setGridBaseline(baselineOf(song.patterns));
    expect(before[0][2][1].note).toBe(0);
    type(song, 0, 2, 1, { note: 40, instrument: before[0][2][0].instrument });
    const res = await exportSpeedySystem(song);
    expect(res.warnings).toEqual([]);
    const re = await ss.parse(res.data.slice().buffer, name);
    expect(re.uadeVariableLayout).toBeTruthy();
    const got = structuredClone(grid(re));
    expect(got[0][2][1]).toMatchObject({ note: 40, instrument: before[0][2][0].instrument });
    const map = song.uadeVariableLayout!.trackMap;
    got.forEach((p, pi) => p.forEach((rows, ch) => {
      if (map[pi][ch] !== map[0][2]) return;
      expect(rows[1].note).toBe(40);
      rows[1] = before[pi][ch][1];
    }));
    expect(got).toEqual(before);
    const r = await check(await NuadeHeadless.create(RATE), res.data, name, ss.player, re, ss.sounds);
    expect(r.mismatches).toEqual([]);
  }, 300_000);

  it('Speedy A1: fills the three bytes of the empty cell, at every play of it', async () => {
    const a1 = FORMATS[1];
    const name = 'digital voyage.sas';
    const bytes = new Uint8Array(readFileSync(resolve(SONGS, a1.dir, name)));
    const song = await a1.parse(bytes.slice().buffer, name);
    setGridBaseline(baselineOf(song.patterns));
    const nb = song.uadeVariableLayout!.noteBytes!;
    const plays = (offset: number) => nb.filter((n) => n.offset === offset);
    const x = nb.find((n) => n.note === 0 && n.row > 0 && plays(n.offset).length > 1)!;
    const instrument = song.patterns.flatMap((p) => p.channels.flatMap((c) => c.rows)).find((c) => c.instrument > 0)!.instrument;
    type(song, x.pattern, x.channel, x.row, { note: 40, instrument });
    for (const n of plays(x.offset)) expect(song.patterns[n.pattern].channels[n.channel].rows[n.row]).toMatchObject({ note: 40, instrument });
    const res = await exportSpeedyA1(song);
    expect(res.warnings).toEqual([]);
    expect(res.data.length).toBe(bytes.length);
    res.data.forEach((b, i) => { if (b !== bytes[i] && (i < x.offset || i > x.offset + 2)) throw new Error(`byte ${i} changed`); });
    const re = await a1.parse(res.data.slice().buffer, name);
    expect(grid(re)).toEqual(grid(song));
    const r = await check(await NuadeHeadless.create(RATE), res.data, name, a1.player, re, a1.sounds);
    expect(r.mismatches).toEqual([]);
  }, 300_000);

  it('Speedy A1: says so when the typed note has no instrument', async () => {
    const name = 'digital voyage.sas';
    const bytes = new Uint8Array(readFileSync(resolve(SONGS, 'speedy-a1-system', name)));
    const song = parseSpeedyA1File(bytes.slice().buffer, name);
    setGridBaseline(baselineOf(song.patterns));
    const x = song.uadeVariableLayout!.noteBytes!.find((n) => n.note === 0)!;
    song.patterns[x.pattern].channels[x.channel].rows[x.row].note = 40;
    const res = await exportSpeedyA1(song);
    expect(res.warnings).toEqual([expect.stringContaining('needs instrument')]);
    expect(res.data).toEqual(bytes);
  });
});

describe('Speedy A1: the row a voice ends the song on shows the notes of the voices before it', () => {
  const a1 = FORMATS[1];
  const name = 'digital voyage.sas';
  const raw = new Uint8Array(readFileSync(resolve(SONGS, a1.dir, name)));
  const END_VOICE = 2;

  // The demo song ends in its order list at its first voice (no cut row), so the cut row is made in a copy of it.
  it.each(['cell', 'order'] as const)('end in the %s', async (kind) => {
    const full = parseSpeedyA1File(raw.slice().buffer, name);
    const num = (i: number) => (raw[0x10 + i * 2] << 8) | raw[0x11 + i * 2];
    // first play of END_VOICE's file pattern, so its end cell cuts this position and no earlier one
    const firstPlay = (p: number) => !Array.from({ length: p * 4 + END_VOICE }, (_, i) => num(i)).includes(num(p * 4 + END_VOICE));
    const at = full.uadeVariableLayout!.noteBytes!.find((n) => n.pattern > 40 && n.channel < END_VOICE && n.note > 0
      && (kind === 'order' ? n.row === 0 : n.row > 0 && firstPlay(n.pattern)))!;
    expect(at).toBeDefined();
    const bytes = raw.slice();
    const order = 0x10 + at.pattern * 8 + END_VOICE * 2; // the song starts at position 0
    if (kind === 'order') bytes.set([0xff, 0xff], order);
    else {
      // the highest pattern number stays: the sample tables lie behind the patterns
      const spare = 0x1010 + ((raw[order] << 8) | raw[order + 1]) * 0x30 + at.row * 3;
      bytes[spare] = 0xff;
    }
    const song = parseSpeedyA1File(bytes.slice().buffer, name);
    const last = song.patterns[song.patterns.length - 1];
    const row = last.length - 1;
    const played = last.channels.map((c) => c.rows[row]);
    played.slice(END_VOICE).forEach((c) => expect(c.note).toBe(0));
    expect(song.uadeVariableLayout!.noteBytes!.some((n) => n.pattern === song.patterns.length - 1 && n.row === row && n.channel >= END_VOICE)).toBe(false);
    expect([song.patterns.length - 1, row]).toEqual([at.pattern, at.row]);
    expect(played[at.channel].note).toBe(at.note);
    const r = await check(await NuadeHeadless.create(RATE), bytes, name, a1.player, song, a1.sounds);
    console.log(`CUTROW ${kind}: patterns=${song.patterns.length} row=${row} notes=${played.filter((c) => c.note > 0).length} ticks=${r.ticks} mismatches=${r.mismatches.length}`);
    expect(r.mismatches).toEqual([]);
  }, 300_000);
});

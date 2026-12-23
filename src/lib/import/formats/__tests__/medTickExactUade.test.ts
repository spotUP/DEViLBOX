/**
 * OctaMED MMD0/MMD1: the grid is what the player plays. Each local song runs headless for a whole pass in OctaMED's own
 * replayer (UADE's eagleplayers "MED/OctaMED (4ch)" = proplayer.a and "MED/OctaMED (8ch)" = pro8player.a). The player's
 * memory is read as it goes: song position, block, line, tick of the line, and per track the note of the line
 * (trk_currnote), the current instrument (trk_previnstr) and, on 4 tracks, the volume a Cxx set (trk_prevvol).
 *
 * The importer used to drop FFF, the command that turns a note off, and to read MED's hold (8) and synth jump (E) as
 * ProTracker's panning and Exx.
 */
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { openUade, PaulaSession, readChipRam, type PaulaLogModule } from '@/engine/__tests__/gridOracle';
import { parseMEDFile, MED_NOTE_BASE_TRANSPOSE } from '../MEDParser';

const DIR = 'public/data/songs/octamed-mmd0/';
/** The name's prefix picks UADE's player, as eagleplayer.conf maps it: octamed = 8 tracks, mmd0 = 4. */
const SONGS = [
  { file: 'med.sadman', player: 'octamed.sadman', tracks: 8, noteOffs: 16 },
  { file: 'universal monsters - title.mmd0', player: 'title.mmd0', tracks: 4, noteOffs: 0 },
  { file: 'universal monsters - dracula.mmd0', player: 'dracula.mmd0', tracks: 4, noteOffs: 0 },
];
/** struct MMD0 (MMD_FileFormat.doc): the player's own fields in the module header. */
const HEADER = { block: 42, line: 44, position: 46, counter: 50 };
/** medtrkdata.i */
const TRACK = { previnstr: 1, prevvol: 2, currnote: 13 };
const RAM = 0x200000;

/** The relocated module and the player's table of track structs, in 68k memory. */
function locate(mod: PaulaLogModule, bytes: Uint8Array, tracks: number): { module: number; table: number } {
  const ram = readChipRam(mod, 0, RAM), v = new DataView(ram.buffer), len = new DataView(bytes.buffer, bytes.byteOffset).getUint32(4);
  const magic = new DataView(bytes.buffer, bytes.byteOffset).getUint32(0);
  let module = 0, table = 0;
  for (let a = 0x1000; a < RAM - 64; a += 2) {
    if (!module && v.getUint32(a) === magic && v.getUint32(a + 4) === len && v.getUint32(a + 8) > a) module = a;
    // trackdata8 / trackdataptrs: evenly spaced pointers to the structs that lie right before the table.
    const first = v.getUint32(a), step = v.getUint32(a + 4) - first;
    if (!table && first > 0x1000 && first < a && step > 0x60 && step < 0x100 && a - first >= tracks * step && a - first < 0x800
      && Array.from({ length: tracks }, (_, t) => v.getUint32(a + 4 * t) === first + t * step).every(Boolean)
      && (tracks === 8 ? a - first === 8 * step : true)) table = a;
  }
  return { module, table };
}

async function compare(s: typeof SONGS[number]) {
  const bytes = new Uint8Array(readFileSync(DIR + s.file));
  const song = parseMEDFile(bytes.slice().buffer, s.file);
  const mod = await openUade();
  const session = new PaulaSession(mod, bytes, s.player, { loop: true });
  session.step();
  const { module, table } = locate(mod, bytes, s.tracks);
  expect(module, 'module in 68k memory').toBeGreaterThan(0);
  expect(table, 'track table in 68k memory').toBeGreaterThan(0);
  const tv = new DataView(readChipRam(mod, table, s.tracks * 4).buffer);
  const tracks = Array.from({ length: s.tracks }, (_, t) => tv.getUint32(t * 4));

  // What the grid says, row by row in song order. The speed command of a row counts from that row on.
  const rows: { position: number; row: number; block: number; speed: number; bpm: number; cells: { note: number; instrument: number; volume: number | null }[] }[] = [];
  let speed = song.initialSpeed, bpm = song.initialBPM;
  const instrument = Array.from({ length: s.tracks }, () => 0);
  song.songPositions.forEach((block, position) => {
    const p = song.patterns[block];
    for (let row = 0; row < p.length; row++) {
      const cells = p.channels.map((c, t) => {
        const x = c.rows[row];
        if (x.instrument) instrument[t] = x.instrument;
        if (x.effTyp === 0x0f) { if (x.eff < 0x20) speed = x.eff; else bpm = x.eff; }
        return { note: x.note, instrument: instrument[t], volume: x.effTyp === 0x0c ? x.eff : null };
      });
      rows.push({ position, row, block, speed, bpm, cells });
    }
  });

  const wrong: string[] = [];
  const say = (m: string): void => { if (wrong.length < 12) wrong.push(m); };
  let at = -1, ticks = 0, last = -1, notes = 0, volumes = 0, chunks = 0, startChunk = 0, expectedMs = 0;
  // The header names the line to come; it moves on (AdvSngPtr) once the line it named is read and its notes have started.
  let coming = { position: 0, block: song.songPositions[0], line: 0 };
  for (;;) {
    if (!session.step()) { say('the player stopped'); break; }
    chunks++;
    const h = new DataView(readChipRam(mod, module, 52).buffer);
    const now = { position: h.getUint16(HEADER.position), block: h.getUint16(HEADER.block), line: h.getUint16(HEADER.line) };
    const counter = h.getUint8(HEADER.counter);
    if (now.position !== coming.position || now.line !== coming.line) {
      // Not the last row: UADE sees the song end there and starts it anew, which sets the counter to the speed.
      if (at >= 0 && at < rows.length - 1 && last !== rows[at].speed - 1) say(`row ${at}: player ${last + 1} ticks, grid ${rows[at].speed}`);
      at++;
      if (at === rows.length) { expect(coming, 'the song goes back to its start').toEqual({ position: 0, block: song.songPositions[0], line: 0 }); break; }
      if (at === 1) startChunk = chunks;
      const g = rows[at];
      if (at >= 1) expectedMs += (g.speed * 2500) / g.bpm;
      if (g.position !== coming.position || g.block !== coming.block || g.row !== coming.line) {
        say(`row ${at}: player ${JSON.stringify(coming)}, grid position ${g.position} block ${g.block} row ${g.row}`);
        break;
      }
      tracks.forEach((addr, t) => {
        const d = readChipRam(mod, addr, 16), c = g.cells[t];
        const note = d[TRACK.currnote] ? d[TRACK.currnote] + MED_NOTE_BASE_TRANSPOSE : 0;
        if (note !== c.note) say(`position ${g.position} row ${g.row} track ${t}: player note ${note}, grid ${c.note}`);
        if (c.instrument && d[TRACK.previnstr] + 1 !== c.instrument) say(`position ${g.position} row ${g.row} track ${t}: player instrument ${d[TRACK.previnstr] + 1}, grid ${c.instrument}`);
        if (s.tracks === 4 && c.volume !== null) {
          volumes++;
          if (d[TRACK.prevvol] !== c.volume) say(`position ${g.position} row ${g.row} track ${t}: player volume ${d[TRACK.prevvol]}, grid ${c.volume}`);
        }
        if (note) notes++;
      });
      coming = now;
    }
    if (at >= 0 && counter !== last) ticks++;
    // A tick that has reset the counter but not read its line yet still belongs to the line before.
    if (counter !== 0 || last < 0 || coming === now) last = counter;
  }
  const playedMs = (chunks - startChunk) * 10;
  session.close();
  const noteOffs = song.patterns.flatMap((p) => p.channels.flatMap((c) => c.rows)).filter((c) => c.effTyp === 0x0e && c.eff === 0xc0).length;
  return { wrong, notes, volumes, ticks, rows: rows.length, playedMs, expectedMs, noteOffs };
}

describe('OctaMED MMD0/MMD1: the grid against OctaMED\'s own replayer', { timeout: 300_000 }, () => {
  for (const s of SONGS) {
    it(`${s.file}: every line has the player's position, ticks, notes, instruments and volumes`, async () => {
      const r = await compare(s);
      expect(r.wrong).toEqual([]);
      expect(r.notes).toBeGreaterThan(200);
      expect(r.ticks).toBeGreaterThan(r.rows * 4);
      if (s.tracks === 4) expect(r.volumes).toBeGreaterThan(100);
      // The tempo: one pass takes as long as the grid's speed and BPM say.
      expect(Math.abs(r.playedMs - r.expectedMs) / r.expectedMs, `player ${r.playedMs} ms, grid ${r.expectedMs} ms`).toBeLessThan(0.01);
      expect(r.noteOffs, 'FFF cells shown as note cuts').toBe(s.noteOffs);
    });
  }
});

/**
 * Silmarils grid vs the real replayer, tick by tick (nuade C port, Nuade.wasm), one grid per subsong. At every tick of the
 * stream each voice must hold its last grid note, and on every row with a note that note's instrument slot. A row lasts as long as its wait byte says (sil_music_tick): the wait
 * counts down from units * 256 by the tempo's rate, and the batch behind it runs on the tick that finds at most one rate left.
 * The sample bytes are checked in ../../__tests__/amigaPlayerSamples.test.ts.
 */
import { describe, it, expect } from 'vitest';
import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { NuadeHeadless } from '@/engine/nuade/nuadeHeadless';
import { songFile } from '../../__tests__/helpers/playerInstruments';
import { GridFollow, songTickGrid, type GridFollowPosition } from '@/engine/replayer/tickGridFollow';
import { soundedGridNote } from '@/engine/uade/soundedGridNote';
import { parseModuleToSong } from '@/lib/import/parseModuleToSong';
import { parseSilmarilsFile, silmarilsSubsongCount } from '../SilmarilsParser';

const RATE = 48000;
/** SIL_TICK_LENGTH at the PAL CIA clock. */
const TICK_FRAMES = RATE * 0xCD0 / 709379;

/** The wait units that close each row, from the raw stream (`block`: file offset of the music block). */
function rowWaits(b: Uint8Array, block: number): number[] {
  const waits: number[] = [];
  let command = 0;
  for (let at = block + 6; ;) {
    if (b[at] === 0xff) {
      command = b[at + 1] & 0x3f;
      at += 2;
      if (command === 0) return waits;
    } else if (b[at] >= 0x80) { waits.push(b[at++] - 0x80); continue; }
    at += command === 1 ? 2 : command === 2 ? 1 : 0;
  }
}

/** A main file (sil_container_parse) that fills slot n with sample block n: silmarils_smallest.mok has no samples of its own. */
function standInMainFile(slots: number): Uint8Array {
  const script = [...Array.from({ length: slots }, (_, n) => [0xcd, 0, n, 0, n, 0, 0]).flat(), 0x3f];
  const header = 0x18 + script.length + (script.length & 1);
  const table = header + 0x58;
  const first = table + 4 * (slots + 1);
  const size = 0x10 + 64;
  const out = new Uint8Array(first + slots * size);
  const v = new DataView(out.buffer);
  v.setUint16(4, 0x16);
  v.setUint32(0x0e, header);
  v.setUint16(0x12, 0x20);
  v.setUint16(0x16, 0x20);
  out.set(script, 0x18);
  v.setUint32(header, 0x58);
  v.setUint32(header + 0x0c, 0x58);
  v.setUint16(header + 0x10, slots);
  for (let n = 0; n < slots; n++) {
    const block = first + n * size;
    v.setUint32(table + 4 * n, block - (table + 4 * n));
    out[block] = 1;
    v.setUint32(block + 2, size);
    out.fill(0x20, block + 0x10, block + size);
  }
  return out;
}

/**
 * The playhead: the follow is fed the player's own tick count, as NuadeEngine does, over two passes. The row shown must be
 * the stream row of that tick. `soundingWithoutNotes`: ticks with sound while a row more than ten past the last note is shown.
 */
async function followed(bytes: Uint8Array, name: string, waits: number[], rate: number, main?: Uint8Array) {
  const song = await parseModuleToSong(new File([bytes.slice()], name));
  const follow = new GridFollow();
  follow.setGrid(songTickGrid(song));
  let at: GridFollowPosition = { songPos: 0, row: 0, ticks: 0 };
  follow.onPosition((p) => { at = p; });
  const rowAt = waits.flatMap((w, row) => Array<number>(Math.max(1, Math.ceil(w * 256 / rate))).fill(row));
  const h = await NuadeHeadless.create(RATE);
  h.clearFiles();
  if (main) h.addFile('silmarils', main);
  h.open(bytes, name, 'silmarils');
  expect(h.start(0)).toBe(true);
  const wrong: string[] = [];
  let frame = 0, sounding = 0, soundingWithoutNotes = 0;
  const lastNoteRow = Math.max(...song.patterns[0].channels.map((c) => c.rows.reduce((last, cell, row) => (cell.note > 0 ? row : last), -1)));
  for (let tick = 0; tick < 2 * rowAt.length; tick++) {
    const middle = Math.round((tick + 0.5) * TICK_FRAMES);
    const { stereo } = h.render(middle - frame);
    frame = middle;
    const s = h.snapshot(frame)!;
    follow.followTicks(s.row * Math.max(1, s.speed) + s.tick);
    // nuade counts from 0 again on the tick behind the one that loops: past the loop its count stands one tick (4.6 ms) back.
    const heard = tick < rowAt.length ? tick : tick - rowAt.length - 1;
    if (heard >= 0 && (at.songPos !== 0 || at.row !== rowAt[heard])) wrong.push(`tick ${tick}: row ${at.songPos}:${at.row}, heard ${rowAt[heard]}`);
    if (stereo.some((v) => Math.abs(v) > 0.001)) { sounding++; if (at.row > lastNoteRow + 10) soundingWithoutNotes++; }
  }
  h.close();
  h.clearFiles();
  return { song, wrong: wrong.slice(0, 5), sounding, soundingWithoutNotes, rowMs: 2500 * song.initialSpeed / song.initialBPM };
}

interface Case { bytes: Uint8Array; name: string; subsong: number; block: number; rate: number; main?: Uint8Array; waits?: number[] }

const parseTune = (bytes: Uint8Array, name: string, subsong: number) =>
  parseSilmarilsFile(bytes.slice().buffer, name, { count: silmarilsSubsongCount(bytes), current: subsong, fileName: name });

async function compare({ bytes, name, subsong, block, rate, main, waits = rowWaits(bytes, block) }: Case) {
  const song = parseTune(bytes, name, subsong);
  expect(song.patterns).toHaveLength(1);
  const { channels, length } = song.patterns[0];
  expect(length).toBe(waits.length);
  const h = await NuadeHeadless.create(RATE);
  h.clearFiles();
  if (main) h.addFile('silmarils', main);
  h.open(bytes, name, 'silmarils');
  if (!h.start(subsong)) throw new Error(`nuade refused ${name}`);
  const held = channels.map(() => ({ note: -1, instrument: -1 }));
  const mismatches: string[] = [];
  let frame = 0, tick = 0, notes = 0;
  for (let row = 0; row < length; row++) {
    channels.forEach((c, ch) => {
      const cell = c.rows[row];
      if (!cell.note) return;
      held[ch] = { note: soundedGridNote(song.uadePatternLayout, cell.note, 0, row, ch) - 1, instrument: cell.instrument - 1 };
      notes++;
    });
    const ticks = Math.max(1, Math.ceil(waits[row] * 256 / rate));
    expect(song.uadePatternLayout!.rowTicks?.[0][row], `ticks of row ${row}`).toBe(ticks);
    for (let t = 0; t < ticks; t++, tick++) {
      const middle = Math.round((tick + 0.5) * TICK_FRAMES);
      if (h.render(middle - frame).stereo.length === 0) throw new Error('nuade rendered no frames');
      frame = middle;
      const s = h.snapshot(frame)!;
      held.forEach((want, ch) => {
        const v = s.voices[ch];
        // Between notes the player already reports a slot selected for a later note.
        if (v.note !== want.note || (channels[ch].rows[row].note && v.instrument !== want.instrument)) mismatches.push(`${row}.${t} ch${ch} grid ${want.note}/${want.instrument} player ${v.note}/${v.instrument}`);
      });
    }
  }
  h.close();
  h.clearFiles();
  console.log(`TICKEXACT silmarils ${name} subsong ${subsong}: ticks=${tick} notes=${notes} mismatches=${mismatches.length}`);
  return { song, notes, mismatches: mismatches.slice(0, 10) };
}

describe('Silmarils grid matches the nuade replayer per tick', () => {
  const boston = () => ({ bytes: songFile('silmarils/bostonbombclub.mok'), name: 'bostonbombclub.mok', subsong: 0, block: 0x5dbc });

  // rate = (tempo << 3) - 7; tempo 32
  it('bostonbombclub.mok', async () => {
    const r = await compare({ ...boston(), rate: 249 });
    expect(r.mismatches).toEqual([]);
    expect(r.notes).toBe(61);
  });

  // tempo 32: the script's music statement passes 0x7F, then 0x20, and choose_music (sil_script.c) takes the second as the tempo
  it.each([[0, 0xee, 1175], [1, 0x1bc2, 699]])('silmarils_smallest.mok subsong %i, with a stand-in main file', async (subsong, block, notes) => {
    const r = await compare({ bytes: songFile('silmarils/silmarils_smallest.mok'), name: 'silmarils_smallest.mok', subsong, block, rate: 249, main: standInMainFile(32) });
    expect(r.mismatches).toEqual([]);
    expect(r.notes).toBe(notes);
    // The samples are in the main file: the instruments the notes name exist, and stay empty.
    expect(r.song.instruments.some((i) => i.synthType === 'Sampler')).toBe(false);
    const ids = new Set(r.song.instruments.map((i) => i.id));
    expect(r.song.patterns.every((p) => p.channels.every((c) => c.rows.every((x) => !x.note || ids.has(x.instrument))))).toBe(true);
  });

  it("a slot's note base is a play-time transpose, the cell keeps the typed note", async () => {
    const song = boston();
    const bytes = song.bytes.slice();
    const at = Buffer.from(bytes).indexOf(Buffer.from([0xcd, 0, 0, 0, 0, 0, 0]));
    expect(at).toBeGreaterThan(0);
    bytes[at + 6] = 0xf4; // slot 0: note base -12
    // A note base in any slot takes the 7 off the rate away.
    const r = await compare({ ...song, bytes, rate: 256 });
    expect(r.mismatches).toEqual([]);
    expect(r.song.uadePatternLayout!.playTranspose!(0, 0, 0)).toBe(-12);
    const typed = parseSilmarilsFile(song.bytes.slice().buffer, song.name).patterns[0];
    expect(r.song.patterns[0].channels.map((c) => c.rows.map((x) => x.note))).toEqual(typed.channels.map((c) => c.rows.map((x) => x.note)));
  });

  it('the playhead stays on the row heard, over the loop too, and the pattern scrolls at the speed of the notes', async () => {
    const { bytes, name, block } = boston();
    const r = await followed(bytes, name, rowWaits(bytes, block), 249);
    expect(r.wrong).toEqual([]);
    // 25 ticks: about 8.6 rows a second (it was drawn at 6 ticks, 36 rows a second).
    expect(r.rowMs).toBeCloseTo(1000 * 25 * TICK_FRAMES / RATE, -1);
    expect(r.sounding).toBeGreaterThan(1000);
    // The rows without notes are the rest at the end of the tune: the player is silent there once the last samples have run out.
    expect(r.soundingWithoutNotes).toBe(0);
  });

  it('the playhead stays on the row heard in a song with its samples in a main file', async () => {
    const bytes = songFile('silmarils/silmarils_smallest.mok');
    const r = await followed(bytes, 'silmarils_smallest.mok', rowWaits(bytes, 0xee), 249, standInMainFile(32));
    expect(r.wrong).toEqual([]);
  });

  it('a note put on a row of the rest keeps every row its length', async () => {
    const { bytes, name } = boston();
    const layout = parseSilmarilsFile(bytes.slice().buffer, name).uadePatternLayout!;
    const cell = { ...parseSilmarilsFile(bytes.slice().buffer, name).patterns[0].channels[0].rows[0] };
    const grown = parseSilmarilsFile(layout.insertNote!(bytes, 0, 40, 0, cell)!.slice().buffer as ArrayBuffer, name);
    expect(grown.patterns[0].channels[0].rows[40].note).toBe(cell.note);
    expect(grown.uadePatternLayout!.rowTicks).toEqual(layout.rowTicks);
  });

  /** The subsongs the player itself starts: it refuses the first number past its range. */
  async function playerSubsongs(bytes: Uint8Array, name: string, main?: Uint8Array): Promise<number> {
    const h = await NuadeHeadless.create(RATE);
    h.clearFiles();
    if (main) h.addFile('silmarils', main);
    h.open(bytes, name, 'silmarils');
    let n = 0;
    while (n < 16 && h.start(n)) n++;
    h.close();
    h.clearFiles();
    return n;
  }

  it('offers as many subsongs as the player starts', async () => {
    const smallest = songFile('silmarils/silmarils_smallest.mok');
    expect(silmarilsSubsongCount(boston().bytes)).toBe(1);
    expect(await playerSubsongs(boston().bytes, 'bostonbombclub.mok')).toBe(1);
    expect(silmarilsSubsongCount(smallest)).toBe(2);
    expect(await playerSubsongs(smallest, 'silmarils_smallest.mok', standInMainFile(32))).toBe(2);
  });

  /**
   * silmarils_smallest.mok with its second music block moved to end at 0x3E7A without the 0x00 of its end command, as the last
   * block of lefetichemaya.mok does: the player writes that byte itself (sil_patch_find: 0x9BFF020A at 0x3E78).
   */
  function cutEnd(): { bytes: Uint8Array; block: number; patched: Uint8Array } {
    const src = songFile('silmarils/silmarils_smallest.mok');
    const from = 0x1bc2, entry = 0xea;
    let size = src.length - from;
    while (src[from + size - 1] === 0) size--; // now ends in the 0xFF of the end command
    const block = 0x3e7a - size;
    const bytes = new Uint8Array(0x3e80);
    bytes.set(src.subarray(0, from));
    bytes.set(src.subarray(from, from + size), block);
    const v = new DataView(bytes.buffer);
    v.setUint32(entry, block - entry);
    v.setUint32(block + 2, size);
    v.setUint32(0x3e78, 0x9bff020a);
    const patched = bytes.slice();
    patched[0x3e7a] = 0;
    return { bytes, block, patched };
  }

  it('draws a subsong whose stream lost the last byte of its end command, and takes a note in it', async () => {
    const { bytes, block, patched } = cutEnd();
    const name = 'silmarils_smallest.mok';
    const main = standInMainFile(32);
    expect(silmarilsSubsongCount(bytes)).toBe(2);
    const r = await compareCut(bytes, patched, name, block, 249, main);
    expect(r.mismatches).toEqual([]);
    expect(r.notes).toBe(699);
    await editedTunePlays(bytes, name, 1, 249, main);
  });

  /** As compare, for subsong 1; the expected waits come from the bytes with the player's own end byte in them. */
  const compareCut = (bytes: Uint8Array, patched: Uint8Array, name: string, block: number, rate: number, main?: Uint8Array) =>
    compare({ bytes, name, subsong: 1, block, rate, main, waits: rowWaits(patched, block) });

  /** A note on an empty row of one subsong: the player plays it, and the other subsong keeps its grid. */
  async function editedTunePlays(bytes: Uint8Array, name: string, subsong: number, rate: number, main?: Uint8Array) {
    const song = parseTune(bytes, name, subsong);
    const other = parseTune(bytes, name, 1 - subsong).patterns[0].channels.map((c) => c.rows);
    const rows = song.patterns[0].channels[0].rows;
    const row = rows.findIndex((x, i) => i > 8 && !x.note);
    const cell = { ...rows.find((x) => x.note)! };
    const grown = song.uadePatternLayout!.insertNote!(bytes, 0, row, 0, cell)!;
    expect(parseTune(grown, name, subsong).patterns[0].channels[0].rows[row].note).toBe(cell.note);
    expect(parseTune(grown, name, 1 - subsong).patterns[0].channels.map((c) => c.rows)).toEqual(other);
    const r = await compare({ bytes: grown, name, subsong, block: bytes.length + (bytes.length & 1), rate, main });
    expect(r.mismatches).toEqual([]);
  }

  it.each([0, 1])('a note put in subsong %i of silmarils_smallest.mok plays, and the other subsong stays as it was', async (subsong) => {
    await editedTunePlays(songFile('silmarils/silmarils_smallest.mok'), 'silmarils_smallest.mok', subsong, 249, standInMainFile(32));
  });

  // Not in the repository (the Modland cache is git-ignored): the case above holds its cut-off end where the file is absent.
  const MAYA = resolve(process.cwd(), 'server/data/modland-cache/files/pub__modules__Silmarils__Bruno Blanchet__lefetichemaya.mok');
  /** Tempo 100 and 80, (tempo << 3) - 7. */
  const MAYA_RATES = [793, 633];
  it.skipIf(!existsSync(MAYA))('lefetichemaya.mok: both subsongs, each with its own samples', async () => {
    const bytes = new Uint8Array(readFileSync(MAYA));
    const name = 'lefetichemaya.mok';
    expect(silmarilsSubsongCount(bytes)).toBe(2);
    expect(await playerSubsongs(bytes, name)).toBe(2);
    const patched = bytes.slice();
    patched[0x3e7a] = 0;
    const first = await compare({ bytes, name, subsong: 0, block: 0x1ae, rate: MAYA_RATES[0] });
    expect(first.mismatches).toEqual([]);
    expect(first.notes).toBe(428);
    const second = await compareCut(bytes, patched, name, 0x386c, MAYA_RATES[1]);
    expect(second.mismatches).toEqual([]);
    expect(second.notes).toBe(315);
    expect(second.song.instruments[0].sample).not.toEqual(first.song.instruments[0].sample);
    await editedTunePlays(bytes, name, 0, MAYA_RATES[0]);
    await editedTunePlays(bytes, name, 1, MAYA_RATES[1]);
  });
});

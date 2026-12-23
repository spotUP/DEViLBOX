/**
 * MCMD: the grid is what the player plays. Every local module runs headless in the real player (nuade, id 'mcmd') for a
 * whole pass and past the loop. On every tick the track row, and per voice the note, the instrument and both transposes
 * the player holds are what the grid cell and the layout's play-time transposes say.
 *
 * The last grid position is the track entry the player takes from its own code at the song end (mcmd.c k_song_end_row:
 * pattern 2F, transposes 8 and 41). It ends early at an end mark, and the song goes on at the row after the loop row.
 */
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { NuadeHeadless } from '@/engine/nuade/nuadeHeadless';
import { parseMcmdFile } from '../MCMDParser';

const DIR = 'public/data/songs/mcmd/';
const SONGS = ['ep-trmonsterbusiness.mcmd', '- unknown/endless piracy crack intro.mcmd', 'Zymox/ep-bbsintro91.mcmd', 'Zymox/ep-crenchantedland.mcmd'];
/** McmdPlayer / McmdVoice (third-party/nuade/include/nuade/players/mcmd.h) in wasm32. */
const AT = { size: 520, counter: 48, voices: 56, voiceSize: 116, trackOffset: 12, patternPos: 20, note: 22, instrumentTranspose: 25, noteTranspose: 26, lastInstrument: 84 };
const TRACK_ROW_SIZE = 12;
/** MCMD_TICK_LENGTH / MCMD_TIMEBASE_HZ in frames at 48 kHz. */
const FRAMES_PER_TICK = (48000 * 14187) / 709379;

async function compare(name: string): Promise<{ wrong: string[]; notes: number; transposed: number; ticks: number }> {
  const bytes = new Uint8Array(readFileSync(DIR + name));
  const song = parseMcmdFile(bytes.slice().buffer, name);
  const layout = song.uadePatternLayout!;
  const nu = await NuadeHeadless.create(48000);
  nu.clearFiles();
  nu.open(bytes, name, 'mcmd');
  expect(nu.start(0)).toBe(true);
  expect(nu.m._nw_state_size()).toBeGreaterThanOrEqual(AT.size);
  expect(nu.m._nw_state_size()).toBeLessThan(AT.size + 16);
  const buf = nu.m._malloc(AT.size);
  const speed = song.initialSpeed;
  const songEnd = song.patterns.length - 1;
  // A pass, then the two positions after the loop: there only the position is compared.
  const after = song.restartPosition < songEnd ? [song.restartPosition, song.restartPosition + 1] : [songEnd, songEnd];
  const played = [...song.patterns.keys(), ...after].flatMap((p) => song.patterns[p]!.channels[0]!.rows.map((_, r) => ({ p, r })));
  const pass = song.patterns.reduce((sum, p) => sum + p.length, 0) * speed;
  const ticks = played.length * speed;
  const head = new DataView(bytes.buffer, bytes.byteOffset);
  const songEndBytes = 0x12 + 64 * (head.getUint16(4) + head.getUint16(6)) + 0x2F * head.getUint16(12);
  const wrong: string[] = [];
  const held = Array.from({ length: 4 }, () => ({ note: -1, instrument: -1 }));
  let frames = 0, notes = 0, transposed = 0;
  for (let tick = 0; tick < ticks; tick++) {
    const until = Math.round((tick + 0.5) * FRAMES_PER_TICK);
    while (frames < until) frames += nu.render(until - frames, true).frames;
    nu.m._nw_state_read(0, AT.size, buf);
    const s = new DataView(nu.m.HEAPU8.slice(buf, buf + AT.size).buffer);
    const { p, r } = played[Math.floor(tick / speed)]!;
    const check = (what: string, player: number, grid: number): void => {
      if (player !== grid) wrong.push(`tick ${tick} position ${p} row ${r} ${what}: player ${player}, grid ${grid}`);
    };
    check('counter', s.getUint16(AT.counter, true), speed - (tick % speed));
    for (let ch = 0; ch < 4; ch++) {
      const v = AT.voices + ch * AT.voiceSize;
      check(`voice ${ch} track row`, s.getUint16(v + AT.trackOffset, true) / TRACK_ROW_SIZE - 1, p === songEnd ? song.restartPosition - 1 : p);
      check(`voice ${ch} pattern row`, s.getUint16(v + AT.patternPos, true) / 2 - 1, r);
      if (tick >= pass) continue;
      const cell = song.patterns[p]!.channels[ch]!.rows[r]!;
      const noteTranspose = layout.playTranspose?.(p, r, ch) ?? 0;
      // The note number the cell's name stands for: a wave is named by its pitch, mcmdPitch.test.ts.
      const at = layout.getCellFileOffset!(p, r, ch), row = at < 0 ? [0, 0] : [bytes[at]!, bytes[at + 1]!];
      const number = cell.note === 0 ? 0 : layout.encodeCell(cell, new Uint8Array([row[0]! & 0x80, row[1]!]), ch, p, r)[0]! & 0x7F;
      const instrumentTranspose = layout.playInstrumentTranspose?.(p, r, ch) ?? 0;
      if (tick % speed === 0 && p === songEnd) {
        // Bytes behind the pattern table can hold a note number the grid has no name for: the player holds the stored number.
        const stored = bytes[songEndBytes + 2 * r] ?? 0, index = stored & 0x7F;
        check(`voice ${ch} cell`, index > 1 && index < 96 ? index : 0, number);
        if (index > 0) held[ch]!.note = index;
        if (index > 0 && !(stored & 0x80)) held[ch]!.instrument = ((bytes[songEndBytes + 2 * r + 1] ?? 0) & 0x3F) + instrumentTranspose;
        if (cell.note !== 0) check(`voice ${ch} cell instrument`, held[ch]!.instrument, cell.instrument - 1 + instrumentTranspose);
      } else if (tick % speed === 0 && cell.note !== 0) {
        held[ch] = { note: number, instrument: cell.instrument - 1 + instrumentTranspose };
        notes++;
        if (noteTranspose || instrumentTranspose) transposed++;
      }
      check(`voice ${ch} note transpose`, s.getInt8(v + AT.noteTranspose), noteTranspose);
      check(`voice ${ch} instrument transpose`, s.getUint8(v + AT.instrumentTranspose), instrumentTranspose);
      if (held[ch]!.note < 0) continue;
      check(`voice ${ch} note`, s.getUint8(v + AT.note), held[ch]!.note);
      check(`voice ${ch} instrument`, s.getInt32(v + AT.lastInstrument, true), held[ch]!.instrument);
    }
  }
  nu.m._free(buf);
  nu.close();
  nu.clearFiles();
  return { wrong, notes, transposed, ticks };
}

describe('MCMD: the pattern grid is what the player plays', () => {
  it.each(SONGS)('%s: every tick of a pass, and the position after the loop', async (name) => {
    const r = await compare(name);
    console.log(`[mcmd] ${name}: ${r.ticks} ticks, ${r.notes} notes, ${r.transposed} transposed, ${r.wrong.length} wrong`);
    expect(r.wrong.slice(0, 8)).toEqual([]);
    expect(r.transposed).toBeGreaterThan(10);
  }, 180000);
});

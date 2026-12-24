/**
 * SynthPack: the grid is what the player plays. The song (one known: Centerbase soft) runs headless in the real player
 * (nuade, id 'synthpack') through its whole order list and once round its loop: on every row a voice takes an event
 * exactly where the grid has a cell, from that cell's bytes, and the note, instrument, volume and effect are the cell's.
 */
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { NuadeHeadless } from '@/engine/nuade/nuadeHeadless';
import { NOTE_OFF_VALUE } from '@/lib/tracker/noteValue';
import { parseSynthPackFile } from '../SynthPackParser';

const DIR = join(process.cwd(), 'public/data/songs/synth-pack');
const NAME = 'centerbase soft.osp';
/** SpPlayer / SpLongState / SpLongVoice (third-party/nuade/include/nuade/players/synthpack.h) in wasm32. */
const LONGS = 436;
const AT = { position: LONGS + 12, row: LONGS + 16, tick: LONGS + 28, speed: LONGS + 32, voices: LONGS + 40, voiceSize: 68 };
const VOICE = { released: 0, instrument: 1, arpParam: 2, arpNote: 4, volume: 10, effect: 36, events: 64 };

describe('SynthPack: the pattern grid is what the player plays', () => {
  it(NAME, async () => {
    const bytes = new Uint8Array(readFileSync(join(DIR, NAME)));
    const set = new Uint8Array(readFileSync(join(DIR, 'smp.set')));
    const song = parseSynthPackFile(bytes.slice().buffer, NAME, set.slice().buffer);
    const layout = song.uadePatternLayout!;
    const once = song.songPositions.flatMap((p) => song.patterns[p].channels[0].rows.map((_, r) => [p, r]));
    const loop = song.songPositions.slice(song.restartPosition).flatMap((p) => song.patterns[p].channels[0].rows.map((_, r) => [p, r]));
    const rows = [...once, ...loop];

    const nu = await NuadeHeadless.create(48000);
    nu.addFile('smp.set', set);
    nu.open(bytes, NAME, 'synthpack');
    expect(nu.start(0)).not.toBe(false);
    const size = nu.m._nw_state_size();
    const buf = nu.m._malloc(size);
    const read = () => { nu.m._nw_state_read(0, size, buf); return new DataView(nu.m.HEAPU8.slice(buf, buf + size).buffer); };
    const tickOf = (s: DataView) => [AT.position, AT.row, AT.tick].map((a) => s.getInt32(a, true)).join();
    const wrong: string[] = [];
    const starts: number[] = [];
    let before = read(), done = 0, ticks = 0, events = 0, notes = 0, transposed = 0;
    while (done < rows.length) {
      if (!nu.render(240, false).frames) break;
      const s = read();
      if (tickOf(s) === tickOf(before)) continue;
      ticks++;
      const rowPlayed = s.getInt32(AT.row, true) !== before.getInt32(AT.row, true) || s.getInt32(AT.position, true) !== before.getInt32(AT.position, true);
      if (rowPlayed) {
        const [p, r] = rows[done];
        starts.push(ticks);
        if (before.getInt32(AT.row, true) !== r) wrong.push(`row ${done}: player row ${before.getInt32(AT.row, true)}, grid ${r}`);
        if (s.getInt32(AT.speed, true) !== song.initialSpeed) wrong.push(`row ${done}: speed ${s.getInt32(AT.speed, true)}`);
        for (let c = 0; c < 4; c++) {
          const column = [0, 1, 3, 2][c]; // SpLongState holds columns; a grid channel is a Paula channel (sp_long_slot_channel)
          const o = AT.voices + column * AT.voiceSize;
          const cell = song.patterns[p].channels[c].rows[r];
          const off = layout.getCellFileOffset!(p, r, c);
          const at = `row ${done} (pattern ${p} row ${r}) voice ${c}`;
          const masked = !(bytes[0x0c + 4 * before.getInt32(AT.position, true) + 3] & (1 << column));
          if (masked) { if (off >= 0) wrong.push(`${at}: masked, cell ${off}`); continue; }
          const next = s.getUint32(o + VOICE.events, true);
          if (off < 0) {
            // No event is taken: the pointer stays, or at row 0 it is set to the head of the list.
            if (r > 0 && next !== before.getUint32(o + VOICE.events, true)) wrong.push(`${at}: the player takes an event, no cell`);
            if (cell.note || cell.instrument || cell.effTyp || cell.eff) wrong.push(`${at}: cell without bytes`);
            continue;
          }
          events++;
          if (next !== off + 6) { wrong.push(`${at}: next event ${next}, cell ${off}`); continue; }
          const released = s.getUint8(o + VOICE.released) === 1;
          if (released !== (cell.note === NOTE_OFF_VALUE)) wrong.push(`${at}: released ${released}, cell ${cell.note}`);
          if (released) continue;
          notes++;
          const shift = layout.playTranspose!(p, r, c);
          if (shift) transposed++;
          // Period index 24 (856) is C-1, grid note 13.
          const played = [s.getUint16(o + VOICE.arpNote, true) - 11, s.getUint8(o + VOICE.instrument) + 1, s.getUint16(o + VOICE.volume, true) + 0x10, s.getUint8(o + VOICE.effect), s.getUint8(o + VOICE.arpParam)];
          const shown = [cell.note + shift, cell.instrument + layout.playInstrumentTranspose!(p, r, c), cell.volume, cell.effTyp, cell.eff];
          if (played.join() !== shown.join()) wrong.push(`${at}: plays ${played}, cell ${shown}`);
        }
        done++;
      }
      before = s;
    }
    nu.m._free(buf);
    nu.close();
    const lengths = new Set(starts.slice(1).map((t, i) => t - starts[i]));
    console.log(`${NAME}: ${done} rows, ${ticks} ticks, ${events} events, ${notes} notes, ${transposed} transposed, ${wrong.length} wrong`);
    expect({ count: wrong.length, first: wrong.slice(0, 8) }).toEqual({ count: 0, first: [] });
    expect(done).toBe(rows.length);
    expect([...lengths]).toEqual([song.initialSpeed]);
    expect(song.restartPosition).toBe(2);
    expect(notes).toBeGreaterThan(100);
    expect(transposed).toBeGreaterThan(0);
  }, 120000);
});

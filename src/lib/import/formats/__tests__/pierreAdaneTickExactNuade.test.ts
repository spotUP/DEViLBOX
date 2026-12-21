/**
 * Pierre Adane Packer: the grid is what the player plays. Each song runs headless in the real player (nuade, id
 * 'pierreadane') through its whole track list: on every row a voice reads an entry exactly where the grid has a cell,
 * from that cell's bytes, and the period, instrument and effect it reads are the cell's.
 */
import { describe, it, expect } from 'vitest';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { NuadeHeadless } from '@/engine/nuade/nuadeHeadless';
import { periodToGridNote } from '@/lib/amiga/periodNotes';
import { parsePierreAdaneFile } from '../PierreAdaneParser';

const DIR = join(process.cwd(), 'public/data/songs/pierre-adane-packer/Pierre-Eric Loriaux');
const SONGS = ['Ivanhoe', 'Pang'].flatMap((d) => readdirSync(join(DIR, d)).filter((f) => f.endsWith('.pap')).map((f) => [d, f]));
/** PaPlayer / PaVoice (third-party/nuade/include/nuade/players/pierreadane.h) in wasm32. */
const AT = { listPosition: 84, tick: 88, speed: 90, voices: 96, voiceSize: 64 };
const VOICE = { period: 0, instrument: 2, effect: 4, param: 8, rowsLeft: 26, track: 30, startDma: 33 };

describe('Pierre Adane Packer: the pattern grid is what the player plays', () => {
  it('has songs', () => expect(SONGS.length).toBeGreaterThan(10));

  it.each(SONGS)('%s/%s', async (dir, name) => {
    const bytes = new Uint8Array(readFileSync(join(DIR, dir, name)));
    const song = parsePierreAdaneFile(bytes.slice().buffer, name);
    const layout = song.uadePatternLayout!;
    const rows = song.patterns.length * layout.rowsPerPattern;

    const nu = await NuadeHeadless.create(48000);
    nu.addFile('smp.set', new Uint8Array(readFileSync(join(DIR, dir, 'smp.set'))));
    nu.open(bytes, name, 'pierreadane');
    expect(nu.start(0)).not.toBe(false);
    const size = nu.m._nw_state_size();
    const buf = nu.m._malloc(size);
    const read = () => { nu.m._nw_state_read(0, size, buf); return new DataView(nu.m.HEAPU8.slice(buf, buf + size).buffer); };
    const wrong: string[] = [];
    let before = read(), row = -1, notes = 0;
    expect(song.initialSpeed).toBe(before.getUint16(AT.speed, true));
    while (row < rows - 1) {
      if (!nu.render(240, false).frames) break;
      const s = read();
      if (s.getUint16(AT.tick, true) === before.getUint16(AT.tick, true)) continue;
      if (s.getUint16(AT.tick, true) === 0) {
        row++;
        const p = Math.floor(row / layout.rowsPerPattern), r = row % layout.rowsPerPattern;
        for (let c = 0; c < 4; c++) {
          const o = AT.voices + c * AT.voiceSize;
          const cell = song.patterns[p].channels[c].rows[r];
          const off = layout.getCellFileOffset!(p, r, c);
          // The player takes the next entry when the rows of the last one are used up.
          const reads = before.getInt16(o + VOICE.rowsLeft, true) <= 0;
          const at = `row ${row} voice ${c}`;
          if (reads !== off >= 0) { wrong.push(`${at}: reads ${reads}, cell ${off}`); continue; }
          const track = before.getUint16(o + VOICE.track, true);
          if (reads && off !== track + (bytes[track] === 0xff ? 2 : 0)) wrong.push(`${at}: byte ${track}, cell ${off}`);
          const period = s.getUint16(o + VOICE.period, true);
          if ((s.getUint8(o + VOICE.startDma) === 1) !== cell.note > 0) wrong.push(`${at}: period ${period}, cell ${cell.note}`);
          if (period) notes++;
          const played = [periodToGridNote(period), s.getUint8(o + VOICE.instrument), s.getUint32(o + VOICE.effect, true), s.getUint8(o + VOICE.param)];
          const shown = [cell.note, cell.instrument, cell.effTyp, cell.eff];
          if (played.join() !== shown.join()) wrong.push(`${at}: plays ${played}, cell ${shown}`);
        }
      }
      before = s;
    }
    nu.m._free(buf);
    nu.close();
    console.log(`${name}: ${rows} rows, ${notes} notes, ${wrong.length} wrong`);
    expect({ count: wrong.length, first: wrong.slice(0, 8) }).toEqual({ count: 0, first: [] });
    expect(row + 1).toBe(rows);
    // The player started its track lists over with the last row of the grid.
    expect(before.getUint16(AT.listPosition, true)).toBe(2);
    expect(notes).toBeGreaterThan(0);
  }, 120000);
});

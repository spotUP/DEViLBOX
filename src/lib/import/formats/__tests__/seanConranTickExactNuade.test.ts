/**
 * Sean Conran: the grid is what the player plays. The one song on disk (Count Duckula) runs headless in the real player
 * (nuade, id 'seanconran') through the whole grid and once more from its loop row. On every tick, each voice reads a
 * note command exactly where the grid has a note, from the byte the grid names; the note is the period the player's
 * table gives for its bias and shift, the instrument is the player's, and a note off is where the player stops the DMA.
 */
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { NuadeHeadless } from '@/engine/nuade/nuadeHeadless';
import { scrLayout } from '@/engine/nuade/nuadeScrLayout';
import { periodToNote } from '@/lib/amiga/periodNotes';
import { NOTE_OFF_VALUE } from '@/lib/tracker/noteValue';
import { buildScrGrid, scrCommandBytes, scrCommandLetter } from '../seanConranGrid';
import { parseSeanConranFile } from '../SeanConranParser';

const NAME = 'count_duckula.scr';
const FILE = join(process.cwd(), 'public/data/songs/sean-conran', NAME);
/** ScrPlayer / ScrVoice (third-party/nuade/include/nuade/players/seanconran.h) in wasm32. */
const VOICES = 4, VOICE_SIZE = 100;
const VOICE = { commandsAt: 0, length: 8, bias: 46, shiftCount: 47, shiftLeft: 48, instrument: 60, halted: 68, dma: 81 };

describe('Sean Conran: the pattern grid is what the player plays', () => {
  it(NAME, async () => {
    const bytes = new Uint8Array(readFileSync(FILE));
    const layout = (await scrLayout(bytes))!;
    const grid = buildScrGrid(bytes, layout, 0);
    const song = await parseSeanConranFile(bytes.slice().buffer, NAME);

    // the command that ends at each file offset, from the decoded streams
    const endsWith = new Map<string, string>();
    for (let voice = 0; voice < 4; voice++) {
      grid.filePatternAddrs.forEach((addr, i) => {
        for (let at = addr; at < addr + grid.filePatternSizes[i];) {
          const letter = scrCommandLetter(layout, voice, bytes[at]);
          at += scrCommandBytes(letter);
          endsWith.set(`${voice}:${at}`, letter);
        }
      });
    }
    const loopLength = grid.ticks - grid.loopTick;
    const wanted = grid.ticks + loopLength;

    const nu = await NuadeHeadless.create(48000);
    nu.open(bytes, NAME, 'seanconran');
    expect(nu.start(0)).not.toBe(false);
    const size = nu.m._nw_state_size();
    const buf = nu.m._malloc(size);
    const read = () => { nu.m._nw_state_read(0, size, buf); return new DataView(nu.m.HEAPU8.slice(buf, buf + size).buffer); };
    const at = (voice: number, field: number) => VOICES + voice * VOICE_SIZE + field;
    const clock = (s: DataView) => [0, 1, 2, 3].map((v) => `${s.getUint8(at(v, VOICE.length))}:${s.getUint32(at(v, VOICE.commandsAt), true)}`).join();

    const wrong: string[] = [];
    const gaps = new Set<number>();
    const octaves: Record<number, number> = {};
    const notesPerByte = new Map<number, Set<number>>();
    let before = read(), done = 0, notes = 0, offs = 0, silent = 0, gap = 0;
    while (done < wanted) {
      if (!nu.render(240, false).frames) break;
      const s = read();
      gap++;
      if (clock(s) === clock(before)) continue;
      if (done > 0) gaps.add(gap);
      gap = 0;
      const tick = done < grid.ticks ? done : grid.loopTick + (done - grid.ticks);
      for (let v = 0; v < 4; v++) {
        const where = `tick ${done} (${tick}) voice ${v}`;
        const cell = song.patterns[tick >> 6].channels[v].rows[tick & 63];
        if (s.getUint8(at(v, VOICE.halted))) wrong.push(`${where}: halted`);
        const left = (before.getUint8(at(v, VOICE.length)) - 1) & 0xff;
        const expired = layout.lengthEndsAtZero ? left === 0 : left >= 0x80;
        const pc = s.getUint32(at(v, VOICE.commandsAt), true);
        const letter = expired ? endsWith.get(`${v}:${pc}`) ?? '?' : '';
        const wasOn = before.getUint8(at(v, VOICE.dma)) === 1, isOn = s.getUint8(at(v, VOICE.dma)) === 1;
        if ('NOE'.includes(letter) && letter) {
          const bias = s.getUint8(at(v, VOICE.bias)), count = s.getUint8(at(v, VOICE.shiftCount));
          const index = layout.pitchIndexBytes ? bias : 2 * bias;
          const word = (bytes[index] << 8) | bytes[index + 1];
          const played = [periodToNote(s.getUint8(at(v, VOICE.shiftLeft)) ? (word << count) & 0xffff : word >> count), s.getInt32(at(v, VOICE.instrument), true) + 1];
          if (played.join() !== [cell.note, cell.instrument].join()) wrong.push(`${where}: ${letter} plays ${played}, cell ${cell.note},${cell.instrument}`);
          const byte = grid.biasAt[v][tick];
          if (letter !== 'E' && byte !== pc - 2) wrong.push(`${where}: bias byte ${pc - 2}, grid ${byte}`);
          if (byte >= 0 && bytes[byte] !== bias) wrong.push(`${where}: bias ${bias}, byte ${bytes[byte]}`);
          if (!isOn) silent++;
          notes++;
          octaves[Math.floor((cell.note - 1) / 12)] = (octaves[Math.floor((cell.note - 1) / 12)] ?? 0) + 1;
          notesPerByte.set(byte, (notesPerByte.get(byte) ?? new Set()).add(cell.note));
        } else if (expired && !'TX'.includes(letter)) {
          wrong.push(`${where}: the tick ends on command ${letter} at ${pc}`);
        } else if (wasOn && !isOn) {
          offs++;
          if (cell.note !== NOTE_OFF_VALUE) wrong.push(`${where}: the DMA stops, cell ${cell.note}`);
        } else if (cell.note || cell.instrument) {
          wrong.push(`${where}: no event, cell ${cell.note},${cell.instrument}`);
        }
      }
      done++;
      before = s;
    }
    nu.m._free(buf);
    nu.close();
    const shared = [...notesPerByte.values()].filter((n) => n.size > 1).length;
    console.log(`${NAME}: ${done} ticks, loop ${grid.loopTick}..${grid.ticks}, ${notes} notes, ${silent} without DMA, ${offs} offs, ${shared} bytes under more shifts, octaves ${JSON.stringify(octaves)}, renders per tick ${[...gaps]}, step ${layout.biasPerSemitone}, ${wrong.length} wrong`);
    expect({ count: wrong.length, first: wrong.slice(0, 8) }).toEqual({ count: 0, first: [] });
    expect(done).toBe(wanted);
    // 5 ms renders, 20 ms ticks: no tick is missed or counted twice
    expect([...gaps].every((g) => g >= 3 && g <= 5)).toBe(true);
    expect(song.restartPosition).toBe(grid.loopTick / 64);
    expect(layout.biasPerSemitone).toBe(16);
    expect(notes).toBeGreaterThan(100);
  }, 120000);
});

/**
 * Janko Mrsic-Flogel: the grid is what the player plays. The song runs headless in the real player (nuade, id
 * 'jankomrsicflogel') until it starts over: on every step each voice reads exactly the note byte of the grid cell on that
 * row, plays the cell's period, and takes no note where the cell is empty.
 */
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { NuadeHeadless } from '@/engine/nuade/nuadeHeadless';
import { periodToGridNote } from '@/lib/amiga/periodNotes';
import { parseJankoMrsicFlogelFile } from '../JankoMrsicFlogelParser';

const NAME = 'spacestation.jmf';
const RATE = 48000;
const HUNK = 0x20;
/** JmfPlayer (third-party/nuade/include/nuade/players/jankomrsicflogel.h) in wasm32: field offsets of the player state. */
const AT = { divider: 92, voices: 96, voiceSize: 44, period: 6, streamStart: 28, streamPos: 32, action: 40 };
const WAVE_B = 1, LAST_NOTE_ACTION = 2;
/** Protector's driver, which this song has, plays the second waveform at 16 times the table period (jmf_module.c). */
const WAVE_B_SHIFT = 4;

describe('Janko Mrsic-Flogel: the pattern grid is what the player plays', () => {
  it(NAME, async () => {
    const bytes = new Uint8Array(readFileSync(join(process.cwd(), 'public/data/songs/janko-mrsic-flogel', NAME)));
    const song = parseJankoMrsicFlogelFile(bytes.slice().buffer, NAME);
    const offsets = new Map(song.uadeVariableLayout!.noteBytes!.map((n) => [`${n.pattern}:${n.row}:${n.channel}`, n.offset]));

    const nu = await NuadeHeadless.create(RATE);
    nu.open(bytes, NAME, 'jankomrsicflogel');
    expect(nu.start(0)).not.toBe(false);
    const size = nu.m._nw_state_size();
    const buf = nu.m._malloc(size);
    const wrong: string[] = [];
    const pos = [0, 0, 0];
    let step = -1, last = 1, checked = 0, frame = 0, over = false;
    const at: number[] = [];
    while (!over && step < 20000) {
      const r = nu.render(240, true);
      frame += r.frames;
      if (!r.frames) break;
      nu.m._nw_state_read(0, size, buf);
      const s = new DataView(nu.m.HEAPU8.buffer, buf, size);
      const divider = s.getUint8(AT.divider);
      const voice = (v: number, field: number) => AT.voices + v * AT.voiceSize + field;
      if (step < 0) for (let v = 0; v < 3; v++) pos[v] ||= s.getUint32(voice(v, AT.streamStart), true);
      // The song start and the start-over leave 1; a step sets the divider back up.
      over = step >= 0 && divider === 1 && [0, 1, 2].every((v) => s.getUint32(voice(v, AT.streamPos), true) === s.getUint32(voice(v, AT.streamStart), true));
      const stepped = divider > last;
      last = divider;
      if (!stepped || over) continue;
      at.push(frame);
      step++;
      const p = Math.floor(step / 64), row = step % 64;
      for (let v = 0; v < 3; v++) {
        const now = s.getUint32(voice(v, AT.streamPos), true), action = s.getInt32(voice(v, AT.action), true);
        const played = now !== pos[v] && action <= LAST_NOTE_ACTION;
        pos[v] = now;
        const cell = song.patterns[song.songPositions[p]!]?.channels[v]!.rows[row]!;
        if (!cell) { wrong.push(`step ${step}: no grid row`); continue; }
        if (played !== (cell.note !== 0)) { wrong.push(`step ${step} voice ${v}: played ${played}, cell ${cell.note}`); continue; }
        if (!played) continue;
        checked++;
        if (offsets.get(`${p}:${row}:${v}`) !== HUNK + now - 1) wrong.push(`step ${step} voice ${v}: byte ${HUNK + now - 1}, grid ${offsets.get(`${p}:${row}:${v}`)}`);
        const period = s.getUint16(voice(v, AT.period), true) >> (action === WAVE_B ? WAVE_B_SHIFT : 0);
        if (periodToGridNote(period) !== cell.note) wrong.push(`step ${step} voice ${v}: period ${period} is note ${periodToGridNote(period)}, grid ${cell.note}`);
        if (action < LAST_NOTE_ACTION && cell.instrument !== action + 1) wrong.push(`step ${step} voice ${v}: waveform ${action + 1}, cell ${cell.instrument}`);
      }
    }
    nu.m._free(buf);
    nu.close();
    const rows = song.songPositions.reduce((n, p) => n + song.patterns[p]!.length, 0);
    expect(wrong.slice(0, 8)).toEqual([]);
    expect(over).toBe(true);
    expect(rows).toBe(step + 1); // the grid is as long as the song
    expect(checked).toBe(offsets.size); // no note cell lies behind the point where the song starts over
    const gaps = at.slice(1).map((f, i) => f - at[i]!);
    const tick = (RATE * 14187) / 709379;
    expect(gaps.filter((g) => Math.abs(g - song.initialSpeed * tick) > 480).slice(0, 5)).toEqual([]);
  }, 120000);
});

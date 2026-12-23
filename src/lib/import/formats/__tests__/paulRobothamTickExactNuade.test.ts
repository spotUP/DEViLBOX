/**
 * Paul Robotham (.dat): the grid is what the player plays. The song runs headless in the real player (nuade, id
 * 'paulrobotham') for two passes. On every tick a voice reads a note or a tie the grid has an event from the same stored
 * byte, with the note of the period the player goes to and the player's instrument; on every other tick it has none.
 * Volume, tempo, vibrato, portamento and legato are followed from the effect columns. The edited module is played too.
 */
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { NuadeHeadless } from '@/engine/nuade/nuadeHeadless';
import { periodToNote } from '@/lib/amiga/periodNotes';
import { NOTE_OFF_VALUE } from '@/lib/tracker/noteValue';
import { exportPaulRobotham } from '@/lib/export/PaulRobothamExporter';
import type { TrackerCell } from '@/types';
import { applyPRGridEdits, buildPRGrid, PR_EFFECT_SLOTS, PR_FIRST_TICK, PR_ROWS_PER_PATTERN as R, type PRNotePlacement } from '../paulRobothamGrid';
import { parsePaulRobothamFile } from '../PaulRobothamParser';
import { PR_FX } from '../commandStreamEffectGlyphs';

const RATE = 48000;
/** PrPlayer (third-party/nuade/include/nuade/players/paulrobotham.h) in wasm32. */
const AT = {
  tempo: 24, voices: 36, voice: 248, stream: 0, duration: 4, instrument: 10, volume: 20, vibratoSpeed: 21, vibratoDivisor: 22,
  target: 26, portamentoStep: 28, tie: 45, ended: 46, legato: 47,
};
const DIR = join(process.cwd(), 'public/data/songs/paul-robotham');
const source = new Uint8Array(readFileSync(join(DIR, 'dawnpatrol-sad.dat')));
const samples = new Uint8Array(readFileSync(join(DIR, 'mdtest.ssd')));
const parse = (b: Uint8Array) => parsePaulRobothamFile(b.slice().buffer as ArrayBuffer, 'dawnpatrol-sad.dat',
  new Map([['mdtest.ssd', samples.slice().buffer as ArrayBuffer]]));

async function compare(bytes: Uint8Array): Promise<{ wrong: string[]; heard: Record<string, number>; restarts: number[]; rows: number }> {
  const grid = buildPRGrid(bytes, 'song')!;
  const byTick = new Map<number, PRNotePlacement>(grid.placements.map((p) => [p.tick * 4 + p.voice, p]));
  const nu = await NuadeHeadless.create(RATE);
  nu.clearFiles();
  nu.addFile('dawnpatrol-sad.SSD', samples);
  nu.open(bytes, 'dawnpatrol-sad.dat', 'paulrobotham');
  expect(nu.start(0)).not.toBe(false);
  const size = nu.m._nw_state_size();
  const buf = nu.m._malloc(size);
  const wrong: string[] = [], restarts: number[] = [];
  const heard = { notes: 0, ties: 0, secondPass: 0, effects: 0, ends: 0 };
  let fx: Array<Record<number, number>> = [{}, {}, {}, {}];
  let rendered = 0, before: DataView | null = null;
  for (let tick = 0; tick < PR_FIRST_TICK + grid.ticks * 2; tick++) {
    const until = Math.round(((tick + 0.5) * RATE * 14187) / 709379);
    nu.render(until - rendered, false);
    rendered = until;
    nu.m._nw_state_read(0, size, buf);
    const s = new DataView(nu.m.HEAPU8.slice(buf, buf + size).buffer);
    const row = (tick - PR_FIRST_TICK) % grid.ticks;
    // The tick voice 0 reads its last event the player rewinds every voice: only that tick's state is gone.
    const rewound = tick >= PR_FIRST_TICK && s.getUint32(AT.voices, true) === grid.filePatternAddrs[0];
    if (rewound && (!before || before.getUint32(AT.voices, true) !== grid.filePatternAddrs[0])) {
      restarts.push(tick - PR_FIRST_TICK);
      const last = byTick.get(row * 4);
      if (!last || last.offset + 2 !== grid.filePatternAddrs[1]! - 1) wrong.push(`tick ${tick}: the song starts over, the grid is at byte ${last?.offset}`);
      fx = [{}, {}, {}, {}];
      before = s;
      continue;
    }
    for (let v = 0; v < grid.voices; v++) {
      const o = AT.voices + v * AT.voice;
      const bad = (text: string) => wrong.push(`tick ${tick} voice ${v}: ${text}`);
      const pos = s.getUint32(o + AT.stream, true);
      const pl = tick < PR_FIRST_TICK ? undefined : byTick.get(row * 4 + v);
      const cell = tick < PR_FIRST_TICK ? undefined : grid.patterns[Math.floor(row / R)]!.channels[v]!.rows[row % R]!;
      const ended = !!before && s.getUint8(o + AT.ended) !== 0 && before.getUint8(o + AT.ended) === 0;
      if (ended) heard.ends++;
      const moved = !!before && pos !== before.getUint32(o + AT.stream, true) && !ended;
      if (!moved) {
        if (pl) bad(`event from byte ${pl.offset}, the player read nothing`);
        if (cell && !ended && (cell.note || PR_EFFECT_SLOTS.some(([t]) => cell[t]))) bad('a cell, the player read nothing');
        continue;
      }
      if (!pl || !cell) { bad(`the player read byte ${pos - 2}, no event`); continue; }
      if (pl.offset !== pos - 2) { bad(`byte ${pos - 2}, grid ${pl.offset}`); continue; }
      for (const [typ, val] of PR_EFFECT_SLOTS) if (cell[typ]) { fx[v]![cell[typ]!] = cell[val] ?? 0; heard.effects++; }
      const follows = (typ: number, now: number, of: (value: number) => number, name: string) => {
        if (typ in fx[v]! && of(fx[v]![typ]!) !== now) bad(`${name} ${now}, effect ${fx[v]![typ]}`);
      };
      follows(PR_FX.volume, s.getUint8(o + AT.volume), (x) => x, 'volume');
      follows(PR_FX.tempo, s.getUint16(AT.tempo, true), (x) => x << 4, 'tempo');
      follows(PR_FX.vibratoSpeed, s.getUint8(o + AT.vibratoSpeed), (x) => x, 'vibrato speed');
      follows(PR_FX.options, s.getUint8(o + AT.legato), (x) => x & 1, 'legato');
      if (fx[v]![PR_FX.vibratoDepth]) follows(PR_FX.vibratoDepth, s.getUint16(o + AT.vibratoDivisor, true), (x) => Math.floor(10000 / x), 'vibrato divisor');
      if (s.getUint8(o + AT.instrument) + 1 !== pl.instrument) bad(`instrument ${s.getUint8(o + AT.instrument) + 1}, grid ${pl.instrument}`);
      if (s.getUint8(o + AT.tie)) {
        if (cell.note || pl.note) bad(`a tie, cell ${cell.note}`);
        heard.ties++;
        continue;
      }
      heard.notes++;
      if (restarts.length) heard.secondPass++;
      const note = periodToNote(s.getUint16(o + AT.target, true));
      if (note !== cell.note) bad(`note ${note}, cell ${cell.note}`);
      if (cell.instrument !== pl.instrument) bad(`cell instrument ${cell.instrument}, grid ${pl.instrument}`);
    }
    before = s;
  }
  nu.m._free(buf);
  nu.close();
  nu.clearFiles();
  return { wrong, heard, restarts, rows: grid.ticks };
}

describe('Paul Robotham: the pattern grid is what the player plays', () => {
  it('dawnpatrol-sad: every tick of two passes', async () => {
    const r = await compare(source);
    console.log('[pr]', r.rows, 'rows', JSON.stringify(r.heard), 'restarts', r.restarts, 'wrong', r.wrong.length);
    expect(r.wrong.slice(0, 10)).toEqual([]);
    // the song starts over on the row the grid says; the first events come again on row 0
    expect(r.restarts).toEqual([r.rows - 11, r.rows * 2 - 11]);
    expect(r.heard.secondPass).toBeGreaterThan(50);
  }, 120_000);

  it('typed notes, instruments and parameters are exported, reload as typed, and the player plays them', async () => {
    const song = parse(source);
    const grid = buildPRGrid(source, 'song')!;
    const cellOf = (s: typeof song, voice: number, tick: number): TrackerCell => s.patterns[Math.floor(tick / R)]!.channels[voice]!.rows[tick % R]!;
    const plays = grid.placements.filter((p) => p.note && p.instOffset >= 0);
    const [first, second] = [plays[3]!, plays[plays.length >> 1]!];
    const tie = grid.placements.find((p) => !p.note);
    const volume = grid.effects.filter((f) => f.effTyp === PR_FX.volume)[1]!;
    cellOf(song, first.voice, first.tick).note = first.note + 3;
    if (tie) cellOf(song, tie.voice, tie.tick).note = 25;
    cellOf(song, volume.voice, volume.tick)[PR_EFFECT_SLOTS[volume.slot]![1]] = 21;
    // an instrument is stored once for the notes behind its command: they show it together
    const instrument = second.instrument === 1 ? 2 : 1;
    for (const p of plays) if (p.instOffset === second.instOffset) cellOf(song, p.voice, p.tick).instrument = instrument;
    const out = await exportPaulRobotham(song);
    expect(out.warnings).toEqual([]);
    const bytes = out.data;
    expect(bytes.reduce((n, b, i) => n + Number(b !== source[i]), 0)).toBe(tie ? 4 : 3);
    const back = parse(bytes);
    if (tie) cellOf(song, tie.voice, tie.tick).instrument = tie.instrument;
    if (tie && tie.instOffset === second.instOffset) cellOf(song, tie.voice, tie.tick).instrument = instrument;
    back.patterns.forEach((p, i) => p.channels.forEach((c, ch) => expect(c.rows).toEqual(song.patterns[i]!.channels[ch]!.rows)));
    expect((await compare(bytes)).wrong.slice(0, 10)).toEqual([]);
  }, 120_000);

  it('refuses what a stream has no byte for, with the cell in the text', () => {
    const grid = buildPRGrid(source, 'song')!;
    const note = grid.placements.find((p) => p.note && p.instOffset >= 0)!;
    const empty = Array.from({ length: 60 }, (_, i) => i).find((t) => !grid.placements.some((p) => p.voice === 0 && p.tick === t) && !grid.effects.some((f) => f.voice === 0 && f.tick === t))!;
    const tempo = grid.effects.find((f) => f.effTyp === PR_FX.tempo)!;
    const table = grid.effects.find((f) => f.effTyp === PR_FX.envelopeTable)!;
    const refusal = (at: { voice: number; tick: number }, over: Partial<TrackerCell>): string => {
      const edited = buildPRGrid(source, 'song')!.patterns;
      Object.assign(edited[Math.floor(at.tick / R)]!.channels[at.voice]!.rows[at.tick % R]!, over);
      const res = applyPRGridEdits(source, edited);
      expect(res.data).toEqual(source);
      expect(res.warnings.length).toBe(1);
      expect(res.warnings[0]).toMatch(new RegExp(`^Paul Robotham voice ${at.voice + 1}, pattern ${Math.floor(at.tick / R)}, row ${at.tick % R}: .*; it is not written$`));
      return res.warnings[0]!;
    };
    expect(refusal(note, { note: NOTE_OFF_VALUE })).toContain('no note off');
    expect(refusal(note, { note: 73 })).toContain('C#1 to B-5');
    expect(refusal(note, { instrument: 200 })).toContain('instruments');
    expect(refusal(note, { instrument: 0 })).toContain('cannot be removed');
    expect(refusal(note, { volume: 0x20 })).toContain('no note or command stored');
    expect(refusal({ voice: 0, tick: empty }, { note: 25, instrument: 1 })).toContain('no note or command stored');
    expect(refusal(tempo, { [PR_EFFECT_SLOTS[tempo.slot]![1]]: 100 })).toContain('move the notes');
    expect(refusal(table, { [PR_EFFECT_SLOTS[table.slot]![1]]: 255 })).toContain('numbered from 0');
    expect(refusal(tempo, { [PR_EFFECT_SLOTS[tempo.slot]![0]]: 0 })).toContain('cannot be changed or removed');
  });

  it('the samples come from the .ssd file, named by nothing the module does not hold', () => {
    const song = parse(source);
    expect(song.instruments.length).toBe((source[6]! << 8) | source[7]!);
    expect(song.instruments.filter((i) => i.synthType === 'Sampler').length).toBe(song.instruments.length);
    expect(song.instruments.every((i) => i.name === '')).toBe(true);
  });
});

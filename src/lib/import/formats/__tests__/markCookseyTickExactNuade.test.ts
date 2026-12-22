/**
 * Mark Cooksey (.mc, mco.): the grid is what the player plays. Every tune runs headless in the real player (nuade, ids
 * 'markcooksey' and 'markcooksey_old') to the end of the grid and a second time round its loop. On every tick a voice
 * reads its stream the grid has its cell: the note of the stored byte, which with the layout's play transpose is the pitch
 * and the period the player set, and the player's instrument number, or a note off where the player silences the voice. On
 * every other tick there is none. Volume and portamento are followed from the effect columns alone and must give the
 * player's values on every tick.
 */
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { TrackerCell } from '@/types';
import { NuadeHeadless } from '@/engine/nuade/nuadeHeadless';
import { periodToGridNote } from '@/lib/amiga/periodNotes';
import { NOTE_OFF_VALUE } from '@/lib/tracker/noteValue';
import { parseMarkCookseyFile } from '../MarkCookseyParser';
import { applyMarkCookseyGridEdits, buildMarkCookseyGrid, findMarkCookseyTables, markCookseySubsongCount, MARK_COOKSEY_ROWS_PER_PATTERN as R } from '../markCookseyGrid';
import { MC_FX } from '../commandStreamEffectGlyphs';
import { EFFECT_SLOTS } from '../paulRobothamGrid';

const songFile = (name: string) => new Uint8Array(readFileSync(join(process.cwd(), 'public/data/songs', name)));
const RATE = 48000;
const FRAMES_PER_TICK = (RATE * 14187) / 709379;
/** McPlayer and McoPlayer (third-party/nuade/include/nuade/players/markcooksey*.h) in wasm32: field offsets of the player state. */
const NEW = { size: 688, voices: 44, voice: 160, stream: 0, length: 4, transpose: 60, glide: 62, glideTicks: 64, scale: 66, instrument: 68, volumeEnvelope: 80, pitchEnvelope: 84, retune: 100, target: 104, start: 106, period: 138, volume: 140, dma: 141 };
const OLD = { size: 884, voices: 132, voice: 188, count: 0, stream: 4, transpose: 12, volume: 16, instrument: 156, period: 166, dma: 169 };
/** The old player's stream pointers count from the data, 0x1C into the file. */
const OLD_DATA = 0x1c;

/** The old module's tune 1 replaced by one voice for the commands the songs on disk lack (new player). */
function commandModule(source: Uint8Array): Uint8Array {
  const { song } = findMarkCookseyTables(source)!;
  const first = buildMarkCookseyGrid(source, '')!.placements;
  const instrument = first[0].instrument - 1, byte = source[first[0].offset];
  const start = (source.length + 1) & ~1;
  const stream = [
    0x63, 90, byte, instrument, 12, 0, 0x69, 20, byte + 7, instrument, 30, 0, byte, instrument, 9, 0, // a slide cut by the next note
    0x6b, 0x63, 40, byte + 2, instrument, 1, 0, byte + 3, instrument, 0, 0, 0x60, 1, 10, 0, // lengths 1 and 0, a rest over 255 ticks
  ];
  const back = 6 - stream.length; // to the portamento command
  stream.push(0x68, (back >> 8) & 0xff, back & 0xff);
  const out = new Uint8Array(start + stream.length);
  out.set(source);
  out.set(stream, start);
  const rel = start - song;
  out.set([rel >>> 24, (rel >> 16) & 0xff, (rel >> 8) & 0xff, rel & 0xff, ...new Array<number>(12).fill(0)], song);
  return out;
}

async function compare(bytes: Uint8Array, tune: number) {
  const old = !findMarkCookseyTables(bytes);
  const T = old ? OLD : NEW;
  const nu = await NuadeHeadless.create(RATE);
  nu.open(bytes, old ? 'mco.song' : 'song.mc', old ? 'markcooksey_old' : 'markcooksey');
  const size = nu.m._nw_state_size();
  expect(size - T.size, 'the struct, rounded up by the allocator').toBeGreaterThanOrEqual(0);
  expect(size - T.size).toBeLessThan(16);
  const buf = nu.m._malloc(size);
  const read = () => { nu.m._nw_state_read(0, size, buf); return new DataView(nu.m.HEAPU8.slice(buf, buf + size).buffer); };
  const heard = { offTable: 0, notes: 0, retunes: 0, offs: 0, slides: 0, transposed: 0 };
  const grid = buildMarkCookseyGrid(bytes, 'song.mc', tune);
  if (!grid) {
    // no grid: the player must stay silent, for 20 seconds
    expect(nu.start(tune)).not.toBe(false);
    for (let tick = 0; tick < 1000; tick++) {
      nu.render(Math.round(FRAMES_PER_TICK), false);
      const s = read();
      for (let v = 0; v < 4; v++) expect(s.getUint8(T.voices + v * T.voice + T.dma), `tick ${tick} voice ${v}`).toBe(0);
    }
    nu.m._free(buf);
    return { grid, heard };
  }
  const song = await parseMarkCookseyFile(bytes.slice().buffer, old ? 'mco.song' : 'song.mc', { count: markCookseySubsongCount(bytes), current: tune, fileName: 'song.mc' });
  const placed = new Map(grid.placements.map((p) => [p.tick * 4 + p.voice, p]));
  const playTranspose = song.uadeVariableLayout!.playTranspose!;
  expect(song.patterns.reduce((n, p) => n + p.length, 0)).toBe(grid.ticks);

  expect(nu.start(tune)).not.toBe(false);
  const loop = grid.loopTick >= 0 ? grid.ticks - grid.loopTick : 0;
  // Voices whose loops meet only after hours: the grid holds each voice's whole loop, but its end is not a common one.
  const meets = grid.jointLoop <= 60000;
  const wrong: string[] = [];
  const fx = [0, 1, 2, 3].map(() => ({ volume: -1, glide: -1 }));
  let rendered = 0, before: DataView | null = null;
  for (let tick = 0; tick < grid.ticks + (meets ? loop : 0); tick++) {
    // The interrupt runs at the start of each tick: every sample is taken in the middle of a tick.
    const until = Math.round((tick + 0.5) * FRAMES_PER_TICK);
    nu.render(until - rendered, false);
    rendered = until;
    const s = read();
    const row = tick < grid.ticks ? tick : grid.loopTick + ((tick - grid.ticks) % loop);
    for (let v = 0; v < 4; v++) {
      const o = T.voices + v * T.voice;
      const bad = (text: string) => wrong.push(`tick ${tick} voice ${v}: ${text}`);
      const cell: TrackerCell = song.patterns[Math.floor(row / R)].channels[v].rows[row % R];
      for (const [typ, val] of EFFECT_SLOTS) {
        if (cell[typ] === MC_FX.volume) fx[v].volume = cell[val]!;
        if (cell[typ] === MC_FX.portamento) { fx[v].glide = cell[val]!; heard.slides++; }
        if (cell[typ] === MC_FX.portamentoOff) fx[v].glide = -1;
      }
      const stream = s.getUint32(o + T.stream, true);
      const pl = placed.get(row * 4 + v);
      const transpose = playTranspose(Math.floor(row / R), row % R, v);
      const playing = cell.note && cell.note !== NOTE_OFF_VALUE;
      if (playing) {
        heard.notes++;
        if (cell.effTyp === 3) heard.retunes++;
        if (transpose) heard.transposed++;
      } else if (cell.note) heard.offs++;
      const period = s.getUint16(o + T.period, true);

      if (old) {
        // before the first volume command the voice plays at the replayer's own start volume
        if (fx[v].volume >= 0 && s.getUint16(o + OLD.volume, true) !== fx[v].volume * 4) bad(`volume ${s.getUint16(o + OLD.volume, true)}, effects ${fx[v].volume}`);
        const reads = before ? before.getInt16(o + OLD.count, true) === 1 : true;
        if (!reads) { if (cell.note) bad(`cell ${cell.note}, the player read nothing`); continue; }
        const at = stream + OLD_DATA;
        if (bytes[at - 2] === 0x14 || (bytes[at - 1] === 0x18 && s.getInt16(o + OLD.count, true) < 0)) {
          if (!playing && cell.note !== NOTE_OFF_VALUE) bad(`the player silences the voice, cell ${cell.note}`);
        }
        if (cell.note === NOTE_OFF_VALUE) { if (s.getUint8(o + OLD.dma)) bad('the player sounds, the cell is a note off'); continue; }
        if (!cell.note) { if (bytes[at - 2] !== 0x10) bad(`the player read byte ${at}, no cell`); continue; }
        if (pl?.offset !== at - 2) bad(`byte ${at - 2}, grid ${pl?.offset}`);
        if ((cell.note - pl!.delta) * 2 !== bytes[at - 2]) bad(`stored ${bytes[at - 2]}, cell ${cell.note}`);
        if (s.getInt32(o + OLD.transpose, true) !== transpose * 2) bad(`transpose ${s.getInt32(o + OLD.transpose, true)}, layout ${transpose}`);
        // two entries below the origin to the 38th word: anything else is a word of the replayer's code
        const index = bytes[at - 2] + 2 * transpose, off = index < -4 || index > 74;
        if (!!pl!.offTable !== off) bad(`period table offset ${index}, grid ${pl!.offTable}`);
        if (off) heard.offTable++;
        else if (periodToGridNote(period) !== cell.note! + transpose) bad(`period ${period}, cell ${cell.note} + ${transpose}`);
        if (s.getInt32(o + OLD.instrument, true) + 1 !== cell.instrument) bad(`instrument ${s.getInt32(o + OLD.instrument, true) + 1}, cell ${cell.instrument}`);
        if (cell.effTyp !== 3 && !s.getUint8(o + OLD.dma)) bad(`cell ${cell.note}, the player is silent`);
        continue;
      }
      if (fx[v].volume >= 0 && s.getUint16(o + NEW.scale, true) !== fx[v].volume) bad(`volume ${s.getUint16(o + NEW.scale, true)}, effects ${fx[v].volume}`);
      if ((s.getUint8(o + NEW.glide) ? s.getUint16(o + NEW.glideTicks, true) : -1) !== fx[v].glide) bad(`portamento ${s.getUint8(o + NEW.glide)} ${s.getUint16(o + NEW.glideTicks, true)}, effects ${fx[v].glide}`);
      const reads = before ? before.getUint16(o + NEW.length, true) < 2 && before.getUint32(o + NEW.stream, true) !== 0 : !!placed.size && (stream !== 0 || !!cell.note);
      if (!reads) { if (cell.note) bad(`cell ${cell.note}, the player read nothing`); continue; }
      if (stream === 0 || (bytes[stream - 4] & 0x7f) === 0x60) {
        if (cell.note !== NOTE_OFF_VALUE) bad(`the player silences the voice, cell ${cell.note}`);
        if (s.getUint8(o + NEW.volume)) bad('the player sounds, the cell is a note off');
        continue;
      }
      if (!playing) { bad(`the player plays byte ${stream - 4}, cell ${cell.note}`); continue; }
      if (pl?.offset !== stream - 4) bad(`byte ${stream - 4}, grid ${pl?.offset}`);
      if (s.getInt16(o + NEW.transpose, true) !== transpose) bad(`transpose ${s.getInt16(o + NEW.transpose, true)}, layout ${transpose}`);
      if (s.getUint16(o + NEW.target, true) !== (cell.note! - pl!.delta + transpose) * 4) bad(`pitch ${s.getUint16(o + NEW.target, true)}, cell ${cell.note} + ${transpose}`);
      if (s.getInt32(o + NEW.instrument, true) + 1 !== cell.instrument) bad(`instrument ${s.getInt32(o + NEW.instrument, true) + 1}, cell ${cell.instrument}`);
      if (!!s.getUint8(o + NEW.retune) !== (cell.effTyp === 3)) bad(`retune ${s.getUint8(o + NEW.retune)}, effect ${cell.effTyp}`);
      const bends = s.getUint32(o + NEW.pitchEnvelope, true) !== 0 || s.getUint16(o + NEW.start, true) !== s.getUint16(o + NEW.target, true);
      if (!bends && periodToGridNote(period) !== cell.note! + transpose) bad(`period ${period}, cell ${cell.note} + ${transpose}`);
    }
    before = s;
  }
  nu.m._free(buf);
  if (process.env.MC_REPORT) console.log(tune, 'ticks', grid.ticks, 'loop', grid.loopTick, 'joint', grid.jointLoop, 'unnamed', grid.unnamedNotes, 'slot', Math.max(-1, ...grid.effects.map((e) => e.slot)), 'range', Math.min(...grid.placements.map((p) => p.note)), Math.max(...grid.placements.map((p) => p.note)), JSON.stringify(heard), wrong.length, wrong.slice(0, 6));
  expect(grid.unnamedNotes, 'notes without a cell').toBe(0);
  expect(grid.effects.every((e) => e.slot < EFFECT_SLOTS.length)).toBe(true);
  if (meets) expect(grid.jointLoop, 'the grid ends where every voice loops').toBe(loop);
  // one stored byte under one instrument is one typed note, whatever the transpose
  const typed = new Map<string, number>();
  for (const p of grid.placements) {
    const key = `${p.offset}:${p.instrument}`;
    expect(typed.get(key) ?? p.note).toBe(p.note);
    typed.set(key, p.note);
  }
  expect(wrong.slice(0, 20), `${wrong.length} of all`).toEqual([]);
  return { grid, heard };
}

describe('Mark Cooksey: the pattern grid is what the player plays', () => {
  const songs = ['mark-cooksey/grand_national-title.mc', 'mark-cooksey/mighty bombjack.mc', 'mark-cooksey-old/mco.overlander'];
  const tunes = songs.flatMap((name) => Array.from({ length: markCookseySubsongCount(songFile(name)) }, (_, tune) => [name, tune] as const));

  it('finds every tune of the files', () => {
    expect(songs.map((name) => markCookseySubsongCount(songFile(name)))).toEqual([1, 12, 5]);
  });

  it.each(tunes)('%s tune %i', async (name, tune) => {
    const { grid, heard } = await compare(songFile(name), tune);
    // the last record of bombjack plays nothing; the opening tune of overlander is the one whose voices do not meet
    expect(!grid, 'a silent tune').toBe(name.includes('bombjack') && tune === 11);
    if (grid) expect(heard.notes).toBeGreaterThan(0);
    expect(!!grid && grid.jointLoop > 60000, 'voices that do not meet').toBe(name.includes('overlander') && tune === 0);
  }, 300_000);

  it('portamento, a retune and the shortest and longest lengths', async () => {
    const { heard } = await compare(commandModule(songFile(songs[0])), 0);
    expect(heard.slides).toBeGreaterThan(1);
  }, 120_000);

  it('writes a note and a volume edit into their own bytes and refuses the rest', () => {
    const source = songFile(songs[0]);
    const { patterns, placements, effects } = buildMarkCookseyGrid(source, '')!;
    expect(applyMarkCookseyGridEdits(source, patterns).data).toEqual(source);
    const edited = structuredClone(patterns);
    const pl = placements[0], fx = effects.find((e) => e.effTyp === MC_FX.volume)!;
    for (const p of placements) if (p.offset === pl.offset) edited[Math.floor(p.tick / R)].channels[p.voice].rows[p.tick % R].note = p.note + 1;
    for (const e of effects) if (e.offset === fx.offset) edited[Math.floor(e.tick / R)].channels[e.voice].rows[e.tick % R][EFFECT_SLOTS[e.slot][1]] = 33;
    const res = applyMarkCookseyGridEdits(source, edited);
    expect(res.warnings).toEqual([]);
    const want = source.slice();
    want[pl.offset]++;
    want[fx.offset] = 33;
    expect(res.data).toEqual(want);
    const empty = structuredClone(patterns);
    const at = empty[0].channels[pl.voice].rows.findIndex((c) => !c.note && !c.effTyp);
    empty[0].channels[pl.voice].rows[at].note = 30;
    expect(applyMarkCookseyGridEdits(source, empty).warnings).toEqual([expect.stringContaining(`voice ${pl.voice + 1}, pattern 0, row ${at}: `)]);
  });
});

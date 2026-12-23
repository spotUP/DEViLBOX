/**
 * Sean Connolly v2 (.scn): the grid is what the player plays. Every tune runs headless in the real player (nuade, id
 * 'seanconnolly') to the end of the grid and a second time round its loop. On every tick a voice reads its pattern the grid
 * has its note: the stored byte, which with the layout's play transpose is the note and the period the player set, and the
 * player's instrument number. On every other tick there is no cell, except the note off where the stream ends the voice.
 * The commands are followed from the effect columns alone and must give the player's own values on every tick.
 * Surf Ninjas, the one song on disk, lacks some commands: a tune made of them runs through the same player.
 */
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { NuadeHeadless } from '@/engine/nuade/nuadeHeadless';
import { periodToPitch } from '@/lib/amiga/periodNotes';
import { NOTE_OFF_VALUE, noteValueToPitch } from '@/lib/tracker/noteValue';
import type { Pattern } from '@/types';
import { parseSeanConnollyFile } from '../SeanConnollyParser';
import {
  applySeanConnollyGridEdits, buildSeanConnollyGrid, seanConnollySample, seanConnollySubsongCount, seanConnollyV2Tables,
  SEAN_CONNOLLY_ROWS_PER_PATTERN as R,
} from '../SeanConnollyGrid';
import { SC_FX } from '../commandStreamEffectGlyphs';
import { EFFECT_SLOTS } from '../paulRobothamGrid';

const surf = new Uint8Array(readFileSync(join(process.cwd(), 'public/data/songs/sean-connolly/surf ninjas.scn')));
const RATE = 48000;
const FRAMES_PER_TICK = (RATE * 14187) / 709379;
/** Sco2 at the end of ScoPlayer (third-party/nuade/players/seanconnolly) in wasm32: field offsets of its voices. */
const PLAYER = { size: 420, voices: 4, voice: 100 };
const V = {
  active: 0, speedCounter: 3, lengthCounter: 5, newNote: 6, noRetrigger: 7, sequenceTranspose: 14, instrument: 20, fading: 32, fadeEvery: 34,
  slideRate: 43, slideStart: 44, note: 45, notePeriod: 48, arpTable: 63, chunk: 64, wave: 72, waveWords: 76,
};

/** Tune 0 replaced by one voice that uses every command, behind three voices that end at once. */
function commandModule(): Uint8Array {
  const t = seanConnollyV2Tables(surf)!;
  // two patterns, through two table entries no tune needs any more
  const first = [
    0xc1, 0x83, 0x20, 0xfb, 0x01, 0x40, 0x22, 0xfa, 0x24, 0xf9, 0x25, // instrument 1, length 4, chunk, keep, restart
    0xf8, 0x05, 0xfd, 0x02, 0x26, 0x60, 0xfe, 0x20, 0x08, 0x2c, // wave transpose, arpeggio, a slide that repeats 3 times
    0x7f, 0xfc, 0x81, 0x28, 0xff, // a rest that repeats 34 times
  ];
  const second = [0xc3, 0x80, 0x18, 0x9f, 0xfe, 0x30, 0x02, 0x1a, 0xfc, 0xff];
  // speed 3, transpose 7, repeat twice, pattern 0; instrument offset 2, transpose 0, pattern 1; fade, speed 16 (0), pattern 1; jump to 4
  const stream = [0xf3, 0xc7, 0x82, 0x00, 0x62, 0xc0, 0x01, 0xfd, 0x09, 0xf0, 0x01, 0x45, 0xff, 0x04];
  const end = [0xfe];
  const at = (surf.length + 1) & ~1;
  const out = new Uint8Array(at + first.length + second.length + stream.length + end.length);
  out.set(surf);
  out.set([...first, ...second, ...stream, ...end], at);
  const long = (o: number, value: number) => new DataView(out.buffer).setUint32(o, value);
  long(t.patternTable, at - t.patternData);
  long(t.patternTable + 4, at + first.length - t.patternData);
  long(t.patternTable + 0x45 * 4, at + first.length - t.patternData);
  const streams = at + first.length + second.length;
  for (let v = 0; v < 4; v++) long(t.songs + v * 4, (v === 2 ? streams : streams + stream.length) - t.streams);
  return out;
}

async function compare(bytes: Uint8Array, tune: number) {
  const nu = await NuadeHeadless.create(RATE);
  nu.open(bytes, 'song.scn', 'seanconnolly');
  expect(nu.start(tune)).not.toBe(false);
  const size = nu.m._nw_state_size();
  const buf = nu.m._malloc(size);
  const read = () => { nu.m._nw_state_read(0, size, buf); return new DataView(nu.m.HEAPU8.slice(buf, buf + size).buffer); };
  // the struct is the player's last member, the allocation is rounded up: find it by the init values of the four voices
  const init = read();
  const bases = Array.from({ length: 5 }, (_, i) => size - PLAYER.size - i * 4).filter((b) => b >= 0 && [0, 1, 2, 3].every((v) => {
    const o = b + PLAYER.voices + v * PLAYER.voice;
    return init.getUint8(o) === 1 && init.getUint8(o + 2) === 6 && init.getUint8(o + 3) === 4 && init.getUint8(o + 4) === 1 && init.getUint8(o + 5) === 1;
  }));
  expect(bases, `the voices in ${size} bytes of state`).toHaveLength(1);

  const grid = buildSeanConnollyGrid(bytes, 'song.scn', tune)!;
  const song = parseSeanConnollyFile(bytes.slice().buffer, 'song.scn', { count: seanConnollySubsongCount(bytes), current: tune, fileName: 'song.scn' });
  const playTranspose = song.uadeVariableLayout!.playTranspose!;
  const placed = new Map(grid.placements.map((p) => [p.tick * 4 + p.voice, p]));
  expect(song.patterns.reduce((n, p) => n + p.length, 0)).toBe(grid.ticks);
  expect(song.restartPosition! * R).toBe(grid.loopTick);

  const tables = seanConnollyV2Tables(bytes)!;
  const heard = { ticks: 0, notes: 0, offs: 0, rests: 0, transposed: 0, samples: 0, effects: new Set<number>() };
  const wrong: string[] = [];
  // what the effect columns say, from the player's own start values
  const fx = [0, 1, 2, 3].map(() => ({ noRetrigger: 0, sequenceTranspose: 0, arpTable: 0, chunk: 0 }));
  const loop = grid.ticks - grid.loopTick;
  let rendered = 0, before = init;
  for (let tick = 0; tick < grid.ticks + loop; tick++) {
    // The interrupt runs at the start of each tick: every sample is taken in the middle of a tick.
    const until = Math.round((tick + 0.5) * FRAMES_PER_TICK);
    nu.render(until - rendered, false);
    rendered = until;
    const s = read();
    heard.ticks++;
    const row = tick < grid.ticks ? tick : grid.loopTick + (tick - grid.ticks);
    // every voice ended: the player starts the song from its init values
    const restarted = tick === grid.ticks && grid.loopTick === 0;
    if (restarted) fx.forEach((f) => Object.assign(f, { noRetrigger: 0, sequenceTranspose: 0, arpTable: 0, chunk: 0 }));
    for (let v = 0; v < 4; v++) {
      const o = bases[0] + PLAYER.voices + v * PLAYER.voice;
      const bad = (text: string) => wrong.push(`tick ${tick} voice ${v}: ${text}`);
      const cell = song.patterns[Math.floor(row / R)].channels[v].rows[row % R];
      const columns = new Map<number, number>();
      for (const [typ, val] of EFFECT_SLOTS) if (cell[typ]) { columns.set(cell[typ]!, cell[val] ?? 0); heard.effects.add(cell[typ]!); }
      const f = fx[v];
      if (columns.has(SC_FX.keepInstrument)) f.noRetrigger = 1;
      if (columns.has(SC_FX.restartInstrument)) f.noRetrigger = 0;
      f.sequenceTranspose = columns.get(SC_FX.sequenceTranspose) ?? f.sequenceTranspose;
      f.arpTable = columns.get(SC_FX.arpeggioTable) ?? f.arpTable;
      if (columns.has(SC_FX.chunkHigh)) f.chunk = columns.get(SC_FX.chunkHigh)! * 256 + columns.get(SC_FX.chunkLow)!;
      const eq = (name: string, player: number, shown: number) => { if (player !== shown) bad(`${name} ${player}, grid ${shown}`); };
      eq('keep', s.getUint8(o + V.noRetrigger), f.noRetrigger);
      eq('wave transpose', s.getUint8(o + V.sequenceTranspose), f.sequenceTranspose);
      eq('arpeggio', s.getUint8(o + V.arpTable), f.arpTable);
      eq('chunk', s.getUint16(o + V.chunk, true), f.chunk);
      if (columns.has(SC_FX.fade)) for (let i = 0; i < 4; i++) {
        const other = bases[0] + PLAYER.voices + i * PLAYER.voice;
        eq(`fade of voice ${i}`, s.getUint8(other + V.fading) * 256 + s.getUint8(other + V.fadeEvery), 256 + columns.get(SC_FX.fade)!);
      }

      const wasActive = restarted ? false : before.getUint8(o + V.active) === 1;
      const reads = wasActive && before.getUint8(o + V.speedCounter) === 1 && before.getUint8(o + V.lengthCounter) === 1;
      if (!reads) {
        if (cell.note || columns.size) bad(`cell ${cell.note} with ${columns.size} commands, the player read nothing`);
        continue;
      }
      if (!s.getUint8(o + V.active)) {
        heard.offs++;
        if (cell.note !== NOTE_OFF_VALUE) bad(`the stream ends, cell ${cell.note}`);
        continue;
      }
      if (cell.note === NOTE_OFF_VALUE) { bad('a note off, the voice goes on'); continue; }
      const transpose = playTranspose(Math.floor(row / R), row % R, v);
      const pl = placed.get(row * 4 + v);
      // the player marks a voice that started a note until its next tick; a rest leaves the mark clear
      if (!cell.note || !pl) { heard.rests++; if (s.getUint8(o + V.newNote)) bad('the player starts a note, the grid shows none'); continue; }
      if (!s.getUint8(o + V.newNote)) bad('a cell note, the player starts none');
      heard.notes++;
      if (transpose) heard.transposed++;
      eq('stored byte', bytes[pl.offset], cell.note - pl.delta);
      eq('note', s.getUint8(o + V.note), bytes[pl.offset] + transpose);
      eq('period note', periodToPitch(s.getUint16(o + V.notePeriod, true)), noteValueToPitch(cell.note)! + transpose);
      eq('instrument', s.getUint8(o + V.instrument) + 1, cell.instrument!);
      const sample = f.noRetrigger ? null : seanConnollySample(bytes, tables, cell.instrument! - 1);
      if (sample) {
        heard.samples++;
        const at = s.getUint32(o + V.wave, true), words = s.getUint16(o + V.waveWords, true);
        if (words !== sample.pcm.length >> 1 && words !== f.chunk >> 1) bad(`instrument ${cell.instrument}: ${words} words, sample ${sample.pcm.length} bytes`);
        if (sample.pcm.subarray(0, 64).some((x, i) => x !== bytes[at + i])) bad(`instrument ${cell.instrument}: the player's sample is at ${at}`);
      }
      if (columns.has(SC_FX.slideStart)) {
        eq('slide start', s.getUint8(o + V.slideStart), columns.get(SC_FX.slideStart)! + transpose);
        eq('slide rate', s.getUint8(o + V.slideRate), columns.get(SC_FX.slideRate)!);
      }
    }
    before = s;
  }
  nu.m._free(buf);
  if (process.env.SC_REPORT) console.log(tune, 'ticks', grid.ticks, 'loop', grid.loopTick, 'joint', grid.jointLoop, JSON.stringify({ ...heard, effects: [...heard.effects].map((e) => e.toString(16)) }), 'range', Math.min(...grid.placements.map((p) => p.note)), Math.max(...grid.placements.map((p) => p.note)), 'delta', [...new Set(grid.placements.map((p) => p.delta))], wrong.length, wrong.slice(0, 8));
  expect(wrong.slice(0, 20), `${wrong.length} of all`).toEqual([]);
  expect([grid.unnamedNotes, grid.hiddenEffects], 'notes and commands without a cell').toEqual([0, 0]);
  expect(loop, 'the grid ends where every voice loops').toBe(grid.jointLoop);
  expect(new Set(grid.placements.map((p) => noteValueToPitch(p.note)! - bytes[p.offset])).size, 'one stored byte is one typed note').toBe(1);
  return { grid, heard };
}

describe('Sean Connolly: the pattern grid is what the player plays', () => {
  it('finds the seven tunes', () => {
    expect(seanConnollySubsongCount(surf)).toBe(7);
  });

  it.each([0, 1, 2, 3, 4, 5, 6])('surf ninjas tune %i', async (tune) => {
    const { heard } = await compare(surf, tune);
    expect(heard.notes).toBeGreaterThan(0);
    expect(heard.samples, 'notes whose sample was compared').toBeGreaterThan(0);
  }, 300_000);

  it('every command, repeats of a slide and of a rest, pattern repeats, speed 0 and a jump', async () => {
    const { heard } = await compare(commandModule(), 0);
    expect([...heard.effects].sort()).toEqual(Object.values(SC_FX));
    expect(heard.transposed).toBeGreaterThan(0);
    expect(heard.rests).toBeGreaterThan(34);
  }, 300_000);

  const cell = (of: Pattern[], tick: number, voice: number) => of[Math.floor(tick / R)].channels[voice].rows[tick % R];
  const place = (e: { voice: number; tick: number }) => ` voice ${e.voice + 1}, pattern ${Math.floor(e.tick / R)}, row ${e.tick % R}: `;
  const notesOf = (patterns: Pattern[]) => patterns.flatMap((p) => p.channels.flatMap((c, v) => c.rows.map((x, r) => `${p.id} ${v} ${r} ${x.note} ${x.instrument}`)));

  it('changes a note, also across C-0, and refuses what is no note', () => {
    const { patterns, placements, effects } = buildSeanConnollyGrid(surf)!;
    expect(applySeanConnollyGridEdits(surf, patterns)).toEqual({ data: surf, patched: 0, warnings: [] });
    const pl = placements[0];
    const edited = structuredClone(patterns);
    for (const p of placements) if (p.offset === pl.offset) cell(edited, p.tick, p.voice).note = p.note + 1;
    const want = surf.slice();
    want[pl.offset]++;
    expect(applySeanConnollyGridEdits(surf, edited)).toEqual({ data: want, patched: 1, warnings: [] });

    const low = buildSeanConnollyGrid(surf, '', 4)!;
    const deep = low.placements.find((p) => p.note < 0)!;
    const crossed = structuredClone(low.patterns);
    cell(crossed, deep.tick, deep.voice).note = 1;
    const up = applySeanConnollyGridEdits(surf, crossed, 4);
    expect(up).toMatchObject({ patched: 1, warnings: [] });
    expect(cell(buildSeanConnollyGrid(up.data, '', 4)!.patterns, deep.tick, deep.voice).note).toBe(1);

    const other = structuredClone(patterns);
    cell(other, pl.tick, pl.voice).note = NOTE_OFF_VALUE;
    const next = placements[1];
    cell(other, next.tick, next.voice).instrument = 9;
    const places = [pl, next];
    if (effects.length) { const e = effects.find((x) => !places.some((q) => q.voice === x.voice && q.tick === x.tick))!; cell(other, e.tick, e.voice)[EFFECT_SLOTS[e.slot][1]] = e.value ^ 1; places.push(e as never); }
    const { data, warnings } = applySeanConnollyGridEdits(surf, other);
    expect(data).toEqual(surf);
    expect(warnings).toHaveLength(places.length);
    for (const e of places) expect(warnings).toContainEqual(expect.stringContaining(place(e)));
  });

  it('removes a note: a rest of the same length, and the player agrees', async () => {
    const { patterns, placements, events } = buildSeanConnollyGrid(surf)!;
    const slides = new Set(events.filter((e) => e.kind === 'slide').map((e) => e.offset));
    const pl = placements.find((p) => !slides.has(p.offset))!;
    const edited = structuredClone(patterns);
    Object.assign(cell(edited, pl.tick, pl.voice), { note: 0, instrument: 0 });
    const { data, warnings } = applySeanConnollyGridEdits(surf, edited);
    expect(warnings).toEqual([]);
    for (const p of placements) if (p.offset === pl.offset) Object.assign(cell(edited, p.tick, p.voice), { note: 0, instrument: 0 });
    expect(notesOf(buildSeanConnollyGrid(data)!.patterns)).toEqual(notesOf(edited));
    await compare(data, 0);
  }, 300_000);

  it('adds notes: on every unit of an event, with the voice\'s or another instrument, in tunes and in the command module', async () => {
    const report: string[] = [];
    for (const [name, bytes, tune] of [...[0, 1, 2, 3, 4, 5, 6].map((k) => [`tune ${k}`, surf, k] as const), ['commands', commandModule(), 0] as const]) {
      const grid = buildSeanConnollyGrid(bytes, '', tune)!;
      const seen = new Set<number>();
      let done = 0, refused = 0, player: Uint8Array | null = null;
      const why = new Map<string, number>();
      for (const e of grid.events) {
        if (seen.has(e.offset) || seen.size >= 40) continue;
        const unit = e.kind === 'rest' ? 0 : Math.floor(e.length / 2);
        if (e.kind !== 'rest' && e.length < 2) continue;
        seen.add(e.offset);
        const tick = e.tick + unit * e.speed;
        if (tick >= grid.ticks) continue;
        const instrument = seen.size % 2 ? e.instrument + 1 : e.instrumentOffset + 1;
        const edited = structuredClone(grid.patterns);
        Object.assign(cell(edited, tick, e.voice), { note: 30, instrument });
        const { data, warnings } = applySeanConnollyGridEdits(bytes, edited, tune);
        if (warnings.length) {
          expect(warnings).toEqual([expect.stringContaining(place({ voice: e.voice, tick }))]);
          expect(data).toEqual(bytes);
          refused++;
          const text = warnings[0].replace(/.*row \d+: /, '');
          why.set(text, (why.get(text) ?? 0) + 1);
          continue;
        }
        // the edit at every play of the event (the voice's own instrument stays each play's own), and nothing else, is what the written module shows
        for (const x of grid.events) if (x.offset === e.offset && x.rep === e.rep && x.tick + unit * x.speed < grid.ticks) {
          Object.assign(cell(edited, x.tick + unit * x.speed, x.voice), { note: 30, instrument: instrument === e.instrument + 1 ? x.instrument + 1 : instrument - e.instrumentOffset + x.instrumentOffset });
        }
        const written = buildSeanConnollyGrid(data, '', tune)!;
        // A typed instrument can make the tune repeat sooner (the voices reach the same state earlier): the grid then ends there, and
        // the rows it no longer lists are the ones its own loop plays.
        const at = (g: typeof written, patterns: Pattern[], t: number) => {
          const r = t < g.ticks ? t : g.loopTick + ((t - g.loopTick) % (g.ticks - g.loopTick));
          return [0, 1, 2, 3].map((v) => { const c = cell(patterns, r, v); return `${c.note} ${c.instrument} ${c.effTyp} ${c.eff}`; }).join(' | ');
        };
        const ticks = [...Array(Math.max(grid.ticks, written.ticks)).keys()];
        expect(ticks.map((t) => at(written, written.patterns, t)), `${name} tick ${tick} voice ${e.voice}`).toEqual(ticks.map((t) => at(grid, edited, t)));
        done++;
        if (data.length > bytes.length) player = data;
      }
      report.push(`${name}: ${done} written, ${refused} refused ${JSON.stringify([...why])}, rests ${grid.events.filter((e) => e.kind === 'rest').length}, repeats ${grid.events.filter((e) => e.rep).length}, speeds ${[...new Set(grid.events.map((e) => e.speed))]}, grown ${player !== null}`);
      expect(done, name).toBeGreaterThan(0);
      if (player && (name === 'commands' || tune === 0 || tune === 4)) await compare(player, tune);
    }
    if (process.env.SC_REPORT) console.log(report.join('\n'));
  }, 600_000);

  it('refuses a note between two units, naming the rows that can take one', () => {
    const { patterns, events } = buildSeanConnollyGrid(surf)!;
    const e = events.find((x) => x.speed > 1 && x.kind === 'note')!;
    const edited = structuredClone(patterns);
    Object.assign(cell(edited, e.tick + 1, e.voice), { note: 30, instrument: e.instrument + 1 });
    const { data, warnings } = applySeanConnollyGridEdits(surf, edited);
    expect(data).toEqual(surf);
    expect(warnings).toEqual([expect.stringContaining(`only every ${e.speed} rows`)]);
  });
});

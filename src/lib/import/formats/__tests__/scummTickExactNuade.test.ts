/**
 * SCUMM: the grid is what the player plays. The song runs headless in the real player (nuade, id 'scumm') from its
 * start to its end and 100 ticks on: on every tick a voice starts a note exactly where the grid has one, with its instrument and period, and is
 * silent exactly from the grid's note offs, and after the last row the driver does nothing more. The edited modules are played the same way.
 */
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { NuadeHeadless } from '@/engine/nuade/nuadeHeadless';
import type { Pattern } from '@/types';
import { NOTE_OFF_VALUE } from '@/lib/tracker/noteValue';
import { parseSCUMMFile } from '../SCUMMParser';
import { SCUMM_ROWS_PER_PATTERN as R, applyScummGridEdits, buildScummGrid, type ScummGrid } from '../SCUMMGrid';

const SONG = new Uint8Array(readFileSync('public/data/songs/scumm/zaktitle.scumm'));
/** ScummPlayer / ScmNote / NuadePaulaChannel (third-party/nuade/include/nuade/players/scumm.h) in wasm32. */
const AT = { size: 1892, tracks: 206, playing: 222, notes: 226, noteSize: 12, paula: 1780, paulaSize: 28, period: 6, dma: 9 };
const FREE = 0xff;
const FRAMES_PER_TICK = (48000 * 14187) / 709379;

async function compare(bytes: Uint8Array): Promise<{ grid: ScummGrid; wrong: string[]; played: number; offs: number }> {
  const grid = buildScummGrid(bytes)!;
  const placed = new Map(grid.placements.map((p) => [`${p.voice}:${p.tick}`, p]));
  const nu = await NuadeHeadless.create(48000);
  nu.open(bytes, 'zaktitle.scumm', 'scumm');
  expect(nu.start(0)).not.toBe(false);
  expect(nu.m._nw_state_size()).toBe(AT.size);
  const buf = nu.m._malloc(AT.size);
  const wrong: string[] = [];
  const sounds = [false, false, false, false];
  let frames = 0, played = 0, offs = 0;
  let last = '';
  for (let n = 0; n < grid.ticks + 100; n++) {
    const until = Math.round((n + 0.5) * FRAMES_PER_TICK);
    while (frames < until) frames += nu.render(until - frames, true).frames;
    nu.m._nw_state_read(0, AT.size, buf);
    const s = new DataView(nu.m.HEAPU8.slice(buf, buf + AT.size).buffer);
    // timers and positions of the four lists, and the instrument each voice plays
    const state = Buffer.from(nu.m.HEAPU8.slice(buf + AT.tracks, buf + AT.playing + 4)).toString('hex');
    if (n >= grid.ticks) {
      if (state !== last) wrong.push(`tick ${n}: the driver goes on after the last row`);
      continue;
    }
    last = state;
    const tick = n;
    // the player is on this tick, not one beside it
    grid.lists.forEach((l, t) => { if (s.getUint16(AT.tracks + t * 4 + 2, true) !== (tick % l.ticks) + 1) wrong.push(`tick ${n} list ${t}: the player is elsewhere`); });
    for (let v = 0; v < 4; v++) {
      const cell = grid.patterns[Math.floor(tick / R)]!.channels[v]!.rows[tick % R]!;
      const instrument = s.getUint8(AT.playing + v);
      const note = AT.notes + instrument * AT.noteSize;
      // a note's first tick only counts: the volume is one on, the pitch not yet
      const started = instrument !== FREE && s.getUint16(note, true) === 1 && s.getUint16(note + 8, true) === 0;
      const p = placed.get(`${v}:${tick}`);
      if (started !== !!p) wrong.push(`tick ${n} voice ${v}: started ${started}, cell ${!!p}`);
      if (p) {
        played++;
        sounds[v] = true;
        const period = s.getUint16(AT.paula + v * AT.paulaSize + AT.period, true);
        if (instrument + 1 !== cell.instrument) wrong.push(`tick ${n} voice ${v}: instrument ${instrument}, cell ${cell.instrument}`);
        if (period !== p.period) wrong.push(`tick ${n} voice ${v}: period ${period}, grid ${p.period}`);
        if (cell.note !== p.note || p.note === 0) wrong.push(`tick ${n} voice ${v}: cell note ${cell.note}, period ${period}`);
      } else if (cell.note === NOTE_OFF_VALUE) {
        offs++;
        sounds[v] = false;
      } else if (cell.note !== 0) wrong.push(`tick ${n} voice ${v}: cell ${cell.note} without an event`);
      if ((instrument !== FREE) !== sounds[v]) wrong.push(`tick ${n} voice ${v}: sounds ${instrument !== FREE}, grid ${sounds[v]}`);
      if (instrument !== FREE && s.getUint8(AT.paula + v * AT.paulaSize + AT.dma) !== 1) wrong.push(`tick ${n} voice ${v}: plays with its DMA off`);
    }
  }
  nu.m._free(buf);
  nu.close();
  return { grid, wrong, played, offs };
}

const noteOf = (p: Pattern[], voice: number, tick: number) => p[Math.floor(tick / R)]!.channels[voice]!.rows[tick % R]!;
const flat = (p: readonly Pattern[]): string[] => p.flatMap((x, i) => x.channels.flatMap((c, v) => c.rows.flatMap((r, k) => (r.note ? [`${v}:${i * R + k}:${r.note}:${r.instrument}`] : []))));

/** The song with `edit` done to its cells, and what the player makes of it. */
async function edited(edit: (patterns: Pattern[], grid: ScummGrid) => void) {
  const grid = buildScummGrid(SONG)!;
  const patterns = structuredClone(grid.patterns);
  edit(patterns, grid);
  const { data, warnings } = applyScummGridEdits(SONG, patterns);
  return { patterns, data, warnings, ...(await compare(data)) };
}
/** A note that stops at its own off, at least `ticks` long. */
const longNote = (g: ScummGrid, ticks: number) => g.placements.find((p) => p.event.duration >= ticks && noteOf(g.patterns, p.voice, p.tick + p.event.duration)?.note === NOTE_OFF_VALUE)!;

describe('SCUMM: the pattern grid is what the player plays', () => {
  it('zaktitle, every tick to the end of the song', async () => {
    const { grid, wrong, played, offs } = await compare(SONG);
    console.log(`[scumm] ${grid.ticks} ticks, ${grid.placements.length} notes, ${offs} note offs, ${wrong.length} wrong`);
    expect(wrong.slice(0, 8)).toEqual([]);
    expect(grid.ticks).toBe(5120);
    expect(played).toBe(grid.placements.length);
    expect(grid.placements.length).toBeGreaterThan(1000);
    expect(offs).toBeGreaterThan(100);
  }, 120000);

  it('a changed, an added and a removed note, and the player plays them', async () => {
    const r = await edited((p, g) => {
      const a = longNote(g, 15);
      // inside a sounding note: the new one lasts to that note's off
      Object.assign(noteOf(p, a.voice, a.tick + 5), { note: a.note + 3, instrument: a.event.instrument + 1 });
      const b = g.placements.find((x) => x.voice !== a.voice && x.tick > 500)!;
      noteOf(p, b.voice, b.tick).note = b.note - 1;
      const c = g.placements.find((x) => x.voice === b.voice && x.tick > 1000 && noteOf(p, x.voice, x.tick + x.event.duration).note === NOTE_OFF_VALUE)!;
      Object.assign(noteOf(p, c.voice, c.tick), { note: 0, instrument: 0 });
      noteOf(p, c.voice, c.tick + c.event.duration).note = 0;
    });
    expect(r.warnings).toEqual([]);
    expect(r.wrong.slice(0, 8)).toEqual([]);
    expect(flat(r.grid.patterns)).toEqual(flat(r.patterns));
    expect(r.data.length).toBeGreaterThan(SONG.length);
  }, 120000);

  it('a note off moves: earlier, and away until the next note', async () => {
    const r = await edited((p, g) => {
      const a = longNote(g, 15);
      noteOf(p, a.voice, a.tick + a.event.duration).note = 0;
      noteOf(p, a.voice, a.tick + 4).note = NOTE_OFF_VALUE;
      const b = g.placements.find((x) => x.tick > 1000 && noteOf(p, x.voice, x.tick + x.event.duration).note === NOTE_OFF_VALUE)!;
      noteOf(p, b.voice, b.tick + b.event.duration).note = 0;
    });
    expect(r.warnings).toEqual([]);
    expect(r.wrong.slice(0, 8)).toEqual([]);
    expect(flat(r.grid.patterns)).toEqual(flat(r.patterns));
    expect(r.data.length).toBe(SONG.length);
  }, 120000);

  it('refuses what the module cannot hold, and leaves it byte for byte', () => {
    const grid = buildScummGrid(SONG)!;
    const a = longNote(grid, 15);
    const foreign = grid.placements.find((p) => p.voice !== a.voice)!.event.instrument + 1;
    const cases: Array<[string, Partial<Pattern['channels'][0]['rows'][0]>, number]> = [
      ['does not play on this voice', { note: a.note, instrument: foreign }, 5],
      ['nothing else', { volume: 32 }, 5],
      ['without a note', { instrument: 1 }, 5],
      ['fits on a later row', { note: NOTE_OFF_VALUE }, 0],
    ];
    for (const [why, cell, after] of cases) {
      const patterns = structuredClone(grid.patterns);
      Object.assign(noteOf(patterns, a.voice, a.tick + after), cell);
      const { data, warnings } = applyScummGridEdits(SONG, patterns);
      const tick = a.tick + after;
      expect(warnings).toHaveLength(1);
      expect(warnings[0]).toContain(`voice ${a.voice + 1}, pattern ${Math.floor(tick / R)}, row ${tick % R}: `);
      expect(warnings[0]).toContain(why);
      expect(Buffer.from(data).equals(Buffer.from(SONG))).toBe(true);
    }
  });

  it('opens an unknown driver without notes and says why', () => {
    const other = SONG.slice();
    other[4 + 0x100] ^= 1;
    const song = parseSCUMMFile(other.buffer, 'x.scumm');
    expect(song.gridUnmatchedReason).toContain('driver');
    expect(flat(song.patterns)).toEqual([]);
  });
});

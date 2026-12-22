/**
 * Quartet (Amiga, qpa.*): the grid is what the player plays. The song runs headless in the real player (nuade, id
 * 'quartet') for the grid's whole length: on every tick a voice starts a note exactly where the grid has one, with the
 * cell's period, sample and volume, and slides exactly after a note whose next row holds the glide marker.
 */
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { NuadeHeadless } from '@/engine/nuade/nuadeHeadless';
import { periodToGridNote } from '@/lib/amiga/periodNotes';
import { QUARTET_PCM_ROWS_PER_PATTERN as R, buildQuartetPcmGrid, encodeQuartetPcmSong } from '../quartetPcmGrid';

const DIR = 'public/data/songs/quartet/';
const load = (name: string): Uint8Array => new Uint8Array(readFileSync(DIR + name));
/** QtPlayer / QtVoice (third-party/nuade/players/quartet/quartet.h) in wasm32. */
const AT = { row: 220, rowCounter: 224, voices: 228, voiceSize: 44, period: 0, sample: 2, hasNote: 3, slide: 4, volume: 24 };

async function compare(bytes: Uint8Array, cellsOf: Uint8Array = bytes) {
  const grid = buildQuartetPcmGrid(cellsOf, 'qpa.DemoMusic')!;
  const nu = await NuadeHeadless.create(48000);
  nu.addFile('SMP.DemoMusic', load('SMP.DemoMusic'));
  nu.open(bytes, 'qpa.DemoMusic', 'quartet');
  expect(nu.start(0)).not.toBe(false);
  const size = nu.m._nw_state_size();
  const buf = nu.m._malloc(size);
  const read = () => { nu.m._nw_state_read(0, size, buf); return nu.m.HEAPU8.slice(buf, buf + size); };
  const voice = (v: number, field: number) => AT.voices + v * AT.voiceSize + field;
  // The player's own state in the heap: its has_note flag (only reported, never played from) is cleared after every tick,
  // so a flag that is set again is a note started on that tick, also when it repeats the one before.
  const first = Buffer.from(read());
  const heap = Buffer.from(nu.m.HEAPU8.buffer, 0, nu.m.HEAPU8.length);
  let live = -1;
  for (let at = heap.indexOf(first); at >= 0 && live < 0; at = heap.indexOf(first, at + 4)) {
    if (at === buf) continue;
    nu.m.HEAPU8[at + voice(0, AT.hasNote)] = 1;
    if (read()[voice(0, AT.hasNote)] === 1) live = at;
    nu.m.HEAPU8[at + voice(0, AT.hasNote)] = 0;
  }
  expect(live, 'the live player state').toBeGreaterThanOrEqual(0);

  const wrong: string[] = [];
  const cell = (row: number, v: number) => grid.patterns[Math.floor(row / R)]?.channels[v].rows[row % R];
  const last = [0, 1, 2, 3].map(() => ({ sliding: false, period: 0x120, volume: 0, sample: 0 }));
  const ticks = grid.rows * grid.tempo + grid.tempo - 1;
  let counter = first[AT.rowCounter], tick = 0, notes = 0, slides = 0, still = 0;
  while (tick < ticks && still < 48000) {
    const r = nu.render(64, true);
    if (!r.frames) break;
    const b = read();
    if (b[AT.rowCounter] === counter) { still += r.frames; continue; }
    if (b[AT.rowCounter] !== (counter === 1 ? grid.tempo : counter - 1)) wrong.push(`tick ${tick + 1}: a tick was missed`);
    counter = b[AT.rowCounter];
    still = 0;
    tick++;
    const s = new DataView(b.buffer, b.byteOffset, size);
    // InitSound loads the row counter with the tempo: row 0 plays when it first runs out.
    const row = tick % grid.tempo === 0 ? tick / grid.tempo - 1 : -1;
    if (s.getUint32(AT.row, true) !== Math.floor(tick / grid.tempo)) wrong.push(`tick ${tick}: player row ${s.getUint32(AT.row, true)}`);
    for (let v = 0; v < 4; v++) {
      const started = b[voice(v, AT.hasNote)] !== 0;
      nu.m.HEAPU8[live + voice(v, AT.hasNote)] = 0;
      const c = row >= 0 ? cell(row, v) : undefined;
      const period = s.getUint16(voice(v, AT.period), true), sample = b[voice(v, AT.sample)], volume = b[voice(v, AT.volume)];
      const sliding = b[voice(v, AT.slide)] !== 0;
      const was = last[v];
      if (started !== !!c?.note) wrong.push(`tick ${tick} voice ${v}: started ${started}, cell note ${c?.note ?? 0}`);
      else if (c?.note) {
        notes++;
        const glides = cell(row + 1, v)?.effTyp === 3;
        if (glides) slides++;
        if (periodToGridNote(period) !== c.note) wrong.push(`tick ${tick} voice ${v}: period ${period}, cell ${c.note}`);
        if (sample + 1 !== c.instrument) wrong.push(`tick ${tick} voice ${v}: sample ${sample}, cell ${c.instrument}`);
        if (volume + 0x10 !== c.volume) wrong.push(`tick ${tick} voice ${v}: volume ${volume}, cell ${c.volume}`);
        if (sliding !== glides) wrong.push(`tick ${tick} voice ${v}: slides ${sliding}, marker below ${glides}`);
      } else if (sliding !== was.sliding || sample !== was.sample || volume !== was.volume || (!sliding && period !== was.period)) {
        wrong.push(`tick ${tick} voice ${v}: changed without a cell`);
      }
      last[v] = { sliding, period, volume, sample };
    }
  }
  nu.m._free(buf);
  nu.close();
  return { grid, wrong, notes, slides, tick, ticks };
}

describe('Quartet PCM: the pattern grid is what the player plays', () => {
  it('qpa.DemoMusic: every tick of the song', async () => {
    const { grid, wrong, notes, slides, tick, ticks } = await compare(load('qpa.DemoMusic'));
    console.log(`[quartet] ${tick} ticks, ${notes} notes, ${slides} glides, ${wrong.length} wrong`);
    expect(wrong.slice(0, 8)).toEqual([]);
    expect(notes).toBe(grid.patterns.flatMap((p) => p.channels.flatMap((c) => c.rows)).filter((c) => c.note).length);
    expect(notes).toBeGreaterThan(0);
    expect(tick).toBe(ticks);
  }, 120000);

  it('a note moved, one added on an empty row and a glide taken out are played as the edited grid shows them', async () => {
    const bytes = load('qpa.DemoMusic');
    const { patterns } = buildQuartetPcmGrid(bytes, 'qpa.DemoMusic')!;
    const rows = patterns[0].channels[0].rows;
    const at = rows.findIndex((c) => c.note > 0);
    rows[at] = { ...rows[at], note: 37, instrument: 3, volume: 0x30 };
    const empty = rows.findIndex((c, i) => i > at && !c.note && !c.effTyp);
    rows[empty] = { ...rows[empty], note: 39, instrument: 5, volume: 0x50 };
    for (const p of patterns) for (const c of p.channels) {
      const g = c.rows.findIndex((x) => x.effTyp === 3);
      if (g >= 0) c.rows[g] = { ...c.rows[g], effTyp: 0 };
    }
    const { data, dropped } = encodeQuartetPcmSong(bytes, patterns);
    expect(dropped).toBe(0);
    const { grid, wrong } = await compare(data);
    expect(wrong.slice(0, 8)).toEqual([]);
    expect(grid.patterns.map((p) => p.channels.map((c) => c.rows))).toEqual(patterns.map((p) => p.channels.map((c) => c.rows)));
    // Sentinel: the edited song against the unedited grid is not a match.
    expect((await compare(data, bytes)).wrong.length).toBeGreaterThan(0);
  }, 120000);
});

/**
 * The length shown for a Psycle song is the time cpsycle plays it: tempo (FF), lines per beat (FE 0n), row delay (FE Dn, Fn),
 * loop (FE Bn) and jump (F2, F3) commands included. Before 2026-12-24 only the jumps were read.
 * The expected time is the product wasm player itself, rendered to the end of the song or to its first repeat.
 */
import { beforeEach, describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { cpsycleEdited, cpsycleEditModule, cpsycleGrid } from '@/engine/cpsycle/cpsycleEditWasm';
import { parsePsycleFile } from '@/lib/import/formats/CpsycleParser';
import { timeOrderPositions } from '../orderWalk';
import { psycleRows } from '../psycleWalk';
import { songStateAtMs } from '../timeToPosition';
import { useTrackerStore } from '@stores/useTrackerStore';

const SONGS = join(__dirname, '../../../../public/data/songs/psycle');
const RATE = 44100;
const BLOCK = 128; // the worklet's
const file = (name: string) => new Uint8Array(readFileSync(join(SONGS, name)));

/** Seconds the player plays: to the end, or until the first row it logged comes again. */
async function playerSeconds(bytes: Uint8Array, untilRepeat = false): Promise<number> {
  const m = await cpsycleEditModule();
  m._cpsycle_set_sample_rate(RATE);
  const ptr = m._malloc(bytes.length);
  m.HEAPU8.set(bytes, ptr);
  expect(m._cpsycle_init(ptr, bytes.length)).toBe(0);
  m._free(ptr);
  const out = m._malloc(BLOCK * 8);
  if (untilRepeat) m._cps_rowlog_enable(1);
  const record = (i: number) => { const at = (m._cps_rowlog_ptr() >> 2) + i * m._cps_rowlog_record_size(); return m.HEAP32.slice(at, at + 3).join(); };
  try {
    let frames = 0, seen = 0, first = -1;
    for (;;) {
      const n = m._cpsycle_render(out, BLOCK);
      if (n <= 0) return frames / RATE;
      if (untilRepeat) {
        for (; seen < m._cps_rowlog_count(); seen++) {
          if (first < 0) first = frames;
          else if (seen > 0 && record(seen) === record(0)) return (frames - first) / RATE;
        }
      }
      frames += n;
      if (frames > 1200 * RATE) throw new Error('the player does not end');
    }
  } finally {
    m._cps_rowlog_enable(0);
    m._free(out);
    m._cpsycle_stop();
  }
}

type Edit = { row: number; effTyp: number; eff: number; effTyp2?: number; eff2?: number };

/** acidate.psy with commands typed into channels that are empty on those rows of the first pattern. */
async function built(edits: Edit[]): Promise<Uint8Array> {
  const grid = await cpsycleGrid(file('acidate.psy'));
  const rows = grid.patterns[grid.order[0]];
  for (const { row, ...cell } of edits) {
    const free = rows[row].find((c) => !c.note && !c.instrument && !c.effTyp && !c.effTyp2)!;
    Object.assign(free, cell);
  }
  const patterns = grid.patterns.map((p) => ({ channels: Array.from({ length: grid.channels }, (_, ch) => ({ rows: p.map((r) => r[ch]) })) }));
  const { data, warnings } = await cpsycleEdited(file('acidate.psy'), patterns);
  expect(warnings).toEqual([]);
  return data;
}

const parse = (bytes: Uint8Array, name = 'built.psy') => parsePsycleFile(bytes.slice().buffer as ArrayBuffer, name);
/** What liveSongFacts shows as the song's length. */
const shown = (song: Awaited<ReturnType<typeof parse>>) => timeOrderPositions(song).tempoSeconds.reduce((n, t) => n + t.seconds, 0);

describe('the shown length of a Psycle song is the player\'s', () => {
  it.each(['acidate.psy', '8bit05.psy'])('%s', async (name) => {
    const player = await playerSeconds(file(name));
    const song = await parse(file(name), name);
    console.log(`[psycletime] ${name}: shown ${shown(song).toFixed(3)} s, player ${player.toFixed(3)} s`);
    expect(Math.abs(shown(song) - player)).toBeLessThan(0.05);
  }, 600_000);

  // the last order; the jump there keeps the render short
  const OUT = async (row: number): Promise<Edit> => ({ row, effTyp: 0xf3, eff: (await cpsycleGrid(file('acidate.psy'))).order.length - 1 });
  const CASES: Array<{ name: string; edits: Edit[]; out?: number; repeat?: boolean }> = [
    { name: 'no command', edits: [], out: 24 },
    { name: 'tempo FF', edits: [{ row: 4, effTyp: 0xff, eff: 60 }], out: 24 },
    { name: 'lines per beat FE 0n', edits: [{ row: 4, effTyp: 0xfe, eff: 0x03 }], out: 24 },
    { name: 'loop FE Bn', edits: [{ row: 4, effTyp: 0xfe, eff: 0xb0 }, { row: 12, effTyp: 0xfe, eff: 0xb3 }], out: 24 },
    { name: 'loop from the song start, then another', edits: [{ row: 6, effTyp: 0xfe, eff: 0xb2 }, { row: 12, effTyp: 0xfe, eff: 0xb1 }], out: 24 },
    { name: 'row delay FE Dn and FE Fn', edits: [{ row: 4, effTyp: 0xfe, eff: 0xd9 }, { row: 8, effTyp: 0xfe, eff: 0xff }], out: 24 },
    { name: 'faster tempo FF', edits: [{ row: 4, effTyp: 0xff, eff: 250 }], out: 24 },
    { name: 'more lines per beat FE 0n', edits: [{ row: 4, effTyp: 0xfe, eff: 0x0c }], out: 24 },
    { name: 'row delay FE Dn before a plain end', edits: [{ row: 4, effTyp: 0xfe, eff: 0xd9 }] },
    { name: 'loop after a slower tempo', edits: [{ row: 4, effTyp: 0xff, eff: 60 }, { row: 8, effTyp: 0xfe, eff: 0xb0 }, { row: 12, effTyp: 0xfe, eff: 0xb3 }], out: 24 },
    { name: 'break F2', edits: [{ row: 4, effTyp: 0xf2, eff: 8 }, { row: 16, effTyp: 0xff, eff: 250 }] },
    { name: 'jump back F3', edits: [{ row: 20, effTyp: 0xf3, eff: 0 }], repeat: true },
    { name: 'a tweak row is no command', edits: [{ row: 4, effTyp: 0xf3, eff: 0, effTyp2: 0x79, eff2: 1 }, { row: 5, effTyp: 0xff, eff: 20, effTyp2: 0x79, eff2: 1 }], out: 24 },
  ];
  it.each(CASES)('$name', async ({ name, edits, out, repeat }) => {
    const bytes = await built(out === undefined ? edits : [...edits, await OUT(out)]);
    const player = await playerSeconds(bytes, repeat);
    const song = await parse(bytes);
    console.log(`[psycletime] ${name}: shown ${shown(song).toFixed(3)} s, player ${player.toFixed(3)} s`);
    expect(Math.abs(shown(song) - player)).toBeLessThan(0.05);
  }, 600_000);

  // No song with extra ticks is known: this is acidate.psy with the two header fields a newer Psycle writes (psy3loader.c, SNGI version 2).
  const withTicks = (bytes: Uint8Array, ticksPerBeat: number, extra: number): Uint8Array => {
    const at = bytes.findIndex((_, i) => String.fromCharCode(...bytes.subarray(i, i + 4)) === 'SNGI');
    const old = new DataView(bytes.buffer, bytes.byteOffset);
    expect(old.getUint32(at + 4, true)).toBe(0);
    const size = old.getUint32(at + 8, true), end = at + 12 + size;
    const out = new Uint8Array(bytes.length + 9);
    out.set(bytes.subarray(0, end));
    out.set(bytes.subarray(end), end + 9);
    const v = new DataView(out.buffer);
    v.setUint32(at + 4, 2, true);
    v.setUint32(at + 8, size + 9, true);
    v.setInt32(end + 1, ticksPerBeat, true); // the byte before it: no shared track names
    v.setInt32(end + 5, extra, true);
    return out;
  };
  // the player's rule: ticks / (ticks + extra x 8 lines per beat)
  it.each([
    { ticks: 24, extra: 0, slower: 1, edits: [] },
    { ticks: 24, extra: 1, slower: 32 / 24, edits: [] },
    { ticks: 48, extra: 3, slower: 72 / 48, edits: [] },
    { ticks: 24, extra: 1, slower: 32 / 24, edits: [{ row: 4, effTyp: 0xff, eff: 60 }] },
    { ticks: 24, extra: 1, slower: 32 / 24, edits: [{ row: 4, effTyp: 0xfe, eff: 0x03 }, { row: 20, effTyp: 0xf3, eff: 1 }] },
  ])('plays $extra extra ticks on $ticks $slower times as long', async ({ ticks, extra, slower, edits }) => {
    const plain = await built(edits);
    const bytes = withTicks(plain, ticks, extra);
    const player = await playerSeconds(bytes);
    const song = await parse(bytes);
    const base = await playerSeconds(plain);
    console.log(`[psycletime] ${extra} extra on ${ticks}, ${edits.length} commands: shown ${shown(song).toFixed(3)} s, player ${player.toFixed(3)} s, without ${base.toFixed(3)} s`);
    // a jump waits for the next newline, which extra ticks move to another row
    if (!edits.some((e) => e.effTyp === 0xf3)) expect(player / base).toBeCloseTo(slower, 2);
    expect(Math.abs(shown(song) - player)).toBeLessThan(0.05);
    expect((song.initialSpeed * 2.5) / song.initialBPM).toBeCloseTo(0.06 * slower, 2);
  }, 600_000);

  it('ends the count of a loop that never ends', async () => {
    // three lines per beat take the jump of row 5 after row 6, so each loop command starts the other again
    const song = await parse(await built([{ row: 0, effTyp: 0xfe, eff: 0x03 }, { row: 4, effTyp: 0xfe, eff: 0xb0 }, { row: 5, effTyp: 0xfe, eff: 0xb1 }, { row: 6, effTyp: 0xfe, eff: 0xb1 }]));
    const walk = psycleRows(song);
    let rows = 0;
    let step = walk.next();
    for (; !step.done && rows < 1000; step = walk.next()) rows++;
    expect(step).toEqual({ done: true, value: { pos: 0, row: expect.any(Number) } });
    expect(rows).toBeLessThan(20);
  });

  it('goes to the row the player is on at a time after a tempo command', async () => {
    const song = await parse(await built([{ row: 4, effTyp: 0xff, eff: 60 }]));
    // 4 rows of 60 ms, then rows of 125 ms
    expect(songStateAtMs(song, 4 * 60 + 2.5 * 125)).toEqual({ songPos: 0, pattPos: 6, speed: 3, bpm: 60 });
  });
});

describe('a tweak row in a channel without a second effect column', () => {
  beforeEach(() => useTrackerStore.getState().reset());
  it('is typed and saved once the channel has two effect columns', async () => {
    const song = await parse(file('acidate.psy'));
    const store = useTrackerStore.getState();
    store.loadPatterns(song.patterns, song.songPositions);
    const p = song.songPositions[0];
    const ch = song.patterns[p].channels.findIndex((c) => c.channelMeta?.effectCols === 1 && !c.rows[4].note && !c.rows[4].instrument && !c.rows[4].effTyp);
    expect(ch).toBeGreaterThanOrEqual(0);
    store.setChannelEffectCols(ch, 2); // channel menu, Effect Columns
    store.setCurrentPattern(p);
    store.setCell(ch, 4, { effTyp: 0x12, eff: 0x34, effTyp2: 0x79, eff2: 3 });
    const patterns = useTrackerStore.getState().patterns;
    expect(patterns.every((x) => x.channels[ch].channelMeta?.effectCols === 2)).toBe(true);
    const { data, warnings } = await cpsycleEdited(file('acidate.psy'), patterns);
    expect(warnings).toEqual([]);
    expect((await cpsycleGrid(data)).patterns[p][4][ch]).toMatchObject({ note: 0, effTyp: 0x12, eff: 0x34, effTyp2: 0x79, eff2: 3 });
  });
});

/**
 * A klystrack song with a Skip Pattern command (2D00) played other rows than the grid showed: the grid went on with the
 * skipped rows, and drew the other channels in line with the song row although the player lets them run on behind it.
 *
 * No song on disk uses the command, so real songs get it typed into one step and are saved by the real engine. The file is
 * then played by the real player and every reading is compared with the grid, the playhead and the number of rows.
 */
import { readFileSync } from 'node:fs';
import { beforeAll, describe, expect, it } from 'vitest';
import { startWorklet } from './workletHarness';
import { loadKlysNodeHost, type KlysNodeHost } from './helpers/klysNodeHost';
import { klysTransform, type KlysSongData } from '@/engine/klystrack/KlysEngine';
import { klysNativeWithSongData } from '@/engine/klystrack/klysSongData';
import { klysNoteToTracker, projectKlysSong } from '@/engine/klystrack/klysTrackerProjection';
import { reorderKlysSong } from '@/engine/klystrack/klysOrder';
import { klysCellAt, klysSequenceSteps, klysSkipNotice, klysStepIndexAt } from '@/components/klystrack/klysAdapter';
import { parseKlystrack } from '@/lib/import/formats/KlysParser';
import type { KlysNativeData } from '@/types/tracker';

const OCEAN = 'public/data/songs/klystrack/Ocean Loader III.kt';
const STARCHIPS = 'public/StarChips.kt';
const SKIP = 0x2D00;
const read = (name: string) => new Uint8Array(readFileSync(name));
let host: KlysNodeHost;
beforeAll(async () => { host = await loadKlysNodeHost(); }, 60_000);

async function nativeOf(file: Uint8Array): Promise<KlysNativeData> {
  const buffer = file.slice().buffer;
  const w = await startWorklet('klystrack', 'Klystrack', klysTransform);
  await w.send({ type: 'loadSong', buffer: buffer.slice(0) });
  const data = (w.posted as unknown as { type?: string }[]).find((m) => m.type === 'songData') as unknown as KlysSongData;
  return klysNativeWithSongData(parseKlystrack(buffer).klysNative!, data);
}

/** The song with `command` in the step each [channel, song row] plays. */
async function withCommands(name: string, at: [number, number][], command = SKIP): Promise<{ file: Uint8Array; native: KlysNativeData }> {
  const native = await nativeOf(read(name));
  host.load(read(name));
  for (const [ch, row] of at) {
    const cell = klysCellAt(native, ch, row)!;
    const s = native.patterns[cell.patternIdx].steps[cell.stepIdx];
    host.setStep(cell.patternIdx, cell.stepIdx, s.note, s.instrument, s.ctrl, s.volume, command);
  }
  const file = host.serialize();
  return { file, native: await nativeOf(file) };
}

/** Play one pass: per song row, its last reading before the next row's first tick. */
function play(file: Uint8Array, native: KlysNativeData): Map<number, { pattern: number; step: number }[]> {
  host.load(file);
  const rows = new Map<number, { pattern: number; step: number }[]>();
  let now = host.status();
  for (let i = 0; i < native.songLength * 100; i++) {
    host.renderPeak(200); // well under a tick
    const last = now;
    now = host.status();
    if (now.row === last.row) continue;
    rows.set(last.row, last.channels);
    if (now.row < last.row) return rows;
  }
  throw new Error('the song did not end');
}

/** Rows where the grid differs from the player, and how many rows each has. */
function compare(file: Uint8Array, native: KlysNativeData) {
  const steps = klysSequenceSteps(native);
  const { patterns } = projectKlysSong(native);
  const played = play(file, native);
  const wrong: number[] = [];
  for (const [row, channels] of played) {
    const pos = klysStepIndexAt(steps, row);
    const line = row - steps[pos];
    const same = line < patterns[pos].length && channels.every(({ pattern, step }, ch) => {
      const cell = klysCellAt(native, ch, row);
      // A channel that plays nothing reports pattern 0.
      const engine = cell ? cell.patternIdx === pattern && cell.stepIdx === step : pattern === 0;
      return engine && patterns[pos].channels[ch].rows[line].note === (cell ? klysNoteToTracker(host.getStep(pattern, step).note) : 0);
    });
    if (!same) wrong.push(row);
  }
  return { wrong, played: played.size, shown: patterns.reduce((n, p) => n + p.length, 0) };
}

const CASES: { name: string; song: string; at: (n: KlysNativeData) => [number, number][] }[] = [
  { name: 'one channel skips', song: OCEAN, at: () => [[0, 5]] },
  { name: 'two channels skip on one row and the jumps add up', song: OCEAN, at: () => [[0, 5], [1, 5]] },
  { name: 'one channel skips', song: STARCHIPS, at: (n) => [[Array.from({ length: n.channels }, (_, c) => c).find((c) => klysCellAt(n, c, 20) && klysCellAt(n, c, 25))!, 20]] },
];

describe('klystrack Skip Pattern', () => {
  for (const { name, song, at } of CASES) {
    it(`${name}: grid, playhead and length follow the player (${song})`, { timeout: 200_000 }, async () => {
      const { file, native } = await withCommands(song, at(await nativeOf(read(song))));
      const r = compare(file, native);
      console.log(name, song, 'rows', native.songLength, 'played', r.played, 'shown', r.shown, 'wrong', r.wrong.length);
      expect(r.played).toBeLessThan(native.songLength);
      expect(r.wrong).toEqual([]);
      expect(r.shown).toBe(r.played);
      expect(klysSkipNotice(native)).toMatch(new RegExp(`^${native.songLength - r.played} rows never play`));
    });
  }

  it('Loop Pattern repeats the pattern in the grid as the player does', { timeout: 120_000 }, async () => {
    const { file, native } = await withCommands(OCEAN, [[0, 5]], 0x0D02);
    const r = compare(file, native);
    expect(r.wrong).toEqual([]);
    expect(r.shown).toBe(r.played);
  });

  it('an order edit is saved so that the player plays it, or refused by name', { timeout: 400_000 }, async () => {
    const { file, native } = await withCommands(OCEAN, [[0, 5]]);
    const { patterns } = projectKlysSong(native);
    const all = patterns.map((_, i) => i);
    const notes = (n: KlysNativeData) => { const p = projectKlysSong(n).patterns; return p.flatMap((x) => x.channels[0].rows.map((_, r) => x.channels.map((c) => c.rows[r].note))); };
    const results = all.map((i) => ({ order: [...all.slice(0, i + 1), ...all.slice(i)], next: reorderKlysSong(native, [...all.slice(0, i + 1), ...all.slice(i)]) }));
    const refused = results.flatMap(({ next }) => ('refused' in next ? [next.refused] : []));
    for (const why of refused) expect(why).toMatch(/Skip Pattern|two speeds/);
    const taken = results.filter(({ next }) => !('refused' in next));
    console.log('order edits taken', taken.length, 'refused', refused.length);
    expect(taken.length).toBeGreaterThan(0);
    for (const { order, next } of taken.slice(0, 2)) {
      if ('refused' in next) continue;
      host.load(file);
      host.setSequences(next);
      const saved = host.serialize();
      const edited = await nativeOf(saved);
      expect(compare(saved, edited).wrong).toEqual([]);
      expect(notes(edited)).toEqual(order.flatMap((p) => patterns[p].channels[0].rows.map((_, r) => patterns[p].channels.map((c) => c.rows[r].note))));
    }
  });

  it('saving the same song twice gives the same bytes', { timeout: 60_000 }, () => {
    host.load(read(STARCHIPS));
    const first = host.serialize();
    host.load(read(OCEAN)); // other heap contents
    host.renderPeak(4000);
    host.serialize();
    for (let i = 0; i < 5; i++) {
      host.load(read(STARCHIPS));
      expect(Buffer.compare(host.serialize(), first), `save ${i + 2}`).toBe(0);
      host.renderPeak(3000 + i * 777);
    }
  });
});

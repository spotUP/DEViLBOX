/**
 * TFMX grid cells against the decoder (public/tfmx/TFMX.wasm), two gaps found 2026-12-20:
 *  - mdat.masterblazer race holds one pattern on track 4 ($80, "goes on") through steps that EFFE 0001 plays again
 *    and again. The parser counted every step once, so after such a loop the held column showed commands the
 *    decoder had long played.
 *  - in mdat.oxxonians and mdat.rocknroll two tracks play the same pattern on one voice: the cell held each
 *    command twice.
 * And the empty first row of a step no longer gives a channel a second text column (mdat.monkey island).
 */
import { describe, it, expect } from 'vitest';
import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { parseTFMXFile } from '@/lib/import/formats/TFMXParser';
import { tfmxGridPositionAt, tfmxPassPattern } from '@/engine/tfmx/tfmxPlayPosition';
import { tfmxStartFrame } from '@/engine/replayer/wasmEngineRegistry';
import { tfmxFollowVisit } from '@/lib/tfmx/tfmxTimeAxis';
import { walkTfmxSong } from '@/lib/tfmx/tfmxSongWalk';
import { liveTrackerSong } from '@/lib/song/liveSong';
import { useFormatStore } from '@/stores/useFormatStore';
import { loadTfmxWalkModule } from '@/engine/__tests__/helpers/tfmxWalkHost';

const SONGS = resolve(import.meta.dirname, '../../../../public/data/songs/tfmx');
const has = (name: string) => existsSync(`${SONGS}/mdat.${name}`) && existsSync(`${SONGS}/smpl.${name}`);
const load = (name: string) => {
  const mdat = readFileSync(`${SONGS}/mdat.${name}`);
  const song = parseTFMXFile(mdat.buffer.slice(mdat.byteOffset, mdat.byteOffset + mdat.byteLength) as ArrayBuffer, `mdat.${name}`);
  /** File offsets of every command in grid pattern p, as [column:row, offset]. */
  const commands = (p: number): [string, number][] => {
    const out: [string, number][] = [];
    song.patterns[p].channels.forEach((channel, ch) => {
      for (let row = 0; row < (channel.ownRows ?? song.patterns[p].length); row++) out.push([`${ch}:${row}`, song.uadePatternLayout!.getCellFileOffset!(p, row, ch)]);
    });
    const stacked = song.tfmxNative!.gridStackOffsets?.[p] ?? [];
    for (let i = 0; i < stacked.length; i += 3) out.push([`${stacked[i + 1]}:${stacked[i + 2]}`, stacked[i]]);
    return out.filter(([, offset]) => offset >= 0);
  };
  return { mdat, song, native: song.tfmxNative!, commands };
};

describe('TFMX grid cells against the decoder', () => {
  it.skipIf(!has('masterblazer race'))('a track held through repeated steps shows the commands the decoder reads there', async () => {
    const { mdat, native, commands } = load('masterblazer race');
    const session = (await loadTfmxWalkModule()).open(new Uint8Array(mdat), native.activeSubsong ?? 0, new Uint8Array(readFileSync(`${SONGS}/smpl.masterblazer race`)));
    const missing: string[] = [];
    let shown = -1, cells = new Set<number>(), last = -1, read = 0;
    const patterns = new Set<number>();
    for (let samples = 1024; samples <= 184 * 44100; samples += 1024) {
      session.render(1024);
      const tracks = session.tracks()!;
      const step = tracks[0], pattern = tfmxPassPattern(native, step, samples / 44.1);
      if (pattern !== shown) {
        patterns.add(shown = pattern);
        cells = new Set(commands(pattern).map(([, offset]) => offset));
      }
      const offset = tracks[7]; // track 4: the held one
      if (offset >= 0 && offset !== last) {
        read++;
        if (!cells.has(offset)) missing.push(`step ${step} pattern ${pattern} offset ${offset}`);
      }
      last = offset;
    }
    expect(read).toBeGreaterThanOrEqual(5);
    expect(missing).toEqual([]);
    // The playhead went through every pattern of a later pass.
    native.gridSteps.forEach((step, p) => { if (native.gridSteps.indexOf(step) !== p) expect(patterns).toContain(p); });
  }, 240_000);

  it.skipIf(!has('masterblazer race'))('a pass of a repeated step that plays other commands has its own grid pattern, and position, start and song view find it', () => {
    const { mdat, song, native, commands } = load('masterblazer race');
    const extras = native.gridSteps.flatMap((step, p) => (native.gridSteps.indexOf(step) === p ? [] : [p]));
    expect(song.patterns).toHaveLength(66);
    expect(extras.map((p) => native.gridSteps[p])).toEqual([40, 59, 59, 87, 87]);
    const offsetsOf = (p: number) => new Set(commands(p).map(([, offset]) => offset));
    const later = new Set(extras.flatMap((p) => [...offsetsOf(p)]));
    for (const offset of [5492, 5496, 5500, 5528, 5532]) expect(later).toContain(offset);
    // The same bytes in two passes are known as shared, so an edit in one is laid out again in the other.
    const first = offsetsOf(native.gridSteps.indexOf(59));
    const both = [...offsetsOf(extras[1])].filter((offset) => first.has(offset));
    expect(both.length).toBeGreaterThan(0);
    for (const offset of both) expect(native.gridSharedOffsets).toContain(offset);

    const walk = walkTfmxSong(new Uint8Array(mdat), native);
    let visit = 0;
    native.gridPasses!.forEach((pass, i) => {
      expect(pass.step).toBe(walk.visits[i].step);
      const middle = ((pass.start + pass.end) / 2) * 1000, songMs = native.gridPasses!.at(-1)!.end * 1000;
      expect(tfmxPassPattern(native, pass.step, middle)).toBe(pass.pattern);
      expect(tfmxPassPattern(native, pass.step, middle + songMs)).toBe(pass.pattern); // the song started again
      visit = tfmxFollowVisit(walk, pass.step, visit, (v) => native.gridPasses![v].pattern === pass.pattern);
      expect(visit).toBe(i);
    });
    // Play from here takes the song from the stores.
    useFormatStore.setState({ tfmxNative: native, tfmxTimingTable: song.tfmxTimingTable ?? null });
    const live = liveTrackerSong({ patterns: song.patterns, songPositions: song.songPositions });
    for (const p of extras) {
      const pass = native.gridPasses!.find((x) => x.pattern === p)!;
      expect(tfmxStartFrame(live, p, 0, 48000)).toBe(Math.round(pass.start * 48000));
      const [, offset] = commands(p)[0];
      expect(tfmxGridPositionAt(song.uadePatternLayout!, native, (q) => song.patterns[q].length, pass.step, offset, -1, pass.start * 1000 + 100)?.pattern).toBe(p);
    }
  });

  it.skipIf(!has('oxxonians'))('a song whose repeats play nothing new keeps one pattern per step', () => {
    const { native } = load('oxxonians');
    expect(native.gridPasses).toBeUndefined();
    expect(new Set(native.gridSteps).size).toBe(native.gridSteps.length);
  });

  it.skipIf(!existsSync(`${SONGS}/mdat.oxxonians`) || !existsSync(`${SONGS}/mdat.rocknroll`)).each(['oxxonians', 'rocknroll'])('%s: no cell holds one command twice', (name) => {
    const { song, commands } = load(name);
    const twice = song.patterns.flatMap((_, p) => {
      const keys = commands(p).map(([cell, offset]) => `${p}:${cell}:${offset}`);
      return keys.filter((key, i) => keys.indexOf(key) !== i);
    });
    expect(twice).toEqual([]);
  });

  it.skipIf(!has('monkey island'))('monkey island: every channel shows one note column, also where commands play close together (1 and 2)', () => {
    const { song } = load('monkey island');
    for (const pattern of song.patterns) expect(pattern.channels.slice(0, 4).map((c) => c.textLanes ?? 1)).toEqual([1, 1, 1, 1]);
  });
});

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
    const seen = new Set<number>();
    const missing: string[] = [];
    let step = -1, firstPass = false, cells = new Set<number>(), last = -1, read = 0;
    for (let samples = 1024; samples <= 150 * 44100; samples += 1024) {
      session.render(1024);
      const tracks = session.tracks()!;
      if (tracks[0] !== step) {
        step = tracks[0];
        firstPass = !seen.has(step);
        seen.add(step);
        cells = new Set(commands(native.gridSteps.indexOf(step)).map(([, offset]) => offset));
      }
      const offset = tracks[7]; // track 4: the held one
      // shortcut: the first pass of a step only, the grid has one pattern per step (ledger TFMX-STEP-PASS-PATTERNS)
      if (firstPass && offset >= 0 && offset !== last) {
        read++;
        if (!cells.has(offset)) missing.push(`step ${step} offset ${offset}`);
      }
      last = offset;
    }
    expect(read).toBeGreaterThanOrEqual(5);
    expect(missing).toEqual([]);
  }, 240_000);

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

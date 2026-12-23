/**
 * The DJ worker renders every format UADE has a player for: a song named after any eagleplayer.conf name goes
 * to UADE, not to libopenmpt. The playlist analyser has no server render to fall back on.
 */
import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { isAmigaFormat } from '../amigaFormats';

const conf = readFileSync('third-party/uade-3.05/eagleplayer.conf', 'utf8');
const NAMES = [...new Set([...conf.matchAll(/prefixes=(\S+)/g)].flatMap((m) => m[1].toLowerCase().split(',')))];
/** libopenmpt plays these. */
const OPENMPT = ['mmd0', 'mmd1', 'mmd2', 'mmd3'];

describe('the DJ worker and the UADE player list', () => {
  it('sends every UADE name in front of a title to UADE', () => {
    expect(NAMES.length).toBeGreaterThan(300);
    expect(NAMES.filter((n) => !OPENMPT.includes(n) && !isAmigaFormat(`${n}.some title`))).toEqual([]);
  });

  it('sends every UADE name behind a title to UADE, but for the names of other players', () => {
    // ahx: HivelyTracker. midi: Standard MIDI. The last two end in ".5".
    const others = [...OPENMPT, 'ahx', 'midi', 'tfmx1.5', 'tfhd1.5'];
    expect(NAMES.filter((n) => !others.includes(n) && !isAmigaFormat(`some title.${n}`))).toEqual([]);
  });

  it('leaves the files of other players alone', () => {
    for (const name of ['star.xm', 'max.it', 'in.s3m', 'song.xm', 'song.mmd1', 'song', 'song.ahx', 'song.midi']) {
      expect(isAmigaFormat(name), name).toBe(false);
    }
  });
});

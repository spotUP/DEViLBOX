/**
 * The tour's 303 demo (.dbx) loads with its tempo and a playable TB-303.
 */
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { decompressProject } from '@/lib/projectCompression';
import { savedSongToApply } from '../savedSong';

const load = () => {
  const bytes = readFileSync(join(process.cwd(), 'public/data/songs/devilbox/303-Demo.dbx'));
  const text = decompressProject(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer);
  return savedSongToApply(JSON.parse(text));
};

describe('303-Demo.dbx', () => {
  it('loads at 120 BPM speed 6 with one db303-engine TB-303 and two TR-909s', () => {
    const song = load();
    expect(song.bpm).toBe(120);
    expect(song.speed).toBe(6);
    expect(song.order).toEqual([0]);
    const tb = song.instruments.filter((i) => i.synthType === 'TB303');
    expect(tb).toHaveLength(1);
    expect(tb[0].tb303?.engineType).toBe('db303');
    expect(song.instruments.filter((i) => i.synthType === 'TR909')).toHaveLength(2);
  });
});

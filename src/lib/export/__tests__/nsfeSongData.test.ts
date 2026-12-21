/** The NSFe export holds the song as FamiStudio data with the engine's NSF entry points, not a register recording. */
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { parseFurnaceSong } from '../../import/formats/FurnaceSongParser';
import { buildFamistudioRom, famistudioPlayerName, furnaceToFamistudio, type FamistudioMeta } from '../nes/famistudioSong';
import { buildNsfe } from '../nes/nsfe';

const ROOT = path.resolve(__dirname, '../../../..');
const DIR = path.join(ROOT, 'public/nes/famistudio');

function chunks(b: Uint8Array): Record<string, Uint8Array> {
  const v = new DataView(b.buffer, b.byteOffset, b.byteLength);
  const out: Record<string, Uint8Array> = {};
  for (let i = 4; i < b.length;) {
    const n = v.getUint32(i, true);
    out[String.fromCharCode(...b.subarray(i + 4, i + 8))] = b.subarray(i + 8, i + 8 + n);
    i += 8 + n;
  }
  return out;
}

async function build(name: string) {
  const buf = readFileSync(path.join(ROOT, `public/data/songs/furnace/nes/${name}.fur`));
  const song = furnaceToFamistudio(await parseFurnaceSong(buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength) as ArrayBuffer));
  const player = famistudioPlayerName(song);
  const meta: FamistudioMeta = JSON.parse(readFileSync(path.join(DIR, `${player}.json`), 'utf8'));
  const rom = buildFamistudioRom(new Uint8Array(readFileSync(path.join(DIR, `${player}.nes`))), meta, song, { title: name });
  return { song, meta, rom, c: chunks(buildNsfe(rom, meta, song, { title: name })) };
}

describe('NSFe export holds song data', () => {
  it('writes a 32 KB song flat at $8000 with the engine entry points (Famitune1)', async () => {
    const { song, meta, c } = await build('Famitune1');
    expect(c.INFO[0] | (c.INFO[1] << 8)).toBe(0x8000);
    expect(c.INFO[2] | (c.INFO[3] << 8)).toBe(meta.nsfInitAddr);
    expect(c.INFO[4] | (c.INFO[5] << 8)).toBe(meta.nsfPlayAddr);
    expect([...c.INFO.subarray(6)]).toEqual([0, 1, 1, 0]); // NTSC, VRC6, one song
    expect(c.BANK).toBeUndefined();
    expect(c.DATA.length).toBe(0x8000);
    expect(Buffer.from(c.DATA.subarray(0, song.music.length)).equals(Buffer.from(song.music))).toBe(true);
  });
  it('maps the 4 KB page of $8000 for music past 16 KB (Future_Re-ference)', async () => {
    const { song, c } = await build('Future_Re-ference');
    expect(c.DATA.length).toBe(0x20000);
    expect([...c.BANK]).toEqual([24, 25, 26, 27, 28, 29, 30, 31]);
    expect(Buffer.from(c.DATA.subarray(22 * 0x1000, 22 * 0x1000 + song.music.length)).equals(Buffer.from(song.music))).toBe(true); // $6000 image
  });
  it('states the length of the song with its loop played twice', async () => {
    const { song, meta, rom, c } = await build('Famitune1');
    const ms = new DataView(c.time.buffer, c.time.byteOffset).getInt32(0, true);
    expect(c.time.length).toBe(4);
    const lastRow = song.rowFrames!.at(-1)!.at(-1)!;
    expect(ms).toBeGreaterThan(lastRow * 1000 / 60.0988); // past the first pass
    expect(ms).toBeLessThanOrEqual(2 * (lastRow + 60) * 1000 / 60.0988);
    // The same frame count per region: the console rate, not a flat 60 or 50.
    const length = (pal: boolean) => { const t = chunks(buildNsfe(rom, meta, { chip: song.chip, pal, twoPassFrames: 3000 }, { title: 'x' })).time; return new DataView(t.buffer, t.byteOffset).getInt32(0, true); };
    expect([length(false), length(true)]).toEqual([49918, 59992]);
  });
  it('refuses FDS songs and player images without NSF entry points', async () => {
    const { song, meta, rom } = await build('Famitune1');
    expect(() => buildNsfe(rom, meta, { ...song, chip: 'fds' }, { title: 'x' })).toThrow(/FDS/);
    expect(() => buildNsfe(rom, { ...meta, nsfInitAddr: undefined }, song, { title: 'x' })).toThrow(/entry points/);
  });
});

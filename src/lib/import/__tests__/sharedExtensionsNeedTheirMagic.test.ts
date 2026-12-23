/**
 * `.dat`, `.dsm` and `.fmt` are extensions other programs use too. The jukebox offered an AdLib
 * instrument bank as the Paul Robotham song, an assembler listing as the DSM song, another editor's
 * files as FM Tracker and a 7-Zip archive as the UFO song; all failed to load.
 */
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'fs';
import { resolve } from 'path';
import { detectFormatFromContent } from '@/lib/import/FormatRegistry';

const song = (path: string): Uint8Array => new Uint8Array(readFileSync(resolve('public/data/songs', path)));
const text = (s: string): Uint8Array => new TextEncoder().encode(s.padEnd(64, '\0'));

describe('.dat, .dsm, .fmt and .7z are classified by their bytes', () => {
  it('a real Paul Robotham song keeps its format; an instrument bank is no song', () => {
    expect(detectFormatFromContent('dawnpatrol-sad.dat', song('paul-robotham/dawnpatrol-sad.dat'))?.key).toBe('paulRobotham');
    expect(detectFormatFromContent('insts.dat', song("ad-lib/Ken's AdLib Music/Ken Silverman/insts.dat"))).toBeNull();
  });

  it('Surprise! AdLib Tracker under .dat goes to AdPlug', () => {
    expect(detectFormatFromContent('praises.dat', song('ad-lib/Surprise! AdLib Tracker/Karl Sommer/praises.dat'))?.key).toBe('adplug');
  });

  it('an assembler listing named .dsm is no song; the three DSM headers are', () => {
    expect(detectFormatFromContent('a.dsm', text('; sound effects\r\n ORG 8000H'))).toBeNull();
    expect(detectFormatFromContent('a.dsm', text('RIFF\x01\x01\x01\x01DSMF'))?.key).toBe('dsm');
    expect(detectFormatFromContent('a.dsm', text('DSMF'))?.key).toBe('dsm');
    expect(detectFormatFromContent('a.dsm', text('DSm\x1a\x20'))?.key).toBe('dsm');
  });

  it('only Davey W Taylor\'s FM Tracker files go to libopenmpt; the FMTRK editor is AdPlug\'s', () => {
    expect(detectFormatFromContent('fm dance.fmt', song('fm-tracker/fm dance.fmt'))?.key).toBe('fmTracker');
    const other = song('ad-lib/FM Tracker/Morten Stenshorne/conquest of paradise (vangelis).fmt');
    expect(detectFormatFromContent('conquest.fmt', other)?.key).toBe('adplug');
  });

  it('a 7-Zip archive is no song, whatever format prefix its name carries', () => {
    const archive = new Uint8Array(64);
    archive.set([0x37, 0x7a, 0xbc, 0xaf, 0x27, 0x1c]);
    expect(detectFormatFromContent('UFO.7z', archive)).toBeNull();
  });
});

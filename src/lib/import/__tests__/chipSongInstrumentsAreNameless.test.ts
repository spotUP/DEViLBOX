/**
 * Owner rule: an instrument whose name the file does not store is ''. Chip logs and rips store none, yet these parsers
 * listed "OPM FM", "ADPCM", "POKEY 1" or "CoSo 3" as if the author had typed them (2026-12-23).
 */
import { readFileSync } from 'node:fs';
import { basename, join } from 'node:path';
import { describe, it, expect } from 'vitest';
import { parseBeathovenSynthesizerFile } from '../formats/BeathovenSynthesizerParser';
import { parseFmplayerFile } from '../formats/FmplayerParser';
import { parseVGMFile } from '../formats/VGMParser';
import { parseModuleToSong } from '../parseModuleToSong';

const SONGS = 'public/data/songs';

describe('instruments the file does not name are nameless', () => {
  it('VGM with every chip the header can name', async () => {
    const buf = new ArrayBuffer(0x101);
    const view = new DataView(buf);
    new Uint8Array(buf).set([0x56, 0x67, 0x6d, 0x20]);
    view.setUint32(0x08, 0x161, true);
    view.setUint32(0x34, 0x100 - 0x34, true);
    for (const clock of [0x0c, 0x10, 0x2c, 0x30, 0x44, 0x48, 0x4c, 0x50, 0x5c, 0x74]) view.setUint32(clock, 3579545, true);
    new Uint8Array(buf)[0x100] = 0x66;
    const song = await parseVGMFile(buf, 'chips.vgm');
    expect(song.instruments.length).toBeGreaterThanOrEqual(9);
    expect(song.instruments.map((i) => i.name).filter(Boolean)).toEqual([]);
  });

  it('FMP keeps its channel names and has nameless instruments', () => {
    const song = parseFmplayerFile(new ArrayBuffer(256), 'song.ozi');
    expect(song.instruments).toHaveLength(11);
    expect(song.instruments.map((i) => i.name).filter(Boolean)).toEqual([]);
    expect(song.patterns[0].channels[10].name).toBe('ADPCM');
  });

  it('Beathoven Synthesizer', () => {
    const file = new Uint8Array(readFileSync(join(SONGS, 'beathoven-synthesizer/beathoven_smallest.bss')));
    const song = parseBeathovenSynthesizerFile(file.buffer, 'beathoven_smallest.bss');
    expect(song.instruments.length).toBeGreaterThan(0);
    expect(song.instruments.map((i) => i.name).filter(Boolean)).toEqual([]);
  });

  it.each([
    'ay-amadeus/aztec theme.amad',
    's98/carat-01.s98',
    'sap/amaurote.sap',
    'sndh/2spaces/1flight.snd',
    'ad-lib/DOSBox/_unknown/samurai.dro',
    'earache/skythebest.ea',
    'hippel-coso/prehistoric_tale.hipc',
    'hippel-st/crown arabia.hst',
    'howie-davies/blazing thunder.hd',
    'pierre-adane-packer/Ivanhoe_ivanhoe - bonus.pap',
    'silmarils/silmarils_smallest.mok',
    'scumm/zaktitle.scumm',
    'studio-pixel---piyopiyo/obj0176-1.pmd',
    "digital-sonix-and-chrome/dragon'sbreath_fanfares.dsc",
    "sound-master/rackney'sisland 4.sm",
    'tfmx/mdat.acieed1',
    'fredmon/fireworks ii.fred',
    'fredmon/rebels.fred',
  ])('%s', async (path) => {
    const song = await parseModuleToSong(new File([new Uint8Array(readFileSync(join(SONGS, path)))], basename(path)));
    expect(song.instruments.length).toBeGreaterThan(0);
    expect(song.instruments.map((i) => i.name).filter((n) => n.trim())).toEqual([]);
  }, 60_000);
});

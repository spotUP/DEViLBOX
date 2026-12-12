/** Export dialog "Scroll text": appended to each native player's scroller, in the target's charset. */
import { afterEach, describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { romScrollText, setRomScrollText } from '../romScrollText';
import { nesScrollText } from '../nes/nesCartridge';
import { adfScrollBytes } from '../amiga/adfExport';
import { buildVectrexPt3Cartridge, type VectrexPlayer } from '../vectrex/vectrexCartridge';
import { psidToC64Prg } from '../c64/psidPrg';
import { sidInfoText } from '../c64/c64Export';
import type { DeepSIDFileInfo } from '../../sid/composerApi';

const ascii = (b: Uint8Array): string => String.fromCharCode(...b);
const find = (hay: Uint8Array, needle: number[]): boolean => hay.some((_, i) => needle.every((v, j) => hay[i + j] === v));

describe('ROM scroll text', () => {
  afterEach(() => setRomScrollText(''));

  it('appends the custom text to the base, or leaves the base alone when empty', () => {
    expect(romScrollText('TITLE')).toBe('TITLE');
    setRomScrollText('  greets\n to all ');
    expect(romScrollText('TITLE')).toBe('TITLE   greets to all');
    expect(romScrollText('')).toBe('greets to all');
  });

  it('NES / SMS / Game Boy scroller: upper case in the 0x20-0x5F font, cut 32 bytes before the end', () => {
    setRomScrollText('hello {world}');
    const b = nesScrollText('song', { author: 'me' }, 256);
    expect(ascii(b)).toContain('SONG - ME   HELLO  WORLD ');
    setRomScrollText('x'.repeat(400));
    expect(ascii(nesScrollText('song', {}, 256).subarray(224))).toBe(' '.repeat(32));
  });

  it('Amiga disk scroller: slot is base NUL custom NUL, printable ASCII, both NULs inside the slot', () => {
    expect(ascii(adfScrollBytes('tune.mod', 'protracker', 64))).toBe('tune  protracker'.padEnd(64, '\0'));
    setRomScrollText('Greets é');
    expect(ascii(adfScrollBytes('tune.mod', 'protracker', 64))).toBe('tune  protracker\0Greets ?'.padEnd(64, '\0'));
    setRomScrollText('x'.repeat(400));
    const b = adfScrollBytes('tune.mod', 'protracker', 64);
    expect(ascii(b)).toBe(`tune  protracker\0${'x'.repeat(46)}\0`);
    const long = adfScrollBytes('y'.repeat(100), 'f', 64);
    expect(long.indexOf(0)).toBe(62);
    expect(long[63]).toBe(0);
  });

  it('Vectrex cartridge scroller carries the text in the BIOS font', () => {
    setRomScrollText('vectrex rules');
    const player: VectrexPlayer = { bytes: new Uint8Array(2048), titleOffset: 0x20, titleLength: 16, authorOffset: 0x40, authorLength: 16, scrollOffset: 0x100, scrollLength: 128, ntOffset: 0x200, vtOffset: 0x300, dataOffset: 0x600, maxCartridge: 32768 };
    const { bin } = buildVectrexPt3Cartridge(new Uint8Array(200), player, 'T', 'A');
    expect(ascii(bin.subarray(0x100, 0x180))).toContain('VECTREX RULES');
  });

  it('C64 program from a .sid carries the text in screen codes; SID info text follows DeepSID / STIL', () => {
    const sid = new Uint8Array(readFileSync(join(__dirname, '../../../../public/data/songs/sid/abaddon-starfish-test.sid')));
    const codes = [...'GREETS'].map((c) => c.charCodeAt(0) - 0x40);
    expect(find(psidToC64Prg(sid, undefined, true, 'greets').prg, codes)).toBe(true);
    expect(find(psidToC64Prg(sid).prg, codes)).toBe(false);
    const info = { copyright: '1986 Elite', stil: [{ title: 'Commando', artist: 'Rob', comment: ['Line one', 'Line two'] }] } as DeepSIDFileInfo;
    expect(sidInfoText(info)).toBe('RELEASED 1986 Elite   STIL: Commando   ARTIST Rob   Line one   Line two');
  });
});

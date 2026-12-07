// The owner's BugMon (SidMon 1.0 editor saves) and Music Appetizer (IFF SMUS
// + extensionless 8SVX instruments) songs open through the existing parsers.
import { describe, it, expect } from 'vitest';
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { isSidMon1Format, parseSidMon1File, bugmonToRip } from '@lib/import/formats/SidMon1Parser';
import { isIffSmusFormat, parseIffSmusFile } from '@lib/import/formats/IffSmusParser';
import { isSupportedByHeader } from '@lib/import/FormatRegistry';

const SONGS = join(process.cwd(), 'public/data/songs');
const ab = (p: string): ArrayBuffer => { const b = readFileSync(p); return b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength) as ArrayBuffer; };

describe('BugMon editor saves', () => {
  for (const name of ['BOOM', 'MIN F0RSTE', 'SLETTER', 'SOLDIER']) {
    it(`${name} parses as SidMon 1.0`, () => {
      const buf = ab(join(SONGS, 'bugmon', name));
      expect(isSupportedByHeader(new Uint8Array(buf))).toBe(true);
      expect(isSidMon1Format(buf)).toBe(true);
      const song = parseSidMon1File(buf, name);
      expect(song.patterns.length).toBeGreaterThan(0);
      expect(song.songPositions.length).toBeGreaterThan(0);
      const rip = new Uint8Array((song as unknown as { sidmon1WasmFileData: ArrayBuffer }).sidmon1WasmFileData);
      expect([rip[0], rip[1]]).toEqual([0x41, 0xfa]);
    });
  }
  it('leaves a real rip unchanged', () => {
    const buf = ab(join(SONGS, 'sidmon-1/anarchy.sid1'));
    expect(bugmonToRip(buf)).toBe(buf);
  });
});

describe('Music Appetizer songs', () => {
  it('Klassik_A500!.song parses with its 8SVX instruments', async () => {
    const buf = ab(join(SONGS, 'appetizer/lieder/Klassik_A500!.song'));
    expect(isSupportedByHeader(new Uint8Array(buf))).toBe(true);
    expect(isIffSmusFormat(buf)).toBe(true);
    const dir = join(SONGS, 'appetizer/instrumente');
    const companions = new Map(readdirSync(dir).filter((f) => !f.startsWith('.')).map((f) => [`Instruments/${f}`, ab(join(dir, f))] as [string, ArrayBuffer]));
    const song = await parseIffSmusFile(buf, 'Klassik_A500!.song', companions);
    expect(song.patterns.length).toBeGreaterThan(0);
    const withAudio = song.instruments.filter((i) => (i as { sample?: { audioBuffer?: ArrayBuffer } }).sample?.audioBuffer);
    console.log('APPETIZER', song.instruments.map((i) => i.name).join('|'), 'withAudio', withAudio.length);
    expect(withAudio.length).toBeGreaterThan(0);
  });
});

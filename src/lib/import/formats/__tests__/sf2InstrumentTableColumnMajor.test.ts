/** SID Factory II instruments show the song's real bytes: the driver's instrument table is column-major. */
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'fs';
import { join } from 'path';
import { parseSIDFactory2File } from '@/lib/import/formats/SIDFactory2Parser';

const ab = (u: Uint8Array) => u.buffer.slice(u.byteOffset, u.byteOffset + u.byteLength) as ArrayBuffer;
const parse = (rel: string) => parseSIDFactory2File(ab(readFileSync(join(process.cwd(), rel))), rel);

describe('SID Factory II instrument table', () => {
  it('real song instruments carry their AD/SR/flags bytes, not a row-major smear', async () => {
    const song = await parse('public/data/songs/sid-factory-2/Driver 11 Test - Filter.sf2');
    const insts = song.sf2StoreData!.instruments;
    // Bytes read column-major from the file (table @ $1784, 6 cols x 32 rows).
    expect([...insts[0].rawBytes]).toEqual([0x00, 0xe5, 0xc0, 0x07, 0x06, 0x00]);
    expect([...insts[1].rawBytes]).toEqual([0x00, 0xe5, 0xc0, 0x00, 0x00, 0x04]);
    expect([...song.instruments[0].sf2!.rawBytes]).toEqual([0x00, 0xe5, 0xc0, 0x07, 0x06, 0x00]);
  });

  it('blank New Song template (SF2 default driver) has 32 editable, all-zero instruments like the real editor', async () => {
    const song = await parse('public/templates/sidfactory2.sf2');
    const insts = song.sf2StoreData!.instruments;
    expect(insts).toHaveLength(32);
    expect(insts.every(i => i.rawBytes.length === 6 && i.rawBytes.every(b => b === 0))).toBe(true);
  });
});

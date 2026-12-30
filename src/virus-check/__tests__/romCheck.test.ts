/**
 * What the page says about a chosen file. No ROM is in this repository: the files are made up in the test
 * (madeUpRom.ts), in the layout upstream reads.
 */
import { describe, expect, it } from 'vitest';
import { checkRom } from '../romCheck';
import { madeUpRom } from './madeUpRom';

describe('the file check of the Virus ROM page', () => {
  it('names the model from the version text, as upstream does', () => {
    expect(checkRom(madeUpRom(), 'b.bin')).toMatchObject({ ok: true, model: 'B', version: 'vb_test1', hasSounds: true, message: 'Virus B ROM, version vb_test1.' });
    expect(checkRom(madeUpRom({ version: 'vc_test1' }), 'c.bin')).toMatchObject({ ok: true, model: 'C' });
    expect(checkRom(madeUpRom({ version: 'v2test01' }), 'a.bin')).toMatchObject({ ok: true, model: 'A' });
    // upstream: "vcl" and "vrt" are B models, "vr_6" is a C, any other "vr" a B
    expect(checkRom(madeUpRom({ version: 'vcl_tst1' }), 'x.bin')).toMatchObject({ model: 'B' });
    expect(checkRom(madeUpRom({ version: 'vr_6tst1' }), 'x.bin')).toMatchObject({ model: 'C' });
    expect(checkRom(madeUpRom({ version: 'vr_4tst1' }), 'x.bin')).toMatchObject({ model: 'B' });
    // A and old B systems have four program blocks, marked from 3
    const fourBlocks = madeUpRom({ version: 'v2test01', firstBlock: 3 });
    for (let block = 1; block < 4; block++) fourBlocks[0x18000 + block * 0x8000] = 3 - block;
    expect(checkRom(fourBlocks, 'a.bin')).toMatchObject({ ok: true, model: 'A' });
  });

  it('takes a ROM without the sounds and says the chord may be silent', () => {
    const r = checkRom(madeUpRom({ size: 262144 }), 'b.bin');
    expect(r).toMatchObject({ ok: true, model: 'B', hasSounds: false });
    expect(r.message).toMatch(/without the sounds/);
  });

  it('turns a wrong file away with what it is', () => {
    const no = (bytes: Uint8Array, name = 'file.bin') => {
      const r = checkRom(bytes, name);
      expect(r.ok).toBe(false);
      return r.message;
    };
    expect(no(new Uint8Array(0))).toBe('The file is empty.');
    expect(no(Uint8Array.from([0x50, 0x4b, 3, 4, 0, 0]))).toMatch(/zip archive/);
    expect(no(Uint8Array.from([0x4d, 0x54, 0x68, 0x64, 0, 0]))).toMatch(/MIDI file/);
    expect(no(new Uint8Array(1000), 'update.MID')).toMatch(/MIDI file/);
    expect(no(new Uint8Array(1024 * 1024))).toMatch(/Virus TI or Snow/);
    expect(no(new Uint8Array(7 * 1024 * 1024))).toMatch(/Virus TI or Snow/);
    expect(no(new Uint8Array(600000))).toBe('The file has 600,000 bytes. A Virus A, B or C ROM has 524,288.');
    expect(no(new Uint8Array(4096))).toMatch(/has 4,096 bytes.*does not carry the Access mark/);
    // the right size, another machine
    expect(no(new Uint8Array(524288).fill(0x55))).toMatch(/does not carry the Access mark/);
    expect(no(madeUpRom({ version: 'xq_test1' }))).toMatch(/version "xq_test1" is none this page knows/);
  });

  it('says so when the file is cut off', () => {
    const r = checkRom(madeUpRom({ size: 300000 }), 'b.bin');
    expect(r).toEqual({ ok: false, message: 'The file is cut off: it has 300,000 bytes and a Virus A, B or C ROM has 524,288. It does carry the Access mark (vb_test1), so the copy or the download was not complete.' });
  });

  it('says so when the program blocks are damaged', () => {
    expect(checkRom(madeUpRom({ firstBlock: 7 }), 'b.bin').message).toMatch(/Virus B ROM \(vb_test1\), but it is damaged: program block 1 at byte 98,304 is marked 7, a ROM has 4 there/);
    const longBlock = madeUpRom();
    longBlock[0x18000 + 0x8000 * 4 + 1] = 0xff; // the last block claims 65,024 words
    longBlock[0x18000 + 0x8000 * 4 + 2] = 0x00;
    expect(checkRom(longBlock.slice(0, 262144), 'b.bin').message).toMatch(/program block 5 says it is 65,024 words long, which runs past the end of the file/);
    const noBoot = madeUpRom();
    noBoot.fill(0, 0x18000 + 3, 0x18000 + 6); // boot program length 0
    expect(checkRom(noBoot, 'b.bin').message).toMatch(/boot program in the first block says it is 0 words long/);
  });
});

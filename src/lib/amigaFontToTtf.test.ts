import { describe, it, expect } from 'vitest';
import { parseAmigaFont, buildTtf } from '../../tools/amiga-font-to-ttf';

function syntheticHunk(): Uint8Array {
  // code hunk: stub(4) + TextFont at 4; ySize 2, lo 'A'(65) hi 'A', one char 'A' + default glyph, 8 px wide each
  const tf = 4, data = 0x40, loc = 0x50;
  const c = new Uint8Array(0x60); const dv = new DataView(c.buffer);
  dv.setUint32(0, 0x70ff4e75); c[tf + 8] = 12;
  dv.setUint16(tf + 20, 2); c[tf + 23] = 0x40; dv.setUint16(tf + 24, 8); dv.setUint16(tf + 26, 1);
  c[tf + 32] = 65; c[tf + 33] = 65;
  dv.setUint32(tf + 34, data); dv.setUint16(tf + 38, 2); dv.setUint32(tf + 40, loc);
  dv.setUint16(loc, 0); dv.setUint16(loc + 2, 8); dv.setUint16(loc + 4, 8); dv.setUint16(loc + 6, 8);
  c.set([0b10000001, 0xff, 0x18, 0x00], data); // row0: A, default; row1: A, default
  const f = new Uint8Array(4 + 8 + 12 + 8 + c.length + 4); const fv = new DataView(f.buffer);
  fv.setUint32(0, 0x3f3); fv.setUint32(8, 1); fv.setUint32(16, 0); fv.setUint32(20, c.length / 4);
  fv.setUint32(24, 0x3e9); fv.setUint32(28, c.length / 4); f.set(c, 32); fv.setUint32(32 + c.length, 0x3f2);
  return f;
}

describe('amiga-font-to-ttf', () => {
  it('parses glyph bits and builds a TTF', () => {
    const font = parseAmigaFont(syntheticHunk());
    expect(font.ySize).toBe(2);
    expect(font.proportional).toBe(false);
    const a = font.glyphs[0];
    expect(a.width).toBe(8);
    expect(a.rows[0].map(Number).join('')).toBe('10000001');
    expect(a.rows[1].map(Number).join('')).toBe('00011000');
    const ttf = buildTtf(font, 'Test');
    expect(new DataView(ttf.buffer).getUint32(0)).toBe(0x00010000);
  });
});

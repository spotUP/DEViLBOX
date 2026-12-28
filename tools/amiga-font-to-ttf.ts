/**
 * Amiga bitmap diskfont (hunk executable holding DiskFontHeader + TextFont) -> TTF.
 * Usage: npx tsx tools/amiga-font-to-ttf.ts <font-dir-or-size-file> <out.ttf> [--name "Family"]
 * One square contour per run of lit pixels; 1 pixel = 128 font units. Bytes are only parsed, never executed.
 */
import { readFileSync, writeFileSync, statSync, readdirSync } from 'node:fs';
import { join, basename } from 'node:path';

export interface AmigaGlyph { code: number; width: number; advance: number; kern: number; rows: boolean[][] }
export interface AmigaFont { ySize: number; xSize: number; baseline: number; flags: number; proportional: boolean; lo: number; hi: number; glyphs: AmigaGlyph[]; defaultGlyph: AmigaGlyph }

const PX = 128;

/** Return the first code hunk's bytes; relocs are skipped (offsets in TextFont are hunk-relative, reloc32 only adds the base). */
function codeHunk(buf: Uint8Array): Uint8Array {
  const dv = new DataView(buf.buffer, buf.byteOffset, buf.byteLength);
  if (dv.getUint32(0) !== 0x3f3) throw new Error('not a HUNK_HEADER file');
  let p = 4;
  for (;;) { const n = dv.getUint32(p); p += 4; if (n === 0) break; p += n * 4; }
  const count = dv.getUint32(p + 0); const first = dv.getUint32(p + 4); const last = dv.getUint32(p + 8);
  p += 12 + (last - first + 1) * 4;
  void count;
  if (dv.getUint32(p) !== 0x3e9) throw new Error('first hunk is not HUNK_CODE');
  const size = (dv.getUint32(p + 4) & 0x3fffffff) * 4;
  return buf.subarray(p + 8, p + 8 + size);
}

export function parseAmigaFont(file: Uint8Array): AmigaFont {
  const h = codeHunk(file);
  const dv = new DataView(h.buffer, h.byteOffset, h.byteLength);
  // TextFont: Message(20) ySize@20 style@22 flags@23 xSize@24 baseline@26 smear@28 acc@30 lo@32 hi@33 data@34 modulo@38 loc@40 space@44 kern@48
  let tf = -1;
  for (let o = 0; o + 52 <= h.length; o += 2) {
    if (h[o + 8] !== 12) continue; // ln_Type NT_FONT
    const lo = h[o + 32], hi = h[o + 33], ys = dv.getUint16(o + 20);
    if (ys === 0 || ys > 256 || lo > hi) continue;
    const data = dv.getUint32(o + 34), mod = dv.getUint16(o + 38), loc = dv.getUint32(o + 40);
    if (data + mod * ys <= h.length && loc + (hi - lo + 2) * 4 <= h.length) { tf = o; break; }
  }
  if (tf < 0) throw new Error('no TextFont structure found');
  const ySize = dv.getUint16(tf + 20), flags = h[tf + 23], xSize = dv.getUint16(tf + 24), baseline = dv.getUint16(tf + 26);
  const lo = h[tf + 32], hi = h[tf + 33];
  const data = dv.getUint32(tf + 34), modulo = dv.getUint16(tf + 38), loc = dv.getUint32(tf + 40);
  const space = dv.getUint32(tf + 44), kernOff = dv.getUint32(tf + 48);
  const proportional = (flags & 0x20) !== 0;
  const mk = (i: number, code: number): AmigaGlyph => {
    const bitOff = dv.getUint16(loc + i * 4), width = dv.getUint16(loc + i * 4 + 2);
    const rows: boolean[][] = [];
    for (let y = 0; y < ySize; y++) {
      const r: boolean[] = [];
      for (let x = 0; x < width; x++) { const b = bitOff + x; r.push(((h[data + y * modulo + (b >> 3)] >> (7 - (b & 7))) & 1) === 1); }
      rows.push(r);
    }
    const advance = proportional && space ? dv.getInt16(space + i * 2) : xSize;
    const kern = proportional && kernOff ? dv.getInt16(kernOff + i * 2) : 0;
    return { code, width, advance, kern, rows };
  };
  const glyphs: AmigaGlyph[] = [];
  for (let c = lo; c <= hi; c++) glyphs.push(mk(c - lo, c));
  return { ySize, xSize, baseline, flags, proportional, lo, hi, glyphs, defaultGlyph: mk(hi - lo + 1, -1) };
}

// ---- TTF writer ----
class W { b: number[] = []; u8(v: number) { this.b.push(v & 255); return this; } u16(v: number) { return this.u8(v >> 8).u8(v); } u32(v: number) { return this.u16(v >>> 16).u16(v & 0xffff); } str(s: string) { for (const ch of s) this.u8(ch.charCodeAt(0)); return this; } }
const pad4 = (a: number[]) => { while (a.length % 4) a.push(0); return a; };
function checksum(a: number[]): number { let s = 0; for (let i = 0; i < a.length; i += 4) s = (s + ((a[i] << 24) | (a[i + 1] << 16) | (a[i + 2] << 8) | a[i + 3])) >>> 0; return s; }

function glyphBytes(g: AmigaGlyph, baseline: number): { data: number[]; bbox: [number, number, number, number] } {
  const rects: [number, number, number, number][] = [];
  g.rows.forEach((row, y) => {
    for (let x = 0; x < row.length;) {
      if (!row[x]) { x++; continue; }
      let e = x; while (e < row.length && row[e]) e++;
      rects.push([(g.kern + x) * PX, (baseline - y - 1) * PX, (g.kern + e) * PX, (baseline - y) * PX]);
      x = e;
    }
  });
  if (!rects.length) return { data: [], bbox: [0, 0, 0, 0] };
  const w = new W();
  const xs = rects.flatMap(r => [r[0], r[2]]), ys = rects.flatMap(r => [r[1], r[3]]);
  const bbox: [number, number, number, number] = [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)];
  w.u16(rects.length).u16(bbox[0]).u16(bbox[1]).u16(bbox[2]).u16(bbox[3]);
  rects.forEach((_, i) => w.u16(i * 4 + 3));
  w.u16(0);
  const pts = rects.flatMap(([x0, y0, x1, y1]) => [[x0, y0], [x0, y1], [x1, y1], [x1, y0]]); // clockwise
  pts.forEach(() => w.u8(1)); // on-curve, int16 deltas
  let px = 0; pts.forEach(p => { w.u16(p[0] - px); px = p[0]; });
  let py = 0; pts.forEach(p => { w.u16(p[1] - py); py = p[1]; });
  return { data: w.b, bbox };
}

export function buildTtf(font: AmigaFont, family: string): Uint8Array {
  const all = [font.defaultGlyph, ...font.glyphs.filter(g => g.code >= 0x20)]; // glyph 0 = .notdef
  const upem = font.ySize * PX, asc = font.baseline * PX, desc = (font.ySize - font.baseline) * PX;
  const glyf = new W(), loca = new W(), hmtx = new W();
  let maxAdv = 0, xMin = 0, yMin = 0, xMax = 0, yMax = 0;
  all.forEach(g => {
    loca.u32(glyf.b.length);
    const { data, bbox } = glyphBytes(g, font.baseline);
    glyf.b.push(...data); while (glyf.b.length % 4) glyf.b.push(0);
    const adv = g.advance * PX; maxAdv = Math.max(maxAdv, adv);
    hmtx.u16(adv).u16(bbox[0]);
    if (data.length) { xMin = Math.min(xMin, bbox[0]); yMin = Math.min(yMin, bbox[1]); xMax = Math.max(xMax, bbox[2]); yMax = Math.max(yMax, bbox[3]); }
  });
  loca.u32(glyf.b.length);
  const n = all.length, codes = all.slice(1).map(g => g.code);
  // cmap format 4: one segment per code, idDelta maps to glyph index
  const segs = codes.length + 1, sr = 2 ** Math.floor(Math.log2(segs));
  const cm = new W().u16(0).u16(1).u16(3).u16(1).u32(12);
  cm.u16(4).u16(16 + segs * 8).u16(0).u16(segs * 2).u16(sr * 2).u16(Math.log2(sr)).u16(segs * 2 - sr * 2);
  codes.forEach(c => cm.u16(c)); cm.u16(0xffff); cm.u16(0);
  codes.forEach(c => cm.u16(c)); cm.u16(0xffff);
  codes.forEach((c, i) => cm.u16((i + 1 - c) & 0xffff)); cm.u16(1);
  for (let i = 0; i < segs; i++) cm.u16(0);
  const head = new W().u32(0x00010000).u32(0x00010000).u32(0).u32(0x5f0f3cf5).u16(0x0003).u16(upem).u32(0).u32(0).u32(0).u32(0)
    .u16(xMin).u16(yMin).u16(xMax).u16(yMax).u16(0).u16(8).u16(2).u16(1).u16(0);
  const hhea = new W().u32(0x00010000).u16(asc).u16(-desc).u16(0).u16(maxAdv).u16(0).u16(0).u16(maxAdv).u16(1).u16(0).u16(0).u16(0).u16(0).u16(0).u16(0).u16(0).u16(n);
  const maxp = new W().u32(0x00010000).u16(n).u16(4 * 200).u16(200).u16(0).u16(0).u16(1).u16(0).u16(0).u16(0).u16(0).u16(0).u16(0).u16(0).u16(0);
  const os2 = new W().u16(3).u16(Math.round(maxAdv / 2)).u16(400).u16(5).u16(0).u16(0).u16(0).u16(0).u16(0).u16(0).u16(0).u16(0).u16(0).u16(0).u16(0).u16(0).u16(0);
  for (let i = 0; i < 10; i++) os2.u8(0);
  os2.u32(0).u32(0).u32(0).u32(0).str('DVLB').u16(0x40).u16(0x20).u16(0xff).u16(asc).u16(-desc).u16(0).u16(asc).u16(desc);
  const names: [number, string][] = [[1, family], [2, 'Regular'], [3, family + ' Regular'], [4, family], [6, family.replace(/\s/g, '') + '-Regular']];
  const nm = new W().u16(0).u16(names.length).u16(6 + names.length * 12);
  const strs = new W(); names.forEach(([id, s]) => { nm.u16(3).u16(1).u16(0x409).u16(id).u16(s.length * 2).u16(strs.b.length); for (const ch of s) strs.u16(ch.charCodeAt(0)); });
  nm.b.push(...strs.b);
  const post = new W().u32(0x00030000).u32(0).u16(0).u16(0).u32(1).u32(0).u32(0).u32(0).u32(0);
  const tables: [string, number[]][] = [['OS/2', os2.b], ['cmap', cm.b], ['glyf', glyf.b], ['head', head.b], ['hhea', hhea.b], ['hmtx', hmtx.b], ['loca', loca.b], ['maxp', maxp.b], ['name', nm.b], ['post', post.b]];
  const out = new W().u32(0x00010000).u16(tables.length).u16(128).u16(3).u16(tables.length * 16 - 128);
  let off = 12 + tables.length * 16, headOff = 0;
  const body: number[] = [];
  for (const [tag, d] of tables) {
    if (tag === 'head') headOff = off;
    out.str(tag).u32(checksum(pad4([...d]))).u32(off).u32(d.length);
    const p = pad4([...d]); body.push(...p); off += p.length;
  }
  const file = [...out.b, ...body];
  const adj = (0xb1b0afba - checksum([...file])) >>> 0;
  [24, 25, 26, 27].forEach((k, i) => { file[headOff + 8 + i] = (adj >>> (24 - 8 * i)) & 255; void k; });
  return Uint8Array.from(file);
}

export function asciiDump(g: AmigaGlyph): string { return g.rows.map(r => r.map(b => (b ? '#' : '.')).join('')).join('\n'); }

function resolveInput(p: string): string {
  if (!statSync(p).isDirectory()) return p;
  const e = readdirSync(p, { withFileTypes: true });
  const f = e.find(x => x.isFile() && /^\d+$/.test(x.name));
  if (f) return join(p, f.name);
  const d = e.find(x => x.isDirectory());
  if (d) return resolveInput(join(p, d.name));
  throw new Error('no size file in ' + p);
}

if (process.argv[1] && basename(process.argv[1]) === 'amiga-font-to-ttf.ts') {
  const [inp, out] = process.argv.slice(2);
  if (!inp || !out) { console.error('usage: amiga-font-to-ttf.ts <font-dir-or-size-file> <out.ttf> [--name "Family"]'); process.exit(1); }
  const ni = process.argv.indexOf('--name');
  const family = ni > 0 ? process.argv[ni + 1] : 'Amiga Font';
  const font = parseAmigaFont(readFileSync(resolveInput(inp)));
  writeFileSync(out, buildTtf(font, family));
  console.log(`glyphs=${font.glyphs.length + 1} ysize=${font.ySize} baseline=${font.baseline} proportional=${font.proportional} flags=0x${font.flags.toString(16)} lo=${font.lo} hi=${font.hi}`);
  const sp = process.env.AMIGA_FONT_DUMP;
  if (sp) writeFileSync(sp, font.glyphs.map(g => `0x${g.code.toString(16)} w=${g.width} adv=${g.advance}\n${asciiDump(g)}`).join('\n\n'));
}

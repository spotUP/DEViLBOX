// Link one ELF32 i386 relocatable object into a flat DOS .COM image loaded at 100h.
// Usage: node link-flat.mjs <in.o> <out.com>
// No DOS linker is installed (no Open Watcom / ia16 toolchain); clang emits ELF, so the few relocation types it uses
// are applied here. .text.start goes first (the entry point), then code, data, and .bss written out as zeros so the
// exporter can append the song after the image. `_end` is the first byte after the image.
import { readFileSync, writeFileSync } from 'node:fs';

const [, , inPath, outPath] = process.argv;
const f = readFileSync(inPath);
const u16 = (o) => f.readUInt16LE(o), u32 = (o) => f.readUInt32LE(o);
if (u32(0) !== 0x464c457f || f[4] !== 1 || u16(18) !== 3) throw new Error('not an ELF32 i386 object');

const shoff = u32(32), shentsize = u16(46), shnum = u16(48), shstrndx = u16(50);
const secs = [];
for (let i = 0; i < shnum; i++) {
  const o = shoff + i * shentsize;
  secs.push({ i, nameOff: u32(o), type: u32(o + 4), flags: u32(o + 8), off: u32(o + 16), size: u32(o + 20),
    link: u32(o + 24), info: u32(o + 28), align: u32(o + 32) || 1, entsize: u32(o + 36) });
}
const cstr = (o) => { let e = o; while (f[e]) e++; return f.toString('latin1', o, e); };
for (const s of secs) s.name = cstr(secs[shstrndx].off + s.nameOff);

const SHF_ALLOC = 2, SHF_EXEC = 4, NOBITS = 8;
const alloc = secs.filter((s) => s.flags & SHF_ALLOC && s.size > 0);
if (alloc.some((s) => /init_array|ctors/.test(s.name))) throw new Error('static constructors are not supported');
const rank = (s) => (s.name === '.text.start' ? 0 : s.flags & SHF_EXEC ? 1 : s.type !== NOBITS ? 2 : 3);
alloc.sort((a, b) => rank(a) - rank(b));

const BASE = 0x100;
let addr = BASE;
for (const s of alloc) { addr = (addr + s.align - 1) & ~(s.align - 1); s.addr = addr; addr += s.size; }
const end = addr;
if (end > 0xF000) throw new Error(`image too large for a .COM: ${end} bytes`);
const img = Buffer.alloc(end - BASE);
for (const s of alloc) if (s.type !== NOBITS) f.copy(img, s.addr - BASE, s.off, s.off + s.size);

const symtab = secs.find((s) => s.type === 2);
const strOff = secs[symtab.link].off;
const syms = [];
for (let o = symtab.off; o < symtab.off + symtab.size; o += 16) {
  const name = cstr(strOff + u32(o)), value = u32(o + 4), shndx = u16(o + 14);
  syms.push({ name, value, shndx });
}
const globals = new Map();
for (const s of syms) if (s.shndx && s.shndx < 0xff00 && s.name) {
  const sec = secs[s.shndx];
  if (sec.addr !== undefined) globals.set(s.name, sec.addr + s.value);
}
globals.set('_end', end);
const symAddr = (s) => {
  if (s.shndx === 0) { const a = globals.get(s.name); if (a === undefined) throw new Error(`undefined symbol ${s.name}`); return a; }
  if (s.shndx === 0xfff1) return s.value;
  const sec = secs[s.shndx];
  if (sec.addr === undefined) throw new Error(`symbol ${s.name} in dropped section ${sec.name}`);
  return sec.addr + s.value;
};

for (const r of secs.filter((s) => s.type === 9)) {
  const tgt = secs[r.info];
  if (tgt.addr === undefined) continue;
  for (let o = r.off; o < r.off + r.size; o += 8) {
    const where = u32(o), info = u32(o + 4), type = info & 0xff, S = symAddr(syms[info >>> 8]);
    const P = tgt.addr + where, at = P - BASE;
    switch (type) {
      case 1: img.writeUInt32LE((img.readUInt32LE(at) + S) >>> 0, at); break;              // R_386_32
      case 2: img.writeUInt32LE((img.readUInt32LE(at) + S - P) >>> 0, at); break;          // R_386_PC32
      case 20: img.writeUInt16LE((img.readUInt16LE(at) + S) & 0xffff, at); break;          // R_386_16
      case 21: img.writeUInt16LE((img.readUInt16LE(at) + S - P) & 0xffff, at); break;      // R_386_PC16
      case 22: img[at] = (img[at] + S) & 0xff; break;                                       // R_386_8
      default: throw new Error(`unsupported relocation type ${type} in ${tgt.name}`);
    }
  }
}
writeFileSync(outPath, img);
console.log(`${outPath}: ${img.length} bytes, _end=${end.toString(16)}h`);

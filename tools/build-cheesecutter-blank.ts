/**
 * Regenerate public/templates/cheesecutter.ct: the blank song CheeseCutter's own New makes.
 *
 * Mirrors third-party/cheesecutter-src:
 *   Makefile          player.bin = `acme -f cbm -Wno-old-for player_v4.acme`
 *   src/ct/base.d     Song.this(player) + initialize() + speed setter + generateChordIndex(), then save():
 *                     "CC2" + zlib(65536 C64 memory | ver clock multiplier sidModel fppres | 32 speeds |
 *                     highlight highlightOffset | title/author/release/message | instrument names | subtunes)
 *
 * Needs ACME on PATH (build time only; the app loads the committed template).
 * Run: npx tsx tools/build-cheesecutter-blank.ts
 */
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { deflateSync } from 'node:zlib';

const SRC = 'third-party/cheesecutter-src/src/c64';
const OUT = 'public/templates/cheesecutter.ct';

const binPath = join(mkdtempSync(join(tmpdir(), 'ccblank-')), 'player.bin');
execFileSync('acme', ['-f', 'cbm', '-Wno-old-for', '--outfile', binPath, 'player_v4.acme'], { cwd: SRC, stdio: 'inherit' });
const player = readFileSync(binPath);

// Offsets enum indices (base.d)
const O = { Songsets: 3, PlaySpeed: 4, Track1: 19, SPEED: 26, ChordTable: 30, ChordIndexTable: 32 };
const SONG_REVISION = 12;

const mem = new Uint8Array(65536);
mem.set(player, 0xdfe);
if (mem[0xdfe] !== 0x00 || mem[0xdff] !== 0x0e) throw new Error('Illegal loading address.');
const off = (i: number) => mem[0xfa0 + i * 2] | (mem[0xfa1 + i * 2] << 8);

// Subtunes.initArray: each voice track = A0 00 then F0 00 pairs; syncFromBuffer copies subtune 0 into memory.
const voice = new Uint8Array(1024);
voice[0] = 0xa0;
for (let i = 2; i < 1024; i += 2) voice[i] = 0xf0;
for (let v = 0; v < 3; v++) mem.set(voice, off(O.Track1 + v));

// speed = songspeeds[0] = 5
mem[off(O.Songsets) + 6] = 5;
mem[off(O.SPEED)] = 5;
mem[off(O.PlaySpeed)] = 5;

// generateChordIndex()
const chord = off(O.ChordTable), chordIdx = off(O.ChordIndexTable);
let crd = 0, p = 0;
for (let i = 0; i < 128; i++) {
  if (mem[chord + i] >= 0x80) { mem[chordIdx + crd++] = p; p = i + 1; }
}
mem[chordIdx + crd] = p;
// shortcut: base.d also runs the player init on its 6502 core (cpu.execute(0x1000)); that only touches
// player runtime variables, which CheeseCutter and our engine re-init on load. Emulate it if a diff matters.

// save()
const b = new Uint8Array(300000);
b.set(mem, 0);
let o = 65536;
for (const v of [SONG_REVISION, 0 /* clock */, 1 /* multiplier */, 0 /* sidModel */, 0 /* fppres */]) b[o++] = v;
b.fill(5, o, o + 32); o += 32; // songspeeds
b[o++] = 4; // highlight
b[o++] = 0; // highlightOffset
const TITLE = 65536 + 256 + 5;
b.fill(0x20, TITLE, TITLE + 128); // title, author, release, message
const INSNAMES = TITLE + 40 * 4;
b.fill(0x20, INSNAMES, INSNAMES + 48 * 32);
const SUBTUNES = INSNAMES + 1024 * 2;
for (let t = 0; t < 32 * 3; t++) b.set(voice, SUBTUNES + t * 1024);

writeFileSync(OUT, Buffer.concat([Buffer.from('CC2'), deflateSync(b)]));
console.log(`[OK] ${OUT} (player.bin ${player.length} bytes)`);

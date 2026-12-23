// Headless check: the NSFe export plays the same per-tick sound chip writes as the NES cartridge of the same song (both in Mesen2).
// Usage: nice -n 19 npx tsx --tsconfig tsconfig.app.json tools/nsfe-rom-check.ts [--only <name>] [--failed] [--ticks <n>] [--detect-silence]
// The cartridge itself is checked against Furnace by tools/nes-famistudio-check.ts. Whole song by default (one pass and the loop).
// --detect-silence keeps Mesen2's own "next track after 3 s of silence" setting on; the check switches it off for its runs, because
// that is the player's choice and not part of the file. Results: test-data/nsfe-rom-check.json (one row per song, resumable).
import { createHash } from 'node:crypto';
import { existsSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { parseFurnaceSong } from '../src/lib/import/formats/FurnaceSongParser';
import { buildFamistudioRom, famistudioPlayerName, furnaceToFamistudio, type FamistudioMeta } from '../src/lib/export/nes/famistudioSong';
import { buildNsfe } from '../src/lib/export/nes/nsfe';
import { withAy } from '../src/lib/export/nes/__tests__/s5bFixture';
import { withN163 } from '../src/lib/export/nes/__tests__/n163Fixture';
import { APU_RANGES, diffWrites, mesen } from '../src/lib/export/__tests__/nesMesenHarness';

const ROOT = path.resolve(import.meta.dirname, '..');
const RESULTS = path.join(ROOT, 'test-data/nsfe-rom-check.json');
const DIRS = ['public/data/songs/furnace/nes', 'public/data/songs/furnace/multichip', 'third-party/furnace-master/demos/nes'].map((d) => path.join(ROOT, d));
const EXP_RANGES: Record<string, Array<[number, number]>> = {
  vrc6: [[0x9000, 0x9002], [0xa000, 0xa002], [0xb000, 0xb002]], vrc7: [[0x9010, 0x9010], [0x9030, 0x9030]], mmc5: [[0x5000, 0x5007], [0x5015, 0x5015]],
  s5b: [[0xc000, 0xc000], [0xe000, 0xe000]], n163: [[0x4800, 0x4800], [0xf800, 0xf800]],
};
interface Row { inputHash: string; pass: boolean; player?: string; pal?: boolean; ticks: number; writes: number; expWrites: number; diffs: number; firstTick?: number; first?: string; refused?: string }

const args = process.argv.slice(2);
const opt = (n: string): string | undefined => (args.includes(n) ? args[args.indexOf(n) + 1] : undefined);
const only = opt('--only'), maxTicks = Number(opt('--ticks') ?? Infinity), silence = args.includes('--detect-silence');
const songs = new Map<string, { file: string; fixture?: 's5b' | 'n163' }>();
for (const d of DIRS) if (existsSync(d)) for (const f of readdirSync(d)) if (f.endsWith('.fur') && !songs.has(f.slice(0, -4))) songs.set(f.slice(0, -4), { file: path.join(d, f) });
// No 2A03-first song uses a Sunsoft 5B: the same in-memory fixture as in nes-famistudio-check.ts.
const base = songs.get('Famitune1')!.file;
const pal5 = path.join(ROOT, 'third-party/furnace-master/demos/blank/The Emptyness.fur'); // the only PAL MMC5 song
if (existsSync(pal5)) songs.set('The Emptyness', { file: pal5 });
songs.set('Famitune1 +s5b-fixture', { file: base, fixture: 's5b' });
songs.set('Famitune1 +n163-fixture', { file: base, fixture: 'n163' });

const nesDir = path.join(ROOT, 'public/nes/famistudio');
const metaOf = (n: string): FamistudioMeta => JSON.parse(readFileSync(path.join(nesDir, `${n}.json`), 'utf8'));
const results: Record<string, Row> = existsSync(RESULTS) ? JSON.parse(readFileSync(RESULTS, 'utf8')) : {};
for (const [name, { file, fixture }] of songs) {
  if (only ? name !== only : args.includes('--failed') && results[name]?.pass !== false) continue;
  const fur = readFileSync(file);
  const row: Row = { inputHash: '', pass: false, ticks: 0, writes: 0, expWrites: 0, diffs: 0 };
  try {
    const parsed = await parseFurnaceSong(fur.buffer.slice(fur.byteOffset, fur.byteOffset + fur.length) as ArrayBuffer);
    const song = furnaceToFamistudio(fixture === 's5b' ? withAy(parsed, 2) : fixture === 'n163' ? withN163(parsed) : parsed, 0, metaOf('player').dpcmCap);
    row.player = famistudioPlayerName(song); row.pal = !!song.pal;
    const meta = metaOf(row.player);
    const rom = buildFamistudioRom(readFileSync(path.join(nesDir, `${row.player}.${song.chip === 'fds' ? 'bin' : 'nes'}`)), meta, song, { title: name });
    const nsfe = buildNsfe(rom, meta, song, { title: name });
    row.inputHash = createHash('sha1').update(rom).update(nsfe).digest('hex').slice(0, 12);
    if (!only && !args.includes('--failed') && results[name]?.pass && results[name].inputHash === row.inputHash) { console.log(`[SKIP] ${name}`); continue; }
    // Mesen2 ends the track on the file's own length, slightly early (Future_Re-ference: 16 frames of 23,512).
    const ticks = Math.min(maxTicks, Math.floor((song.twoPassFrames ?? 3600) * 0.999) - 10);
    const exp = song.chip ? EXP_RANGES[song.chip] : [], ranges = [...APU_RANGES, ...exp];
    const nmi = rom[meta.prgOffset + 0x7ffa] | (rom[meta.prgOffset + 0x7ffb] << 8);
    const timeout = Math.ceil(ticks / 20) + 60;
    const region = song.pal ? undefined : 'Ntsc' as const; // PAL comes from the file's own header
    const want = mesen(rom, ticks, timeout, ranges, { tickAddress: nmi, region }).writes;
    const got = mesen(nsfe, ticks, timeout, ranges, { tickAddress: meta.nsfPlayAddr, region, fileName: 'p.nsfe', detectSilence: silence }).writes;
    const { diffs, first } = diffWrites(want, got);
    Object.assign(row, { pass: diffs === 0, ticks, writes: want.flat().length, expWrites: want.flat().filter(([a]) => exp.some(([lo, hi]) => a >= lo && a <= hi)).length, diffs, first, firstTick: first ? Number(first.split(' ')[1]) : undefined });
  } catch (e) { row.refused = String((e as Error).message).split('\n')[0]; }
  results[name] = row;
  writeFileSync(RESULTS, `${JSON.stringify(results, null, 1)}\n`);
  console.log(row.pass ? '[OK]' : row.refused ? '[REFUSED]' : '[FAIL]', name, `player=${row.player} pal=${row.pal} ticks=${row.ticks} writes=${row.writes} expansion=${row.expWrites} diffs=${row.diffs}`, row.first ?? '', row.refused ?? '');
}

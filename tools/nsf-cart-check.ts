// Headless check, NSF / NSFe -> NES cartridge (src/lib/export/nes/nsfCartridge.ts). Reference: Mesen2 playing the original file.
// Both run in Mesen2 at the start song; every APU write ($4000-$4017, MMC5 $5000-$5015) of TICKS PLAY calls must be equal in
// order, address and value. The cartridge's calls are counted at its driver trampoline, because host code shares the driver's addresses
// in another bank; the first call is INIT, whose own writes are not compared here (the exporter compares them in its 6502 trace).
// A second run of the cartridge reads the picture memory: the title must be on screen, the level bars must move, one PLAY per
// frame, and pressing Right must call INIT with the next song (files with more than one).
// Mesen2's own NSF player ends a track after silence or its stated length: it clears $4000-$4012, writes $4015 and $4017, and calls INIT.
// The cartridge plays on, so the comparison ends there; `ticks` is the number of PLAY calls really compared.
// $4015 is compared in bits 0-4, the bits the APU has.
// Sample: an even stride over public/data/songs/{nsf,nsfe,nintendo-sound-format} per kind (flat, banked, pal, mmc5, nsfe), or --only <text>.
// Results: test-data/nsf-cart-check.json (resumable; --only, --failed).
// Usage: nice -n 19 npx tsx --tsconfig tsconfig.app.json tools/nsf-cart-check.ts [--only <text>] [--failed] [--per-kind N] [--ticks N]
import { execFileSync } from 'node:child_process';
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { MESEN, diffWrites, mesen, type BusWrite } from '../src/lib/export/__tests__/nesMesenHarness';
import { nesTitle } from '../src/lib/export/nes/nesCartridge';
import { buildNsfCartridge, parseNsf, type NsfFile, type NsfPlayer } from '../src/lib/export/nes/nsfCartridge';

const ROOT = path.resolve(import.meta.dirname, '..'), SONGS = path.join(ROOT, 'public/data/songs');
const RESULTS = path.join(ROOT, 'test-data/nsf-cart-check.json');
const args = process.argv.slice(2), opt = (k: string) => (args.includes(k) ? args[args.indexOf(k) + 1] : undefined);
const only = opt('--only'), PER_KIND = Number(opt('--per-kind') ?? 5), TICKS = Number(opt('--ticks') ?? 1500);
const RANGES: Array<[number, number]> = [[0x4000, 0x4013], [0x4015, 0x4015], [0x4017, 0x4017], [0x5000, 0x5015]];

interface Verdict { kind: string; pass: boolean; refused?: string; error?: string; ticks?: number; writes?: number; diffs?: number; first?: string; songs?: number; metered?: number; title?: boolean; barStates?: number; playPerFrame?: number; nextSong?: number | null }
const results: Record<string, Verdict> = existsSync(RESULTS) ? JSON.parse(readFileSync(RESULTS, 'utf8')) : {};
type Player = NsfPlayer & { callAddr: number; targetAddr: number };
const player = (pal: boolean): Player => {
  const base = path.join(ROOT, `public/nes/nsf/player${pal ? '-pal' : ''}`);
  return { ...JSON.parse(readFileSync(`${base}.json`, 'utf8')), bytes: new Uint8Array(readFileSync(`${base}.nes`)) };
};

/** Index of the first PLAY call that holds Mesen2's own track reset, or the length. */
const referenceEnd = (ticks: BusWrite[][]): number => {
  const at = ticks.findIndex((w, t) => t > 0 && w.some((_, i) => i + 21 < w.length && w.slice(i, i + 19).every(([a, v], k) => a === 0x4000 + k && v === 0)
    && w[i + 19][0] === 0x4015 && w[i + 19][1] === 0 && w[i + 20][0] === 0x4015 && w[i + 20][1] === 0x0f && w[i + 21][0] === 0x4017 && w[i + 21][1] === 0x40));
  return at < 0 ? ticks.length : at;
};
const audible = (ticks: BusWrite[][]): BusWrite[][] => ticks.map((w) => w.map(([a, v]): BusWrite => [a, a === 0x4015 ? v & 0x1f : v]));

/** Runs the cartridge for 420 frames; Right is held in frames 300-303. */
function screen(rom: Uint8Array, nsf: NsfFile, p: Player): { text: string; bars: Set<string>; plays: number; inits: number[] } {
  const dir = mkdtempSync(path.join(tmpdir(), 'nsfcart-'));
  try {
    writeFileSync(path.join(dir, 'p.nes'), rom);
    writeFileSync(path.join(dir, 's.lua'), `local f,p=0,0
emu.addMemoryCallback(function()
 local t=emu.read(${p.targetAddr},emu.memType.nesDebug)+256*emu.read(${p.targetAddr + 1},emu.memType.nesDebug)
 if t==${nsf.init} then print("I "..emu.getState()["cpu.a"]) end
 if t==${nsf.play} and f>=100 and f<200 then p=p+1 end end, emu.callbackType.exec, ${p.callAddr}, ${p.callAddr})
emu.addEventCallback(function() emu.setInput({right=(f>=300 and f<304)},0) end, emu.eventType.inputPolled)
emu.addEventCallback(function() f=f+1
 if f>=60 and f<300 and f%4==0 then local t={} for i=0,959 do t[#t+1]=string.format("%02x",emu.read(0x2000+i,emu.memType.nesPpuDebug)) end print("N "..table.concat(t)) end
 if f==420 then print("P "..p) print("DONE") emu.stop(0) end end, emu.eventType.endFrame)
`);
    const out = execFileSync(MESEN, ['--testRunner', '--timeout=60', '--nes.port1.type=NesController', '--doNotSaveSettings', '--enableStdout', path.join(dir, 's.lua'), path.join(dir, 'p.nes')], { encoding: 'utf8', timeout: 90000, maxBuffer: 1 << 27 });
    if (!out.includes('DONE')) throw new Error('screen run: ' + out.slice(-300));
    const lines = out.split('\n'), pages = lines.filter((l) => l.startsWith('N ')).map((l) => l.slice(2).trim());
    // The font has two copies: ASCII - $20, and + $30 for the title row.
    const chars = Buffer.from(pages[pages.length - 1], 'hex');
    return {
      text: Array.from({ length: 30 }, (_, r) => [...chars.subarray(r * 32, r * 32 + 32)].map((c) => String.fromCharCode(r === 2 && c >= 0x50 && c < 0x90 ? c - 0x30 : c < 0x40 ? c + 0x20 : 0x7e)).join('')).join('\n'),
      bars: new Set(pages.map((p) => p.slice(0, 26 * 64))),
      plays: Number(lines.find((l) => l.startsWith('P '))?.slice(2)) / 100,
      inits: lines.filter((l) => l.startsWith('I ')).map((l) => Number(l.slice(2))),
    };
  } finally { rmSync(dir, { recursive: true, force: true }); }
}

function check(file: string, kind: string): Verdict {
  const bytes = new Uint8Array(readFileSync(path.join(SONGS, file)));
  let nsf: NsfFile, p: Player, cart: ReturnType<typeof buildNsfCartridge>;
  try { nsf = parseNsf(bytes); p = player(nsf.pal); cart = buildNsfCartridge(p, nsf, path.parse(file).name); } catch (e) { return { kind, pass: false, refused: (e as Error).message }; }
  try {
    const want = mesen(bytes, TICKS, 60, RANGES, { fileName: `p${path.extname(file)}`, tickAddress: nsf.play });
    const got = mesen(cart.rom, TICKS + 1, 60, RANGES, { tickAddress: p.callAddr });
    const end = referenceEnd(want.writes), ref = audible(want.writes.slice(0, end));
    const { diffs, first } = diffWrites(ref, audible(got.writes.slice(1, end + 1))), s = screen(cart.rom, nsf, p);
    if (args.includes('--screen')) console.log(s.text);
    const writes = ref.reduce((n, w) => n + w.length, 0), 
      title = String.fromCharCode(...nesTitle((nsf.title || path.parse(file).name).toUpperCase(), 32)).trim().slice(0, 12).trim();
    const v: Verdict = { kind, pass: false, ticks: end, writes, diffs, first, songs: cart.songs, metered: cart.meteredStores, title: s.text.includes(title), barStates: s.bars.size, playPerFrame: s.plays, nextSong: s.inits[1] ?? null };
    v.pass = writes > 0 && diffs === 0 && !!v.title && s.bars.size > 1 && Math.abs(s.plays - 1) <= 0.02 && (cart.songs < 2 || v.nextSong === (nsf.start + 1) % cart.songs);
    return v;
  } catch (e) { return { kind, pass: false, error: (e as Error).message.slice(0, 200) }; }
}

const kinds: Record<string, string[]> = {};
for (const dir of ['nsf', 'nsfe', 'nintendo-sound-format']) {
  for (const rel of readdirSync(path.join(SONGS, dir), { recursive: true }) as string[]) {
    if (!/\.nsfe?$/i.test(rel) || (only && !`${dir}/${rel}`.includes(only))) continue;
    try {
      const n = parseNsf(new Uint8Array(readFileSync(path.join(SONGS, dir, rel))));
      (kinds[n.chips ? 'mmc5' : n.pal ? 'pal' : dir === 'nsfe' ? 'nsfe' : n.banks ? 'banked' : 'flat'] ??= []).push(`${dir}/${rel}`);
    } catch { /* outside the cartridge: the header says why */ }
  }
}
console.log('header accepted:', Object.entries(kinds).map(([k, l]) => `${k} ${l.length}`).join(', '));
for (const [kind, list] of Object.entries(kinds)) {
  list.sort();
  const n = Math.min(PER_KIND, list.length);
  for (let i = 0; i < n; i++) {
    const file = list[Math.floor(((i + 0.5) * list.length) / n)];
    if (args.includes('--failed') ? !results[file] || results[file].pass || results[file].refused : results[file] && !only) continue;
    results[file] = check(file, kind);
    writeFileSync(RESULTS, JSON.stringify(results, null, 1) + '\n');
    console.log(results[file].pass ? '[OK]' : results[file].refused ? '[REFUSED]' : '[FAIL]', file, JSON.stringify(results[file]));
  }
}

// Headless check, NES FamiStudio route: .fur -> furnaceToFamistudio -> buildFamistudioRom -> Mesen2 APU bus-write log.
// Usage: nice -n 19 npx tsx --tsconfig tsconfig.app.json tools/nes-famistudio-check.ts [--only <name>] [--failed] [--target nsfe] [--out <dir>] [--songs <dir of .fur>] [--s5b-fixture]
// --n163-fixture: no 2A03-first N163 .fur exists, so each song gets the in-memory 2-channel N163 fixture (n163Fixture.ts) added; key "<name> +n163-fixture".
// FDS (NES + FDS .fur): the ROM is packed as a .fds disk (fdsDisk.ts) and $4023/$4040-$408A are compared per frame against Furnace's
// VGM FDS writes. --fds-bios <path>: the user's disksys.rom; Mesen2 reads the BIOS only from its own Firmware folder, so the tool checks
// that Firmware/disksys.rom holds the same bytes and never copies it (no BIOS bytes in the repo or the tool).
// --s5b-fixture: no 2A03+5B .fur exists, so each song gets the in-memory AY chipType=2 fixture (s5bFixture.ts) added; results key "<name> +s5b-fixture".
// Sunsoft 5B: ROM $C000 latch / $E000 data writes vs Furnace VGM 0xA0 (AY8910) writes, same per-frame lockstep (when the VGM has any).
// Results: test-data/nes-famistudio-check.json (skips songs whose input hash matches a recorded verdict; a recorded tool error is never skipped).
// Lockstep: Furnace -vgmout vs Mesen2 APU writes, both binned per 60 Hz frame, whole song (to Furnace's song end), zero tolerance.
// Per frame and channel the emulated APU state must be identical: pulse period/volume/duty/sweep, triangle period/linear counter,
// noise period/mode/volume, DPCM start/rate/length/play. Frame 0 = first frame where any channel sounds (offset `lag` printed).
// Each failing channel reports its FIRST bad frame and is labelled "driver limit" (the exporter's lossy entries / pitch spans explain
// the field) or "converter bug". Lossy entries do not excuse a FAIL.
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { homedir, tmpdir } from 'node:os';
import { existsSync, mkdtempSync, readdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { parseFurnaceSong } from '../src/lib/import/formats/FurnaceSongParser';
import { buildFamistudioRom, famistudioPlayerName, furnaceToFamistudio, MMC5_SYSTEM, NES_SYSTEM, type FamistudioChip, type FamistudioMeta, type PitchLossySpan } from '../src/lib/export/nes/famistudioSong';
import { buildNsfe } from '../src/lib/export/nes/nsfe';
import { buildFamistudioFds } from '../src/lib/export/nes/fdsDisk';
import { withAy } from '../src/lib/export/nes/__tests__/s5bFixture';
import { withN163 } from '../src/lib/export/nes/__tests__/n163Fixture';
import { APU_RANGES, mesen } from '../src/lib/export/__tests__/nesMesenHarness';

const ROOT = path.resolve(import.meta.dirname, '..');
const SONGS = process.argv.includes('--songs') ? path.resolve(process.argv[process.argv.indexOf('--songs') + 1]) : path.join(ROOT, 'public/data/songs/furnace/nes');
const RESULTS = path.join(ROOT, 'test-data/nes-famistudio-check.json');
const playerImage = (name: string): [Buffer, FamistudioMeta] => [readFileSync(path.join(ROOT, `public/nes/famistudio/${name}.${name === 'player-fds' ? 'bin' : 'nes'}`)),
  JSON.parse(readFileSync(path.join(ROOT, `public/nes/famistudio/${name}.json`), 'utf8')) as FamistudioMeta];
const [PLAYER, META] = playerImage('player');
const CPU_NTSC = 1789773;
// Tick marker at NMI entry (vector at $FFFA), not META.tickAddr (after famistudio_update): the harness drops writes before
// the first marker, which would lose the first update (note attacks, the $4003 period-high write).
const nmiOf = (rom: Uint8Array, meta: FamistudioMeta): number => rom[meta.prgOffset + 0x7ffa] | (rom[meta.prgOffset + 0x7ffb] << 8);
// Frames run past the last channel's first note, so a channel that enters late is still heard.
const FIRST_NOTE_MARGIN = 60;

interface Verdict { inputHash: string; pass: boolean; ticks: number; got: number; sounding: number[]; hasNotes: boolean[]; firstHz?: number; wantHz?: number; romBytes?: number; songBytes?: number; dpcmBytes?: number; lossy?: string[]; channels?: ChannelVerdict[]; lag?: number; error?: string }

const args = process.argv.slice(2);
const only = args.includes('--only') ? args[args.indexOf('--only') + 1] : undefined;
// --ram <from>-<to> --ram-lbl <ld65 -Ln file of the player>: per Furnace frame, the pulse 2 engine state (famistudio_ca65.s RAM) after that frame's update.
const RAM_RANGE = args.includes('--ram') ? args[args.indexOf('--ram') + 1].split('-').map(Number) : undefined;
// --ram-ch <channel>,<pitch env index>: another channel than pulse 2 (FDS: 5,3; famistudio_channel_to_pitch_env).
const RAM_CH = args.includes('--ram-ch') ? args[args.indexOf('--ram-ch') + 1].split(',').map(Number) : [1, 1];
const RAM_VARS = ['chn_note', 'pitch_env_value_lo', 'pitch_env_value_hi', 'pitch_env_ptr', 'pitch_env_repeat', 'pitch_env_fine_value', 'slide_step', 'slide_pitch_lo', 'slide_pitch_hi'];
const ramAddrs = (): number[] => {
  const lbl = readFileSync(args[args.indexOf('--ram-lbl') + 1], 'utf8');
  return RAM_VARS.map((v) => { const m = new RegExp(`al ([0-9A-F]+) \\.famistudio_${v}\\n`).exec(lbl); if (!m) throw new Error(`--ram-lbl: no famistudio_${v}`); return parseInt(m[1], 16) + (v === 'chn_note' ? RAM_CH[0] : RAM_CH[1]); });
};
const failedOnly = args.includes('--failed');
const S5B_FIXTURE = args.includes('--s5b-fixture');
const N163_FIXTURE = args.includes('--n163-fixture');
/** NSFe of the same image; verdicts are stored under "<name> nsfe". */
const NSFE = args.includes('--target') && args[args.indexOf('--target') + 1] === 'nsfe';
const FDS_BIOS = args.includes('--fds-bios') ? path.resolve(args[args.indexOf('--fds-bios') + 1]) : undefined;
const OUT = args.includes('--out') ? args[args.indexOf('--out') + 1] : undefined;
const MAX_FRAMES = 60 * 1200; // Furnace render cap (20 min); the song end decides the real length
// --dump a-b: print both sides' per-tick states for ticks a..b (debug).
const DUMP = args.includes('--dump') ? args[args.indexOf('--dump') + 1].split('-').map(Number) : undefined;

/** Frames per channel (pulse 1, pulse 2, triangle, noise, DPCM) where the channel sounds; pulse 1 first sounding Hz. */
function sounding(writes: Array<Array<[number, number]>>): { frames: number[]; firstHz?: number } {
  const reg = new Uint8Array(0x18);
  const frames = [0, 0, 0, 0, 0];
  let firstHz: number | undefined;
  for (const tick of writes) {
    for (const [a, v] of tick) reg[a - 0x4000] = v;
    // $4015 = $0F is written in famistudio_init, before the first logged tick: only the DPCM bit is read here.
    const on = [(reg[0] & 15) > 0, (reg[4] & 15) > 0, (reg[8] & 0x7f) > 0, (reg[0xc] & 15) > 0, (reg[0x15] & 16) > 0];
    on.forEach((x, i) => { if (x) frames[i]++; });
    if (on[0] && firstHz === undefined) firstHz = Math.round(CPU_NTSC / (16 * ((reg[2] | ((reg[3] & 7) << 8)) + 1)));
  }
  return { frames, firstHz };
}

// The app, else the command-line build in this repo (same list as tools/zx-pt3-check.ts).
const FURNACE = process.env.FURNACE_CLI ?? ['/Applications/Furnace.app/Contents/MacOS/furnace', path.join(ROOT, 'third-party/furnace-master/build-headless/build/furnace')].find((f) => existsSync(f)) ?? 'furnace';

/** Furnace's own render of the song as per-tick 2A03 writes: furnace -vgmout, VGM B4 (NES APU) commands binned by tick. */
function furnaceTicks(furPath: string, romHz: number, ticks: number, ay?: Array<Array<[number, number]>>, fds?: Array<Array<[number, number]>>): Array<Array<[number, number]>> {
  const dir = mkdtempSync(path.join(tmpdir(), 'nesfs-'));
  try {
    execFileSync('nice', ['-n', '19', FURNACE, '-console', '-nostatus', '-nocontrols', '-noreport', '-loglevel', 'error', '-loops', '0', '-vgmout', path.join(dir, 'r.vgm'), furPath], { timeout: 120000, stdio: 'ignore' });
    const b = readFileSync(path.join(dir, 'r.vgm'));
    const out: Array<Array<[number, number]>> = Array.from({ length: ticks }, () => []);
    let i = 0x34 + b.readUInt32LE(0x34), sample = 0;
    // DAC stream data: [offset, size] per data block of each bank type (0x67 type < 0x40), the bank type per stream (0x91), and
    // the block each stream last started (0x95), to drop a stale 0x93 loop restart outside it (vgmOps.cpp:128-157 never clears
    // loopSample when a new non-loopable sample starts, so the replaced sample's loop still fires; nes.cpp playback does not).
    const dacBlocks: Record<number, Array<[number, number]>> = {}, streamType: number[] = [], streamSpan: Array<[number, number] | undefined> = [];
    // Rate (0x92) and the VGM sample where the current play's first pass ends: runStreams (vgmOps.cpp:2100-2150) inserts a 0x93 mode 0x81
    // there for a loopable sample (loopStart..loopEnd). That is the sample looping, not a note start (nes.cpp and the ROM loop in place).
    const streamRate: number[] = [], passEnd: Array<number | undefined> = [];
    const perTick = 44100 / romHz; // bin by NES frame (60 Hz, PAL player 50 Hz) (the ROM's time base), not by Furnace tick: a 50/56 Hz song's ticks are not frames
    // A write exactly between two frames goes to the earlier one, as in tickAtFrame (64 Hz on the 50 Hz player: tick 16 = sample 11025 = frame 12.5).
    while (i < b.length) {
      const c = b[i];
      if (c === 0x66) break;
      if (c === 0xb4) { const t = Math.ceil(sample / perTick - 0.5); if (t >= ticks) break; const a = b[i + 1]; if (a < 0x20) out[t].push([0x4000 + a, b[i + 2]]); else if (fds && a < 0x80) (fds[t] ??= []).push([fdsVgmAddr(a), b[i + 2]]); i += 3; }
      else if (c === 0xa0) { const t = Math.ceil(sample / perTick - 0.5); if (ay && t < ticks && !(b[i + 1] & 0x80)) (ay[t] ??= []).push([b[i + 1] & 0x0f, b[i + 2]]); i += 3; } // AY8910 rr dd (bit 7 = second chip)
      else if (c === 0x61) { sample += b.readUInt16LE(i + 1); i += 3; }
      else if (c === 0x62) { sample += 735; i++; }
      else if (c === 0x63) { sample += 882; i++; }
      else if (c >= 0x70 && c <= 0x7f) { sample += (c & 15) + 1; i++; }
      else if (c === 0x67) {
        // 0xC2 = NES APU RAM write (vgmOps.cpp: whole DPCM bank at $C000, on reset and each bank switch): pseudo write $401A = block index.
        if (b[i + 2] < 0x40) { const L = (dacBlocks[b[i + 2]] ??= []), last = L[L.length - 1]; L.push([last ? last[0] + last[1] : 0, b.readUInt32LE(i + 3) & 0x7fffffff]); }
        if (b[i + 2] === 0xc2) { const t = Math.ceil(sample / perTick - 0.5); refDpcmBlocks.push({ addr: b.readUInt16LE(i + 7), data: b.subarray(i + 9, i + 7 + (b.readUInt32LE(i + 3) & 0x7fffffff)) }); if (t < ticks) out[t].push([0x401a, refDpcmBlocks.length - 1]); }
        i += 7 + b.readUInt32LE(i + 3);
      }
      else if (c === 0x68) i += 12;
      else if (c >= 0x90 && c <= 0x95) {
        // DAC stream = Furnace PCM mode ($4011 sample stream, dpcmMode=false): start (93/95) and stop (94) binned as pseudo writes $4018/$4019.
        const t = Math.ceil(sample / perTick - 0.5), sid = b[i + 1];
        if (c === 0x91) streamType[sid] = b[i + 2];
        if (c === 0x92) streamRate[sid] = b.readUInt32LE(i + 2);
        if (c === 0x95) streamSpan[sid] = dacBlocks[streamType[sid]]?.[b.readUInt16LE(i + 2)];
        const span = streamSpan[sid], off = c === 0x93 ? b.readUInt32LE(i + 2) : 0;
        if (c === 0x93 && span && (off < span[0] || off >= span[0] + span[1])) { i += 11; continue; }
        const loopInsert = c === 0x93 && passEnd[sid] !== undefined && Math.abs(sample - passEnd[sid]!) <= perTick;
        const playLen = c === 0x95 ? span?.[1] : c === 0x93 ? b.readUInt32LE(i + 7) : undefined;
        if (c === 0x94 || loopInsert) passEnd[sid] = undefined;
        else if (playLen && streamRate[sid]) passEnd[sid] = sample + playLen * 44100 / streamRate[sid];
        if (loopInsert) { i += 11; continue; }
        if (t < ticks && (c === 0x93 || c === 0x95)) out[t].push([0x4018, 1]); else if (t < ticks && c === 0x94) out[t].push([0x4019, 0]);
        i += [5, 5, 6, 11, 2, 5][c - 0x90];
      }
      else if (c >= 0x30 && c <= 0x3f) i += 2;
      else if ((c >= 0x40 && c <= 0x5f) || (c >= 0xa0 && c <= 0xbf)) i += 3;
      else if (c >= 0xc0 && c <= 0xdf) i += 4;
      else if (c >= 0xe0) i += 5;
      else throw new Error(`VGM command ${c.toString(16)} at ${i}`);
    }
    return out;
  } finally { rmSync(dir, { recursive: true, force: true }); }
}

/** 2A03 length counter load table (index = $4003 bits 3-7), in half frames. */
const LEN_TABLE = [10, 254, 20, 2, 40, 4, 80, 6, 160, 8, 60, 10, 14, 12, 26, 14, 12, 16, 24, 18, 48, 20, 96, 22, 192, 24, 72, 26, 16, 28, 32, 30];
/** Per-frame audible state of pulse 1, pulse 2, triangle, noise: period (noise: index | mode<<4) and volume (triangle 15 when on), or null when silent.
 *  Emulates the APU envelope, length counter and triangle linear counter (4 quarter / 2 half frame clocks per 60 Hz frame), so
 *  songs that use Furnace 15xx/16xx/19xx (hardware decay) are measured by the volume the chip outputs, not the raw $4000 nibble. */
type ChState = { period: number; vol: number; duty: number; sweep: number; lin: number; mode: number } | null;
function apuStates(writes: Array<Array<[number, number]>>): ChState[][] {
  const reg = new Uint8Array(0x18);
  reg[0x15] = 0x0f; // famistudio_init and Furnace's reset both enable the four tone channels before the first logged tick
  const len = [0, 0, 0, 0], start = [false, false, false, false], decay = [0, 0, 0, 0], div = [0, 0, 0, 0];
  let linear = 0, linReload = false;
  return writes.map((tick) => {
    for (const [a, v] of tick) {
      const r = a - 0x4000;
      reg[r] = v;
      if (r < 0x10 && (r & 3) === 3) { const k = r >> 2; start[k] = true; if (reg[0x15] & (1 << k)) len[k] = LEN_TABLE[v >> 3]; if (k === 2) linReload = true; }
      if (r === 0x15) for (let k = 0; k < 4; k++) if (!(v & (1 << k))) len[k] = 0;
    }
    for (let q = 0; q < 4; q++) {
      for (const k of [0, 1, 3]) {
        const per = reg[k * 4] & 15;
        if (start[k]) { start[k] = false; decay[k] = 15; div[k] = per; }
        else if (div[k] === 0) { div[k] = per; if (decay[k] > 0) decay[k]--; else if (reg[k * 4] & 0x20) decay[k] = 15; }
        else div[k]--;
      }
      if (linReload) linear = reg[8] & 0x7f; else if (linear > 0) linear--;
      if (!(reg[8] & 0x80)) linReload = false;
      if (q & 1) for (let k = 0; k < 4; k++) if (len[k] > 0 && !(reg[k === 2 ? 8 : k * 4] & (k === 2 ? 0x80 : 0x20))) len[k]--;
    }
    const en = (k: number): boolean => (reg[0x15] & (1 << k)) !== 0 && len[k] > 0;
    const vol = (k: number): number => (reg[k * 4] & 0x10 ? reg[k * 4] & 15 : decay[k]);
    const pulse = (k: number): ChState => { const v = vol(k), p = reg[k * 4 + 2] | ((reg[k * 4 + 3] & 7) << 8); return en(k) && v > 0 && p >= 8 ? { period: p, vol: v, duty: reg[k * 4] >> 6, sweep: reg[k * 4 + 1], lin: 0, mode: 0 } : null; };
    const tp = reg[0xa] | ((reg[0xb] & 7) << 8);
    return [pulse(0), pulse(1), en(2) && linear > 0 && tp >= 2 ? { period: tp, vol: 15, duty: 0, sweep: 0, lin: 1, mode: 0 } : null, en(3) && vol(3) > 0 ? { period: reg[0xe] & 15, vol: vol(3), duty: 0, sweep: 0, lin: 0, mode: reg[0xe] >> 7 } : null];
  });
}

/** Furnace 2A03 clock per chip flag clockSel (nes.cpp setFlags): NTSC, PAL, Dendy. The ROM always runs NTSC, so a PAL
 *  song's reference periods are compared as frequencies (a PAL period plays lower than the same NTSC period). */
const FURNACE_CLOCK = [CPU_NTSC, 4433618.75 * 3 / 8, 4433618.75 * 2 / 5];

interface FirstBad { frame: number; field: string; expected: string; got: string; row?: string }
interface ChannelVerdict { ch: string; bad: number; /** frames whose reference pitch needs a period over 2047 on the NTSC ROM (PAL song): compared against the 2047 clamp */ range?: number; first?: FirstBad; big?: number; bigFirst?: FirstBad; byField?: Record<string, number>; label?: 'driver limit' | 'converter bug'; why?: string; /** bad frames no lossy entry or span excuses */ unexcused?: number; /** every bad frame (dropped after labelling) */ all?: FirstBad[] }
const CH_NAMES = ['pulse1', 'pulse2', 'triangle', 'noise', 'dpcm'];
// triangle `lin` is the counter's on/off (always 1 while the channel sounds): a held counter's value (control bit set) is inaudible; a finite one shows as sounding -> silent transitions.
const FIELDS: Array<keyof NonNullable<ChState>> = ['period', 'vol', 'duty', 'sweep', 'lin', 'mode'];
const fmt = (x: ChState | undefined): string => (x ? FIELDS.map((f) => `${f}=${x[f]}`).join(' ') : 'silent');

/** DPCM per frame: start (a $4015 write with bit 4), the rate/length latched at it, and the last $4015 bit 4 ("play"). */
/** `pcm`: the start is a Furnace PCM-mode stream ($4018 pseudo write), so only its timing compares (no DPCM rate/length/play). */
/** `sig` = hash of the sample bytes played ($4012/$4013 at the start, read from DPCM memory: the sample identity, addresses differ
 *  between Furnace and the ROM); `loop` = $4010 bit 6; `loopSig` = bytes of the region the DMC repeats (Furnace rewrites $4012/$4013
 *  after the start for a sample loop point, nes.cpp:487-493; FamiStudio repeats the whole sample). */
/** `dac` = last $4011 (DMC counter) value written this frame: Furnace writes it only for a note-map delta / effect, the ROM must match. */
type DpcmFrame = { start: boolean; rate: number; len: number; play: boolean; pcm?: boolean; loop?: boolean; sig?: string; loopSig?: string; dac?: number };
/** `banks`: FME-7 builds, the PRG bank of each 8 KB slice of `data`; a $401B pseudo write (FME-7 command 11 = $C000 bank) picks the slice. */
type DpcmMem = { addr: number; data: Uint8Array; banks?: number[] };
const refDpcmBlocks: DpcmMem[] = [];
const dpcmSig = (mem: DpcmMem | undefined, addr: number, len: number): string => {
  if (!mem) return 'no-mem';
  const o = 0xc000 + addr * 64 - mem.addr;
  return createHash('sha1').update(mem.data.subarray(Math.max(0, o), Math.max(0, o + len * 16 + 1))).digest('hex').slice(0, 8);
};
/** `mem`: the ROM's fixed DPCM area; without it, $401A pseudo writes select a Furnace VGM 0xC2 block. */
function dpcmFrames(writes: Array<Array<[number, number]>>, mem?: DpcmMem): DpcmFrame[] {
  let rate = 0, len = 0, play = false, loaded = false, pcm = false, addr = 0, loop = false, cur = mem?.banks ? { addr: mem.addr, data: mem.data.subarray(0, 0x2000) } : mem;
  return writes.map((tick) => {
    let start = false, sig: string | undefined, dac: number | undefined, sAddr = 0, sLen = 0;
    // $4015 bit 4 with no sample length ever written is the init enable, not a sample start.
    // Reference: Furnace writes $4015 = 0 only in its reset (nes.cpp softReset()), which also clears the DMC (apu_turn_on(), not in
    // the VGM): the $1F after it starts one byte at $C000, not the last sample again. The ROM writes that clear itself.
    for (const [a, v] of tick) { if (a === 0x4011) dac = v & 0x7f; else if (a === 0x4010) { rate = v & 15; loop = (v & 0x40) !== 0; } else if (a === 0x4012) addr = v; else if (a === 0x4013) { len = v; loaded = true; pcm = false; } else if (a === 0x4015) { if (!mem && v === 0) { rate = len = addr = 0; loop = false; } play = (v & 16) !== 0 && loaded; if (play) { start = true; sAddr = addr; sLen = len; } } else if (a === 0x4018) { start = true; pcm = true; } else if (a === 0x401a && !mem) cur = refDpcmBlocks[v]; else if (a === 0x401b && mem?.banks) { const k = mem.banks.indexOf(v); cur = { addr: mem.addr, data: mem.data.subarray(k * 0x2000, (k + 1) * 0x2000) }; } }
    // Hash after the whole tick: Furnace emits the bank switch (0xffff0004 -> VGM 0xC2 block) after the $4015 start it belongs to,
    // but its DMC reads dpcmMem through dpcmBank at fetch time, so the start plays from the new bank (Future_Re-ference frame 2853).
    if (start && !pcm) sig = dpcmSig(cur, sAddr, sLen);
    return { start, rate, len, play, pcm, loop, sig, loopSig: start && loop ? dpcmSig(cur, addr, len) : undefined, dac };
  });
}

/** Frame 0 = first frame any channel starts sounding (tone or DPCM start). A $4015 DPCM start with length register 0 (one byte) is
 *  not a sound: Furnace writes one on a note-off / 18xx row before the first sample (one_sided_love row 0, lag 10 -> 0). A PCM-mode
 *  ($4018, $4011 stream) start is a sound whatever $4013 holds (going_up_a_step_at_time frame 0, lag -24 -> 0). */
function firstOn(st: ChState[][], d: DpcmFrame[]): number {
  const a = st.findIndex((x) => x.some(Boolean)), b = d.findIndex((x) => x.start && (x.len > 0 || x.pcm === true));
  return a < 0 ? b : b < 0 ? a : Math.min(a, b);
}
{ // self-check of the two cases above
  const tone = [[null], [null], [{} as ChState]] as ChState[][];
  const len0 = dpcmFrames([[[0x4013, 0], [0x4015, 0x1f]], [], []]), pcm = dpcmFrames([[[0x4018, 1]], [], []]);
  if (firstOn(tone, len0) !== 2 || firstOn(tone, pcm) !== 0) throw new Error('firstOn self-check failed');
  const reset = dpcmFrames([[[0x4010, 4], [0x4012, 2], [0x4013, 28], [0x4015, 0x1f]], [[0x4015, 0], [0x4015, 0x1f]]]);
  if (!reset[1].start || reset[1].len !== 0 || reset[1].rate !== 0) throw new Error('chip reset self-check failed');
  // a bank block later in the same tick as the start is the bank the start plays from
  const blocks = refDpcmBlocks.length;
  refDpcmBlocks.push({ addr: 0xc000, data: Buffer.from([1, 1]) }, { addr: 0xc000, data: Buffer.from([2, 2]) });
  const late = dpcmFrames([[[0x401a, blocks]], [[0x4012, 0], [0x4013, 0], [0x4015, 0x1f], [0x401a, blocks + 1]]]);
  refDpcmBlocks.length = blocks;
  if (late[1].sig !== dpcmSig({ addr: 0xc000, data: Buffer.from([2, 2]) }, 0, 0)) throw new Error('same-tick DPCM bank self-check failed');
}

/** Exact per-frame compare, the ROM shifted by `lag` frames. Pulse/triangle/noise: silent-vs-sounding or any field differing is bad.
 *  Noise period is an index (not Hz) and DPCM is rate/length, so only pulse/triangle periods are rescaled for a PAL/Dendy reference clock. */
function lockstep(ref: ChState[][], got: ChState[][], rd: DpcmFrame[], gd: DpcmFrame[], lag: number, refClock: number, rowOf: (t: number) => string): ChannelVerdict[] {
  const out: ChannelVerdict[] = [];
  const n = ref.length;
  for (let ch = 0; ch < 5; ch++) {
    const v: ChannelVerdict = { ch: CH_NAMES[ch], bad: 0 };
    const note = (t: number, field: string, expected: string, g: string): void => { v.bad++; (v.byField ??= {})[field] = (v.byField[field] ?? 0) + 1; (v.all ??= []).push({ frame: t, field, expected, got: g }); v.first ??= { frame: t, field, expected, got: g, row: rowOf(t) }; };
    for (let t = 0; t < n; t++) {
      if (t + lag < 0) continue;
      if (ch === 4) {
        const a = rd[t], b = gd[t + lag] ?? { start: false, rate: 0, len: 0, play: false };
        if (a.start !== b.start) note(t, 'start', String(a.start), String(b.start));
        else if (a.pcm) continue;
        else if (a.start && a.rate !== b.rate) note(t, 'rate', String(a.rate), String(b.rate));
        else if (a.start && a.len !== b.len) note(t, 'length', String(a.len), String(b.len));
        else if (a.start && a.sig !== b.sig) note(t, 'sample', a.sig ?? '-', b.sig ?? '-');
        else if (a.start && (a.loop !== b.loop || a.loopSig !== b.loopSig)) note(t, 'loop', `${a.loop} ${a.loopSig ?? ''}`, `${b.loop} ${b.loopSig ?? ''}`);
        else if (a.play !== b.play) note(t, 'play', String(a.play), String(b.play));
        else if (a.dac !== b.dac) note(t, 'dac', String(a.dac ?? '-'), String(b.dac ?? '-'));
        continue;
      }
      const a = ref[t][ch], b = got[t + lag]?.[ch] ?? null;
      if (!a && !b) continue;
      if (!a || !b) { note(t, 'sounding', fmt(a), fmt(b)); continue; }
      for (const f of FIELDS) {
        let x = a[f];
        if (f === 'period' && ch !== 3 && refClock !== CPU_NTSC) x = Math.round((a.period + 1) * CPU_NTSC / refClock) - 1; // PAL/Dendy reference, same frequency
        // An NTSC 2A03 has no period over 2047: the ROM's nearest pitch is the clamp (PAL turtle_byte 1906 -> NTSC 2052).
        if (f === 'period' && x > 2047) { v.range = (v.range ?? 0) + 1; x = 2047; }
        if (x !== b[f]) {
          note(t, f, fmt(a), fmt(b));
          // audible pitch error: >= 50 cents on a tone channel, any index change on noise (rounding by one period is a few cents)
          if (f === 'period' && (ch === 3 || Math.abs(1200 * Math.log2((x + 1) / (b.period + 1))) >= 50)) { v.big = (v.big ?? 0) + 1; v.bigFirst ??= { frame: t, field: f, expected: fmt(a), got: fmt(b), row: rowOf(t) }; }
          break;
        }
      }
    }
    out.push(v);
  }
  return out;
}

/** "driver limit" when the exporter's own lossy record explains every bad frame; otherwise "converter bug", `first` = the first
 *  unexcused frame. Entries the exporter records with a frame span (note outside range, slide curve, volume under a baked macro)
 *  excuse only their span (pitchLossy), never the whole song. */
function labelChannels(chs: ChannelVerdict[], song: { lossy: string[]; pitchLossy: PitchLossySpan[] }, rowOf: (t: number) => string): void {
  // expansion-chip / subsong notes describe other channels, never an APU-channel mismatch
  // An entry naming a channel ("effect 11 on DPCM", "... on noise", "DPCM ...") excuses that channel only.
  const has = (re: RegExp, i: number): string | undefined => song.lossy.find((l) => !/^(expansion chip|other subsongs|note outside FamiStudio range|pitch slide curve not reachable|volume column under a running baked)/.test(l) && re.test(l)
    && (/ on DPCM|^DPCM/.test(l) ? i === 4 : / on noise/.test(l) ? i === 3 : /^effect 19/.test(l) ? i === 2 : true));
  const byField: Record<string, RegExp> = {
    // Each field is excused only by entries that change that field (Furnace NES 12xx duty, 13xy/14xy sweep, 19xx triangle linear counter, 11xx/18xx DPCM).
    period: /slide|vibrato|pitch|arp(?! step above B-8| macro longer than 240)|tempo|tick rate|note outside/i, sounding: /note cut|dropped to fit|tempo|tick rate|DPCM|delay|effect 19/i,
    vol: /volume|vol macro|envelope|tempo|tick rate/i, noise: /noise/i, env: /envelope/i, duty: /duty|start phase|effect 12/i, sweep: /sweep|effect 1[34]/i, lin: /volume|vol macro|note cut|tempo|tick rate|effect 19/i, mode: /noise/i,
    start: /DPCM|tempo|tick rate/i, rate: /DPCM/i, length: /DPCM/i, sample: /DPCM/i, loop: /DPCM/i, play: /DPCM|tempo|tick rate/i,
  };
  const excuse = (f: FirstBad, i: number): string | undefined =>
    song.pitchLossy.some((sp) => sp.ch === i && (sp.field === undefined || sp.field === f.field) && f.frame >= sp.from - 1 && f.frame <= sp.to + 1) ? 'pitchLossy span' : has(byField[f.field] ?? /$^/, i);
  chs.forEach((c, i) => {
    const all = c.all ?? [];
    delete c.all;
    if (!c.first) return;
    const open = all.filter((f) => !excuse(f, i));
    c.label = open.length ? 'converter bug' : 'driver limit';
    if (open.length) { c.unexcused = open.length; c.first = { ...open[0], row: rowOf(open[0].frame) }; } else c.why = excuse(c.first, i);
  });
}

/** 5B / AY per-frame audible state per channel (null = silent): tone period, volume (bit 4 = envelope), noise period, envelope period/shape.
 *  `regs` is per frame [register, value]; `seed` the state before frame 0. */
interface AyState { period: number; vol: number; noise: number; env: number }
const AY_FIELDS = ['period', 'vol', 'noise', 'env'] as const;
function ayStates(regs: Array<Array<[number, number]>>, frames: number, seed: Array<[number, number]> = []): Array<Array<AyState | null>> {
  const r = new Uint8Array(16);
  for (const [a, v] of seed) r[a] = v;
  return Array.from({ length: frames }, (_, t) => {
    for (const [a, v] of regs[t] ?? []) r[a] = v;
    return [0, 1, 2].map((c) => {
      const tone = !((r[7] >> c) & 1), noise = !((r[7] >> (c + 3)) & 1), vol = r[8 + c] & 0x1f;
      if ((!tone && !noise) || vol === 0) return null;
      return { period: tone ? ((r[c * 2 + 1] & 15) << 8) | r[c * 2] : -1, vol, noise: noise ? r[6] & 0x1f : -1, env: vol & 0x10 ? (r[11] | (r[12] << 8)) * 16 + (r[13] & 15) : -1 };
    });
  });
}
/** ROM bus writes -> per frame [register, value]: a $E000 write goes to the register last latched at $C000 (latch held across frames). */
function ayBus(writes: Array<Array<[number, number]>>): Array<Array<[number, number]>> {
  let latch = 0;
  return writes.map((fw) => fw.flatMap(([a, v]): Array<[number, number]> => { if (a === 0xc000) latch = v & 0x0f; return a === 0xe000 ? [[latch, v]] : []; }));
}
{ // self-check: latch pairing across frames, mixer and volume decide sounding
  const st = ayStates(ayBus([[[0xc000, 0], [0xe000, 0x34], [0xc000, 8]], [[0xe000, 0x0f], [0xc000, 9], [0xe000, 5]]]), 2, [[7, 0x38]]);
  if (st[0][0] !== null || st[1][0]?.period !== 0x34 || st[1][0]?.vol !== 15 || st[1][1]?.period !== 0) throw new Error('ayStates self-check failed');
}
/** Per-frame field compare of expansion channel states (5B, FDS), frame t of ref against t + lag of got. */
function chipLockstep<T extends object>(names: string[], fields: ReadonlyArray<keyof T & string>, ref: Array<Array<T | null>>, got: Array<Array<T | null>>, lag: number, rowOf: (t: number) => string): ChannelVerdict[] {
  return names.map((ch, c) => {
    const v: ChannelVerdict = { ch, bad: 0 };
    const f = (x: T | null): string => (x ? fields.map((k) => `${k}=${String(x[k])}`).join(' ') : 'silent');
    for (let t = 0; t < ref.length; t++) {
      if (t + lag < 0) continue;
      const a = ref[t][c], b = got[t + lag]?.[c] ?? null;
      if (!a && !b) continue;
      const field = !a || !b ? 'sounding' : fields.find((k) => a[k] !== b[k]);
      if (field) { v.bad++; (v.byField ??= {})[field] = (v.byField[field] ?? 0) + 1; (v.all ??= []).push({ frame: t, field, expected: f(a), got: f(b) }); v.first ??= { frame: t, field, expected: f(a), got: f(b), row: rowOf(t) }; }
    }
    return v;
  });
}

/** VGM NES APU command (0xB4 aa dd) register byte -> CPU address: 0x20-0x3E = $4080-$409E, 0x3F = $4023, 0x40-0x7F = $4040-$407F (VGM spec). */
function fdsVgmAddr(a: number): number { return a === 0x3f ? 0x4023 : a >= 0x40 ? 0x4000 + a : 0x4060 + a; }
/** FDS channel per frame from $4023/$4040-$408A writes (CPU addresses). Wave RAM takes writes only while $4089 bit 7 is set,
 *  the mod table ($4088) only while $4087 bit 7 halts the mod unit (hardware rules, applied to both sides). */
interface FdsState { period: number; vol: number; wave: string; modDepth: number; modFreq: number; modTable: string }
const FDS_FIELDS = ['period', 'vol', 'wave', 'modDepth', 'modFreq', 'modTable'] as const;
function fdsStates(writes: Array<Array<[number, number]>>, frames: number): Array<Array<FdsState | null>> {
  const r = new Uint8Array(0x90), wave = new Uint8Array(64), mod: number[] = [];
  let en = 0x83; // $4023 = $83 is written in the player reset (and the BIOS) before the first frame: sound I/O on
  return Array.from({ length: frames }, (_, t) => {
    for (const [a, v] of writes[t] ?? []) {
      if (a === 0x4023) en = v;
      else if (a >= 0x4040 && a < 0x4080) { if (r[0x89] & 0x80) wave[a - 0x4040] = v & 63; }
      else if (a === 0x4088) { if (r[0x87] & 0x80) { mod.push(v & 7); if (mod.length > 32) mod.shift(); } }
      else if (a >= 0x4080 && a <= 0x408a) r[a - 0x4000] = v;
    }
    const period = r[0x82] | ((r[0x83] & 15) << 8), vol = r[0x80] & 0x80 ? r[0x80] & 63 : -1 - (r[0x80] & 0x7f); // -1-x: envelope mode, x = direction/speed
    if (!(en & 2) || r[0x83] & 0x80 || period === 0 || vol === 0) return [null];
    // nes_fds.cpp: a halted mod unit and one at frequency 0 both never step the table: same state, -1 for both.
    const modFreq = r[0x86] | ((r[0x87] & 15) << 8);
    return [{ period, vol, wave: Buffer.from(wave).toString('hex'), modDepth: r[0x84] & 63, modFreq: r[0x87] & 0x80 || modFreq === 0 ? -1 : modFreq, modTable: mod.join('') }];
  });
}
{ // self-check: wave writes need $4089 bit 7, halt bit silences, VGM register mapping
  const st = fdsStates([[[0x4089, 0x80], [0x4040, 5], [0x4089, 0], [0x4041, 9], [0x4080, 0xa0], [0x4082, 0x34], [0x4083, 1]], [[0x4083, 0x81]]], 2);
  if (st[0][0]?.period !== 0x134 || st[0][0]?.vol !== 32 || !st[0][0]?.wave.startsWith('0500') || st[1][0] !== null || fdsVgmAddr(0x22) !== 0x4082 || fdsVgmAddr(0x3f) !== 0x4023 || fdsVgmAddr(0x40) !== 0x4040) throw new Error('fdsStates self-check failed');
  // Furnace writes $4087 = 0, FamiStudio leaves $4087 = $80 at mod depth 0: both must compare equal
  const run = (hi: number): number | undefined => fdsStates([[[0x4080, 0xa0], [0x4082, 0x34], [0x4083, 1], [0x4086, 0], [0x4087, hi]]], 1)[0][0]?.modFreq;
  if (run(0) !== run(0x80) || run(0x01) !== 0x100) throw new Error('fdsStates self-check failed: mod freq 0 must equal halted');
}

/** Expansion ports logged besides the APU, per chip. */
const EXP_RANGES: Partial<Record<FamistudioChip, Array<[number, number]>>> = {
  vrc6: [[0x9000, 0x9002], [0xa000, 0xa002], [0xb000, 0xb002]], mmc5: [[0x5000, 0x5007], [0x5015, 0x5015]], s5b: [[0xc000, 0xc000], [0xe000, 0xe000]], n163: [[0x4800, 0x4800], [0xf800, 0xf800]],
  fds: [[0x4023, 0x4023], [0x4040, 0x408a]],
};
const MESEN_FDS_BIOS = path.join(homedir(), 'Library/Application Support/Mesen2/Firmware/disksys.rom');
/** Mesen2 loads the FDS BIOS only from its Firmware folder: require --fds-bios and that folder to hold the same bytes (read-only check, nothing copied). */
function checkFdsBios(): void {
  if (!FDS_BIOS || !existsSync(FDS_BIOS)) throw new Error('FDS song: pass --fds-bios <path to your disksys.rom>');
  const want = createHash('sha1').update(readFileSync(FDS_BIOS)).digest('hex');
  if (!existsSync(MESEN_FDS_BIOS)) throw new Error(`Mesen2 reads the FDS BIOS only from ${MESEN_FDS_BIOS} (no command-line path); it is not there. The tool never copies it: put it there yourself.`);
  if (createHash('sha1').update(readFileSync(MESEN_FDS_BIOS)).digest('hex') !== want) throw new Error(`${MESEN_FDS_BIOS} differs from --fds-bios ${FDS_BIOS}`);
}

function writeResults(r: unknown): void { writeFileSync(`${RESULTS}.tmp`, `${JSON.stringify(r, null, 1)}\n`); renameSync(`${RESULTS}.tmp`, RESULTS); }

const results: Record<string, Verdict> = existsSync(RESULTS) ? JSON.parse(readFileSync(RESULTS, 'utf8')) : {};
const keyOf = (n: string) => (NSFE ? `${n} nsfe` : n);
const names = readdirSync(SONGS).filter((f) => f.endsWith('.fur')).map((f) => f.slice(0, -4)).filter((n) => !only || n === only).filter((n) => !failedOnly || results[keyOf(n)]?.pass === false);
const toolHash = createHash('sha1').update(PLAYER).update(readFileSync(import.meta.filename)).update(readFileSync(path.join(ROOT, 'src/lib/export/nes/famistudioSong.ts'))).digest('hex');
for (const file of names) {
  const name = S5B_FIXTURE ? `${file} +s5b-fixture` : N163_FIXTURE ? `${file} +n163-fixture` : file;
  const fur = readFileSync(path.join(SONGS, `${file}.fur`));
  const inputHash = createHash('sha1').update(fur).update(toolHash).digest('hex');
  if (!OUT && !only && !failedOnly && results[keyOf(name)]?.inputHash === inputHash && !results[keyOf(name)].error) { console.log(`[SKIP] ${name}`); continue; }
  let v: Verdict;
  try {
    const parsed = await parseFurnaceSong(fur.buffer.slice(fur.byteOffset, fur.byteOffset + fur.length));
    const m = S5B_FIXTURE ? withAy(parsed, 2) : N163_FIXTURE ? withN163(parsed) : parsed;
    if (m.systems[0] !== NES_SYSTEM && !m.systems.includes(MMC5_SYSTEM)) { console.log(`[SKIP] ${name}: first chip is system ${m.systems[0]}, not NES 2A03 (not an input for this check)`); delete results[keyOf(name)]; writeResults(results); continue; }
    const song = furnaceToFamistudio(m, 0, META.dpcmCap);
    const [player, meta] = playerImage(famistudioPlayerName(song));
    if (song.music.length > meta.musicCap) console.log(`  [SIZE] ${song.music.length} B > cap ${meta.musicCap}: header+instruments=${song.sizes.header} sampleTable=${song.sizes.samples} envelopes=${song.sizes.envelopes} streams(pulse1/pulse2/tri/noise/dpcm...)=${song.sizes.streams.join('/')}`);
    const fds = song.chip === 'fds';
    const prg = buildFamistudioRom(player, meta, song, { title: m.name || name, author: m.author });
    const rom = fds ? buildFamistudioFds(prg, readFileSync(path.join(ROOT, 'public/nes/screen.chr'))) : NSFE ? buildNsfe(prg, meta, song, { title: m.name || name, author: m.author }) : prg;
    if (OUT) writeFileSync(path.join(OUT, `${name}.${fds ? 'fds' : 'nes'}`), rom);
    const refAy: Array<Array<[number, number]>> = [], refFds: Array<Array<[number, number]>> = [];
    const romHz = song.pal ? 50 : 60; // PAL player (player-pal): 50 Hz frames, PAL periods
    const refWrites = furnaceTicks(path.join(SONGS, `${file}.fur`), romHz, MAX_FRAMES, refAy, refFds);
    // Reference first: Furnace stops writing at song end (-loops 0); compare the whole song up to and including its last register write.
    // Frames after it are not held state: Furnace has stopped ticking (its volume macros write no more), while the ROM plays on.
    const sub = m.subsongs[0];
    const hz = sub.hz > 0 ? sub.hz : 60;
    const spd = (sub.speedPattern?.length ? sub.speedPattern : [sub.speed1, sub.speed2 || sub.speed1]).reduce((x: number, y: number) => x + y, 0) / (sub.speedPattern?.length || 2);
    const vt = sub.virtualTempo > 0 && sub.virtualTempoD > 0 ? sub.virtualTempoD / sub.virtualTempo : 1;
    // An MMC5-first song has no 2A03 writes in the Furnace VGM: run the ROM for the song's estimated length instead (ROM-write report only).
    const refEnd = refWrites.map((w, t) => w.length > 0 || !!refAy[t]?.length || !!refFds[t]?.length).lastIndexOf(true) + 1 || (m.systems[0] !== NES_SYSTEM ? Math.min(MAX_FRAMES, Math.ceil(sub.ordersLen * sub.patLen * spd * vt * romHz / hz)) : 0);
    // Exact row from the exporter's own row timing (speed / groove / virtual tempo changes); average-speed estimate only without it.
    const rowOf = (t: number): string => {
      const rf = song.rowFrames;
      if (rf?.length) { let at = 'order 0 row 0'; for (let o = 0; o < rf.length; o++) for (let r = 0; r < rf[o].length; r++) if (rf[o][r] <= t) at = `order ${o} row ${r}`; return at; }
      const r = Math.floor((t * hz / romHz) / (spd * vt)); return `~order ${Math.floor(r / sub.patLen)} row ${r % sub.patLen}`;
    };
    const ref = apuStates(refWrites).slice(0, refEnd);
    const refD = dpcmFrames(refWrites).slice(0, refEnd);
    refDpcmBlocks.length = 0; // one song's blocks; refD already holds the sample hashes
    const lagGuess = Math.max(0, ...song.firstNoteFrames) + FIRST_NOTE_MARGIN;
    const ticks = refEnd + lagGuess + 60;
    if (fds) { console.log(`  [INFO] Furnace FDS reference: ${refFds.flat().length} writes in ${refFds.filter((w) => w?.length).length} frames, sounding ${fdsStates(refFds, refEnd).filter((f) => f[0]).length} of ${refEnd}`); checkFdsBios(); }
    const bankRanges: Array<[number, number]> = !meta.dpcmBanks ? [] : song.chip === 'mmc5' ? [[0x5116, 0x5116]] : song.chip === 'vrc7' ? [[0x9000, 0x9000]] : [[0x8000, 0x8000], [0xa000, 0xa000]]; // DPCM bank at $C000: MMC5 and VRC7 register, FME-7 command + value
    const run = mesen(rom, ticks, Math.ceil(ticks / 20) + 60, (song.chip && EXP_RANGES[song.chip]) || bankRanges.length ? [...APU_RANGES, ...(song.chip ? EXP_RANGES[song.chip] ?? [] : []), ...bankRanges] : undefined, { tickAddress: fds ? meta.nmiAddr : NSFE ? meta.nsfPlayAddr : nmiOf(rom, meta), region: song.pal ? undefined : 'Ntsc', fileName: fds ? 'p.fds' : NSFE ? 'p.nsfe' : undefined, ram: RAM_RANGE ? ramAddrs() : undefined }); // FDS: $DFFA is the boot stub (NMI 3), the music NMI is nmiAddr
    if (meta.dpcmBanks) { // bank register writes -> $401B pseudo write (bank at $C000), the rest of the checker sees APU writes only
      let cmd = -1;
      run.writes = run.writes.map((tick) => tick.flatMap(([a, v]): Array<[number, number]> => (a === 0x5116 || a === 0x9000 ? [[0x401b, v & 0x7f]] : a === 0x8000 ? ((cmd = v), []) : a === 0xa000 ? (cmd === 11 ? [[0x401b, v]] : []) : [[a, v]])));
    }
    const s = sounding(run.writes);
    // famistudio_init runs before the first NMI marker, so the harness drops its writes; replay the ones that set APU
    // state the frames depend on ($4015 = $0F, triangle $4008 = $80, noise length load $400F = 0; famistudio_ca65.s famistudio_init).
    const gotWrites = [[[0x4015, 0x0f], [0x4001, 0x08], [0x4005, 0x08], [0x4008, 0x80], [0x400f, 0x00], ...(run.writes[0] ?? [])] as Array<[number, number]>, ...run.writes.slice(1)];
    const got = apuStates(gotWrites);
    const gotD = dpcmFrames(run.writes, { addr: meta.dpcmAddr, data: song.dpcm, banks: meta.dpcmBanks });
    // Frame 0 = first frame any channel starts sounding (tone or DPCM start) on each side; the constant difference is the printed offset.
    const lag = firstOn(got, gotD) - firstOn(ref, refD);
    // PAL player: the ROM is on the reference's own clock (Mesen region from the NES 2.0 header), periods compare as written.
    const refClock = song.pal ? CPU_NTSC : FURNACE_CLOCK[Number(/clockSel=(\d)/.exec(m.chipFlags?.[0] ?? '')?.[1] ?? 0)] ?? CPU_NTSC;
    const channels = lockstep(ref, got, refD, gotD, lag, refClock, rowOf);
    if (RAM_RANGE) for (let t = RAM_RANGE[0]; t <= RAM_RANGE[1]; t++) { // RAM at tick marker t+lag+1 = after ROM frame t+lag's update
      const r = run.ram[t + lag + 1] ?? [], s16 = (lo: number, hi: number): number => ((hi << 8 | lo) << 16) >> 16;
      console.log(`  [RAM] frame ${t} ch ${RAM_CH[0]} period ref ${ref[t]?.[1]?.period} rom ${got[t + lag]?.[1]?.period} (FDS: see --dump) note ${r[0]} pitchEnv ${s16(r[1], r[2])} ptr ${r[3]} rep ${r[4]} fine ${(r[5] << 24) >> 24} slideStep ${r[6]} slidePitch ${s16(r[7], r[8])} writes ${(run.writes[t + lag] ?? []).filter(([a]) => a >= 0x4004 && a <= 0x4007).map(([a, v]) => `${a.toString(16)}=${v.toString(16)}`).join(' ')}`);
    }
    if (song.chip === 's5b') {
      // famistudio_init writes 5B register 7 = $38 (famistudio_ca65.s @init_s5b) before the first NMI marker: seed it, as $4015 above.
      const gotAy = ayStates(ayBus(run.writes), run.writes.length, [[7, 0x38]]);
      if (refAy.some((w) => w?.length)) channels.push(...chipLockstep(['5B A', '5B B', '5B C'], AY_FIELDS, ayStates(refAy, refEnd), gotAy, lag, rowOf));
      else console.log(`  [INFO] Furnace VGM has no AY (0xA0) writes: 5B is a ROM-write report only\n${[0, 1, 2].map((c) => `  5B ${'ABC'[c]}: first sounding frame ${gotAy.findIndex((f) => f[c]) < 0 ? 'never' : gotAy.findIndex((f) => f[c])}, ${gotAy.filter((f) => f[c]).length} sounding frames, ${new Set(gotAy.map((f) => f[c]?.period).filter((p) => p !== undefined)).size} distinct periods`).join('\n')}`);
    }
    if (fds) {
      const rf = fdsStates(refFds, refEnd), gf = fdsStates(run.writes, run.writes.length);
      if (DUMP) for (let t = DUMP[0]; t <= DUMP[1] && t < rf.length; t++) console.log('FDS', t, rf[t][0] ? `${rf[t][0]!.period}/${rf[t][0]!.vol}` : '-', '|', gf[t + lag]?.[0] ? `${gf[t + lag][0]!.period}/${gf[t + lag][0]!.vol}` : '-', `diff=${rf[t][0] && gf[t + lag]?.[0] ? FDS_FIELDS.filter((k) => rf[t][0]![k] !== gf[t + lag][0]![k]).join(',') : ''}`,  `w=${rf[t][0]?.wave.slice(0, 8)}/${gf[t + lag]?.[0]?.wave.slice(0, 8)}`, [refFds[t], run.writes[t + lag]].map((w) => (w ?? []).filter(([a]) => a >= 0x4080 && a <= 0x408a && a !== 0x4088).map(([a, v]) => `${(a & 0xff).toString(16)}=${v.toString(16)}`).join(' ')).join(' | '));
      if (refFds.some((w) => w?.length)) channels.push(...chipLockstep(['FDS'], FDS_FIELDS, rf, gf, lag, rowOf));
      else console.log('  [INFO] Furnace VGM has no FDS writes: FDS not compared');
    }
    labelChannels(channels, song, rowOf);
    const vrc6 = song.chip === 'vrc6';
    if (vrc6 || song.chip === 'mmc5') {
      // No Furnace reference exists for VRC6 / MMC5 (-vgmout has neither): report what the ROM writes per expansion channel (Mesen bus writes).
      // VRC6: vol / lo / hi at base+0/1/2, on = hi bit 7. MMC5 pulses: $5000/$5004 vol, lo +2, hi +3 (period bits 0-2), on = $5015 enable bit.
      const names = vrc6 ? ['VRC6 pulse 1', 'VRC6 pulse 2', 'VRC6 saw'] : ['MMC5 pulse 1', 'MMC5 pulse 2'];
      const base = vrc6 ? [0x9000, 0xa000, 0xb000] : [0x5000, 0x5004], [lA, hA] = vrc6 ? [1, 2] : [2, 3];
      const vol = names.map(() => 0), hi = names.map(() => 0), lo = names.map(() => 0);
      const on: number[][] = names.map(() => []), periods: Array<Set<number>> = names.map(() => new Set());
      // famistudio_init writes $5015 = $03 (famistudio_ca65.s @init_mmc5) before the first NMI marker, so the harness drops it: seed it, as $4015 above.
      let en = 0x03;
      run.writes.forEach((fw, t) => {
        for (const [a, val] of fw) {
          if (a === 0x5015) en = val;
          for (let c = 0; c < names.length; c++) { if (a === base[c]) vol[c] = val; else if (a === base[c] + lA) lo[c] = val; else if (a === base[c] + hA) hi[c] = val; }
        }
        for (let c = 0; c < names.length; c++) {
          const sounding = vrc6 ? (hi[c] & 0x80) && (vol[c] & (c === 2 ? 0x3f : 0x0f)) : (en >> c) & 1 && vol[c] & 0x0f;
          if (sounding) { on[c].push(t); periods[c].add(((hi[c] & (vrc6 ? 15 : 7)) << 8) | lo[c]); }
        }
      });
      console.log(names.map((n, c) => `  ${n}: first sounding frame ${on[c][0] ?? 'never'}, ${on[c].length} sounding frames, ${periods[c].size} distinct periods`).join('\n'));
    }
    if (song.chip === 'n163') {
      // No Furnace reference for N163 (-vgmout has none): ROM-write report only. $F800 = RAM address (bit 7 auto-increment),
      // $4800 = data. Channel k of an n-channel set uses RAM $78 - 8k..$7F - 8k: freq lo/mid/hi at +0/+2/+4 (bits 0-1), volume at +7 low nibble.
      const n = song.n163Channels ?? 8, ram = new Uint8Array(128), on: number[][] = Array.from({ length: n }, () => []), freqs = Array.from({ length: n }, () => new Set<number>());
      let addr = 0, inc = 0, waveWrites = 0;
      run.writes.forEach((fw, t) => {
        for (const [a, val] of fw) {
          if (a === 0xf800) { addr = val & 0x7f; inc = val & 0x80; } else if (a === 0x4800) { ram[addr] = val; if (addr < 0x78 - 8 * (n - 1)) waveWrites++; if (inc) addr = (addr + 1) & 0x7f; }
        }
        for (let k = 0; k < n; k++) { const b = 0x78 - 8 * k; if (ram[b + 7] & 15) { on[k].push(t); freqs[k].add(ram[b] | (ram[b + 2] << 8) | ((ram[b + 4] & 3) << 16)); } }
      });
      console.log(`  N163 channel count register: ${((ram[0x7f] >> 4) & 7) + 1}, wave RAM writes: ${waveWrites}\n${on.map((o, k) => `  N163 ${k + 1}: first sounding frame ${o[0] ?? 'never'}, ${o.length} sounding frames, ${freqs[k].size} distinct frequencies`).join('\n')}`);
    }
    if (DUMP) for (let t = DUMP[0]; t <= DUMP[1] && t < ref.length; t++) console.log(t, ref[t].map((x) => (x ? `${x.period}/${x.vol}d${x.duty}` : '-').padStart(8)).join(' '), ' | ', (got[t + lag] ?? []).map((x) => (x ? `${x.period}/${x.vol}d${x.duty}` : '-').padStart(8)).join(' '));
    // Furnace's own first pulse 1 pitch: a note-number formula guessed the octave (2x off). The reference periods are on the
    // song's clock (PAL oby1 / the_best-1990 / turtle_byte), the ROM's on NTSC: rescale to Hz on the reference clock.
    const refHz = sounding(refWrites).firstHz;
    const wantHz = refHz === undefined ? undefined : Math.round(refHz * refClock / CPU_NTSC);
    v = { inputHash, pass: channels.every((c) => c.bad === 0) && run.writes.length >= refEnd + lag, channels, ticks: run.writes.length, got: run.writes.flat().length, sounding: s.frames, hasNotes: song.channelsWithNotes, firstHz: s.firstHz, wantHz, romBytes: rom.length, songBytes: song.music.length, dpcmBytes: song.dpcm.length, lossy: song.lossy, lag };
    console.log(`  frames=${refEnd} offset(ROM-Furnace first sound)=${lag}`);
  } catch (e) {
    v = { inputHash, pass: false, ticks: 0, got: 0, sounding: [], hasNotes: [], error: e instanceof Error ? e.message : String(e) };
  }
  results[keyOf(name)] = v;
  writeResults(results);
  for (const label of ['driver limit', 'converter bug'] as const) {
    for (const c of (v.channels ?? []).filter((x) => x.label === label)) console.log(`  [${label.toUpperCase()}] ${c.ch} bad=${c.bad}${c.unexcused ? ` unexcused=${c.unexcused}` : ''} big=${c.big ?? 0}${c.byField ? ` fields=${JSON.stringify(c.byField)}` : ''}${c.bigFirst ? ` bigFirst: frame ${c.bigFirst.frame} ${c.bigFirst.row ?? ''} {${c.bigFirst.expected}} got{${c.bigFirst.got}}` : ''} first: frame ${c.first!.frame} ${c.first!.row ?? ''} field=${c.first!.field} expected{${c.first!.expected}} got{${c.first!.got}}${c.why ? ` (lossy: ${c.why})` : ''}`);
  }
  console.log(`${v.pass ? '[OK]' : '[FAIL]'} ${name} frames=${v.ticks} sound=${v.sounding.join('/')} notes=${v.hasNotes.map((n) => (n ? 1 : 0)).join('')} song=${v.songBytes ?? '-'}B dpcm=${v.dpcmBytes ?? '-'}B lossy=${v.lossy?.length ?? '-'} lag=${v.lag ?? '-'} ntscRange=${(v.channels ?? []).map((c) => c.range ?? 0).join('/')} driverLimit=${(v.channels ?? []).filter((c) => c.label === 'driver limit').length} converterBug=${(v.channels ?? []).filter((c) => c.label === 'converter bug').length}${v.error ? ` error=${v.error}` : ''}`);
}

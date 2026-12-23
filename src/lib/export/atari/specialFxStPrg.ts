/**
 * specialFxStPrg.ts - a Special FX ST song (.doda) as an Atari ST program that runs the original 68000 replay ripped
 * with the song. Nothing is converted: the module (with the grid's note edits from SpecialFXExporter) follows a small
 * adapter that maps the SNDH runner's init +0 / exit +4 / play +8 to the driver's own routines.
 *
 * The entry points are found the way the UADE eagleplayer finds the tables (third-party/uade-3.05/amigasrc/players/
 * wanted_team/SpecialFX_ST/src/Special FX ST_v3.asm):
 * - Init: Find1 searches the first `asl.w #3,d0` ($E740). Before it sit the original Init's `bsr.w reset`, optionally
 *   after `movem.l`, the tick counter clear and the song number check (lbC000226).
 * - Play: the original Play head (lbC000462) `tst.b off; bne.w; move.b #$ff,mixer; bclr #0,state`.
 * - Exit: the reset routine Init calls first (lbC000388: voices off, Timer A off, YM reset).
 *
 * Three builds of the same driver exist; they differ only in how code reaches the variable block at the module start:
 * - PC-relative (`lea d16(pc),a6`: Pushover, Wild Wheels). Runs anywhere.
 * - Absolute (`abs.l`, 22 game rips). The rip holds the addresses of the game it came from, all of them inside the
 *   module itself, so every such operand becomes a GEMDOS relocation.
 * - A6-relative (Lost Patrol, a6 = 0 in the game, variables at $7D5A). The adapter sets a6 before each call; the one
 *   absolute read left is relocated.
 */
import { analyseSpecialFX } from '@/lib/import/formats/SpecialFXParser';
import { packRunnerPrg, type RunnerScreenMeta } from './sndhPrg';

/** Played from the runner's Timer C at the VBL rate the games call the replay. */
export const SPECIAL_FX_ST_RATE_HZ = 50;

/** Play head of the PC-relative build; null words are pc displacements. */
const PLAY_HEAD_PC: readonly (number | null)[] = [0x4dfa, null, 0x4a16, 0x6600, null, 0x4dfa, null, 0x1cbc, 0x00ff, 0x4dfa, null, 0x0896, 0x0000];
/** Play head of the absolute build: move.b #$ff,mixer.l; bclr #0,state.l. */
const PLAY_HEAD_ABS: readonly (number | null)[] = [0x13fc, 0x00ff, null, null, 0x08b9, 0x0000];
/** Play head of the a6-relative build: tst.b off(a6); bne.w; move.b #$ff,mixer(a6); bclr #0,state(a6). */
const PLAY_HEAD_A6: readonly (number | null)[] = [0x4a2e, null, 0x6600, null, 0x1d7c, 0x00ff, null, 0x08ae, 0x0000];

/** Voice record: 74 bytes, six of them; the first holds the constant $00090800 at +70. The mixer byte is voice 0 + $1C3. */
const VOICE_MARK = [0x0009, 0x0800] as const;
const VOICE_MARK_AT = 70;
const MIXER_FROM_VOICES = 0x1c3;
const CODE_FROM_VOICES = 0x1c6;
/** The YM period table that follows the code. */
const PERIOD_TABLE = [0x0ef8, 0x0e10] as const;

/** Every opcode the absolute builds use with an abs.l operand, by the operand's distance from the opcode word. */
const ABS_OPERAND_AT: Readonly<Record<number, readonly number[]>> = {
  2: [0x1039, 0x1239, 0x13c0, 0x13c1, 0x13f9, 0x23c8, 0x23c9, 0x23d0, 0x23f9, 0x33c0, 0x3439, 0x41f9, 0x4239, 0x4279, 0x42b9, 0x43f9,
    0x45f9, 0x4a39, 0x4a79, 0x5279, 0xb239, 0xc039, 0xc239],
  4: [0x13fc, 0x33fc, 0x08b9, 0x08f9, 0x48f9, 0x4cf9, 0x33e9, 0x23e8, 0x13f0],
  6: [0x23f9, 0x13f9],
};

export interface SpecialFxStEntries {
  init: number; play: number; exit: number; songs: number;
  /** Address of the module's first byte in the game: absolute operands and a6 displacements count from it. */
  gameBase: number;
  /** The game's a6 is 0 and the variables are a6-relative. */
  a6Relative: boolean;
  /** File offsets of the abs.l operands that point into the module, ascending. */
  relocs: number[];
}

const word = (d: Uint8Array, i: number): number => (d[i] << 8) | d[i + 1];
const long = (d: Uint8Array, i: number): number => word(d, i) * 0x10000 + word(d, i + 2);
const s16 = (x: number): number => (x & 0x8000 ? x - 0x10000 : x);

function find(d: Uint8Array, head: readonly (number | null)[], from = 0): number {
  for (let i = from; i + head.length * 2 <= d.length; i += 2) {
    if (head.every((v, k) => v === null || word(d, i + 2 * k) === v)) return i;
  }
  return -1;
}

/** The driver's init / play / exit offsets, song count and relocations, or null when this is not a known build. */
export function findSpecialFxStEntries(d: Uint8Array): SpecialFxStEntries | null {
  const songs = analyseSpecialFX(d)?.subsongs ?? 0;
  const asl = find(d, [0xe740]);
  let bsr = asl;
  while (bsr >= 0 && bsr > asl - 40 && word(d, bsr) !== 0x6100) bsr -= 2;
  if (songs === 0 || asl < 0 || bsr < 0 || word(d, bsr) !== 0x6100) return null;
  const init = bsr >= 4 && word(d, bsr - 4) === 0x48e7 ? bsr - 4 : bsr; // keep the movem push paired with its pop
  const exit = bsr + 2 + s16(word(d, bsr + 2));

  const pc = find(d, PLAY_HEAD_PC);
  if (pc >= 0) return { init, play: pc, exit, songs, gameBase: 0, a6Relative: false, relocs: [] };

  const voices = find(d, VOICE_MARK) - VOICE_MARK_AT;
  const end = find(d, PERIOD_TABLE);
  if (voices < 0 || end < 0) return null;
  const a6 = find(d, PLAY_HEAD_A6);
  const abs = find(d, PLAY_HEAD_ABS);
  if (a6 < 0 && abs < 0) return null;
  const mixer = a6 >= 0 ? word(d, a6 + 12) : long(d, abs + 4);
  const gameBase = mixer - MIXER_FROM_VOICES - voices;
  if (gameBase < 0) return null;
  // The absolute Play may start with tst.b off.l; bne.w.
  const guarded = abs >= 10 && word(d, abs - 10) === 0x4a39 && word(d, abs - 4) === 0x6600;
  const relocs: number[] = [];
  for (let i = voices + CODE_FROM_VOICES + 2; i + 4 <= end; i += 2) {
    const target = long(d, i);
    if (target < gameBase || target >= gameBase + d.length) continue;
    if (![2, 4, 6].some((at) => ABS_OPERAND_AT[at].includes(word(d, i - at)))) continue;
    relocs.push(i);
    i += 2;
  }
  return { init, play: a6 >= 0 ? a6 : guarded ? abs - 10 : abs, exit, songs, gameBase, a6Relative: a6 >= 0, relocs };
}

/**
 * Offset of the music-voices enable byte, or -1. Play ends with `move.b en1,d0; and.b busy1,d0; move.b en2,d1;
 * and.b busy2,d1; or.b d1,d0; beq.w rts` before the YM register loop ($FFFF8800), and with en1 = 0 it also sets the
 * mixer byte to $FF (all off) first. The voices Init starts set bit 0 of busy1 (`bset #0`), so en1 must have bit 0 set
 * or Play never writes the YM. Nothing in the driver writes en1/en2: the game does. Pushover menu: en1 $01, en2 $03,
 * busy $1A/$1B (Play $62A..$63C, mixer-off $53C); Wild Wheels title: en1 $02, en2 $03 (Play $3E8), already $01 in the file.
 */
export function findSpecialFxStMusicEnable(d: Uint8Array, gameBase = 0): number {
  const pc = find(d, [0x103a, null, 0xc03a, null, 0x123a, null, 0xc23a, null, 0x8001]);
  if (pc >= 0) return pc + 2 + s16(word(d, pc + 2));
  const abs = find(d, [0x1039, null, null, 0xc039, null, null, 0x1239, null, null, 0xc239, null, null, 0x8001]);
  if (abs >= 0) return long(d, abs + 2) - gameBase;
  const a6 = find(d, [0x102e, null, 0xc02e, null, 0x122e, null, 0xc22e, null, 0x8001]);
  return a6 >= 0 ? word(d, a6 + 2) - gameBase : -1;
}

/**
 * The command jump table (word offsets, each from its own entry) after `jmp 0(a0,d0.w)`. Handler 1 starts right after the
 * closing `moveq #0,d7; moveq #0,d0; moveq #0,d1; bra.w` of handler 0. battlecommand.doda breaks that: its handler 0
 * writes Timer A with an abs.l where the table was made for an abs.w, so every entry but the first lands 2 bytes early,
 * inside the bra.w before it, and the file cannot play on a 68000 as ripped (Wanted Team's replay reads only the tables).
 * Returns the file offsets of the entries to move and the distance; no offsets when the table fits its code.
 */
export function specialFxStCommandTableRepair(d: Uint8Array): { entries: number[]; by: number } {
  const table = find(d, [0x4ef0, 0x0000]) + 4;
  const close = find(d, [0x7e00, 0x7000, 0x7200, 0x6000], table);
  if (table < 4 || close < 0) return { entries: [], by: 0 };
  const by = close + 10 - (table + 2 + word(d, table + 2));
  const entries: number[] = [];
  for (let i = table + 2; by && i < table + word(d, table); i += 2) if (word(d, i)) entries.push(i);
  return { entries, by };
}

const braW = (from: number, to: number): number[] => {
  const disp = to - (from + 2);
  return [0x60, 0x00, (disp >> 8) & 0xff, disp & 0xff];
};

const words = (...w: number[]): number[] => w.flatMap((x) => [(x >> 8) & 0xff, x & 0xff]);

/**
 * init +0 / exit +4 / play +8 as bra.w in front of the module; the a6-relative build goes through `lea module-gameBase,a6`
 * first. The MFP's Timer A interrupt stays off (the enable was the game's, not the driver's): the sampled drums it plays
 * lie outside every rip (the sample table is missing or points past the end of the file), so there is nothing to play.
 */
function adapter(at: SpecialFxStEntries): number[] {
  const targets = [at.init, at.exit, at.play];
  if (!at.a6Relative) return targets.flatMap((to, k) => braW(4 * k, 12 + to));
  const size = 12 + 8 * targets.length;
  return [
    ...targets.flatMap((_, k) => braW(4 * k, 12 + 8 * k)),
    ...targets.flatMap((to, k) => [...words(0x4dfa, size - at.gameBase - (12 + 8 * k + 2)), ...braW(12 + 8 * k + 4, size + to)]),
  ];
}

/** `doda` is the module; `subsong` is 0-based (the driver's Init takes it 1-based in d0). */
export function packSpecialFxStPrg(doda: Uint8Array, subsong: number, meta: RunnerScreenMeta = {}): Uint8Array {
  const at = findSpecialFxStEntries(doda);
  if (!at) throw new Error('The init and play routines of the Special FX ST replay were not found in this file.');
  if (subsong < 0 || subsong >= at.songs) throw new Error(`Song ${subsong + 1} is outside 1 to ${at.songs}.`);
  const enable = findSpecialFxStMusicEnable(doda, at.gameBase);
  if (enable < 0 || enable >= doda.length) throw new Error('This Special FX ST build has no music-enable test before its YM writes, so the program cannot switch its music on.');
  const head = adapter(at);
  const base = head.length;
  const driver = new Uint8Array(base + doda.length);
  driver.set(head);
  driver.set(doda, base);
  driver[base + enable] |= 1; // the game's "music on" (see findSpecialFxStMusicEnable); the effects group stays as the file has it
  const dv = new DataView(driver.buffer);
  const table = specialFxStCommandTableRepair(doda);
  for (const o of table.entries) dv.setUint16(base + o, dv.getUint16(base + o) + table.by);
  const relocs = at.relocs.map((o) => base + o);
  for (const o of relocs) dv.setUint32(o, dv.getUint32(o) - at.gameBase + base);
  return packRunnerPrg(driver, SPECIAL_FX_ST_RATE_HZ, subsong + 1, { ...meta, song: subsong + 1, songs: at.songs }, relocs);
}

/** The live song is a Special FX ST module (doda.* / *.doda); the pack refuses files without the known replay. */
export function specialFxStPrgAvailable(fileName: string | null | undefined): boolean {
  return !!fileName && /\.doda$|^doda\./i.test(fileName.split('/').pop() ?? '');
}

export async function exportSpecialFxStPrg(): Promise<{ prg: Uint8Array }> {
  const { liveTrackerSong } = await import('@/lib/song/liveSong');
  const { exportSpecialFX } = await import('@/lib/export/SpecialFXExporter');
  const song = liveTrackerSong();
  const { data } = await exportSpecialFX(song);
  const { useProjectStore } = await import('@/stores/useProjectStore');
  const { name, author } = useProjectStore.getState().metadata;
  return { prg: packSpecialFxStPrg(data, song.fileSubsongs?.current ?? 0, { title: name, author: author === 'Unknown' ? '' : author }) };
}

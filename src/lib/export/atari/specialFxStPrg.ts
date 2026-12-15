/**
 * specialFxStPrg.ts - a Special FX ST song (.doda) as an Atari ST program that runs the original 68000 replay ripped
 * with the song. Nothing is converted: the module bytes (with the grid's note edits from SpecialFXExporter) follow a
 * 12-byte bra.w adapter that maps the SNDH runner's init +0 / exit +4 / play +8 to the driver's own routines.
 *
 * The entry points are found the way the UADE eagleplayer finds the tables (third-party/uade-3.05/amigasrc/players/
 * wanted_team/SpecialFX_ST/src/Special FX ST_v3.asm):
 * - Init: Find1 searches `asl.w #3,d0` ($E740) after `lea table(pc),a0`. Before it sit the original Init's
 *   `bsr.w reset; clr.w counter; subq.w #1,d0; bmi.w; cmpi.w #songs,d0; bcc.w`, optionally after `movem.l` (lbC000226).
 * - Play: the original Play head (lbC000462) `tst.b off; bne.w; move.b #$ff,flag; bclr #0,state`.
 * - Exit: the reset routine Init calls first (lbC000388: voices off, Timer A off, YM reset).
 * Only builds that address their variables PC-relative (`lea d16(pc),a6`) match both patterns, and only those run at any
 * load address. Builds with absolute variable addresses (most game rips) do not match and are refused.
 */
import { packRunnerPrg, type RunnerScreenMeta } from './sndhPrg';

/** Played from the runner's Timer C at the VBL rate the games call the replay. */
export const SPECIAL_FX_ST_RATE_HZ = 50;

/** Init head before Find1's `asl.w #3,d0`, as (offset from $E740, word). */
const INIT_HEAD: readonly (readonly [number, number])[] = [
  [0, 0xe740], [-4, 0x41fa], [-8, 0x6400], [-12, 0xb07c], [-16, 0x6b00], [-18, 0x5340], [-20, 0x4256], [-24, 0x4dfa], [-28, 0x6100],
];
/** Play head; null words are pc displacements. */
const PLAY_HEAD: readonly (number | null)[] = [0x4dfa, null, 0x4a16, 0x6600, null, 0x4dfa, null, 0x1cbc, 0x00ff, 0x4dfa, null, 0x0896, 0x0000];

export interface SpecialFxStEntries { init: number; play: number; exit: number; songs: number }

const word = (d: Uint8Array, i: number): number => (d[i] << 8) | d[i + 1];
const s16 = (x: number): number => (x & 0x8000 ? x - 0x10000 : x);

/** The driver's init / play / exit offsets and song count, or null when the build is not a position-independent one. */
export function findSpecialFxStEntries(d: Uint8Array): SpecialFxStEntries | null {
  let bsr = -1;
  for (let e = 28; e + 1 < d.length; e += 2) {
    if (INIT_HEAD.every(([o, v]) => word(d, e + o) === v)) { bsr = e - 28; break; }
  }
  if (bsr < 0) return null;
  let play = -1;
  for (let i = 0; i + PLAY_HEAD.length * 2 <= d.length; i += 2) {
    if (PLAY_HEAD.every((v, k) => v === null || word(d, i + 2 * k) === v)) { play = i; break; }
  }
  if (play < 0) return null;
  const init = bsr >= 4 && word(d, bsr - 4) === 0x48e7 ? bsr - 4 : bsr; // keep the movem push paired with its pop
  return { init, play, exit: bsr + 2 + s16(word(d, bsr + 2)), songs: word(d, bsr + 18) };
}

/**
 * Offset of the music-voices enable byte, or -1. Play ends with `move.b en1(pc),d0; and.b busy1(pc),d0;
 * move.b en2(pc),d1; and.b busy2(pc),d1; or.b d1,d0; beq.w rts` before the YM register loop ($FFFF8800), and with en1 = 0
 * it also sets the mixer byte to $FF (all off) first. The voices Init starts set bit 0 of busy1 (`bset #0`), so en1 must
 * have bit 0 set or Play never writes the YM. Nothing in the driver writes en1/en2: the game does. Pushover menu: en1 $01,
 * en2 $03, busy $1A/$1B (Play $62A..$63C, mixer-off $53C); Wild Wheels title: en1 $02, en2 $03 (Play $3E8), already $01 in the file.
 */
export function findSpecialFxStMusicEnable(d: Uint8Array): number {
  for (let i = 0; i + 16 <= d.length; i += 2) {
    if (word(d, i) === 0x103a && word(d, i + 4) === 0xc03a && word(d, i + 8) === 0x123a && word(d, i + 12) === 0xc23a && word(d, i + 16) === 0x8001) {
      return i + 2 + s16(word(d, i + 2));
    }
  }
  return -1;
}

const braW = (from: number, to: number): number[] => {
  const disp = to - (from + 2);
  return [0x60, 0x00, (disp >> 8) & 0xff, disp & 0xff];
};

/** `doda` is the module; `subsong` is 0-based (the driver's Init takes it 1-based in d0). */
export function packSpecialFxStPrg(doda: Uint8Array, subsong: number, meta: RunnerScreenMeta = {}): Uint8Array {
  const at = findSpecialFxStEntries(doda);
  if (!at) {
    throw new Error('This Special FX ST build addresses its variables at fixed game addresses, so its replay cannot run at another address. Only the position-independent builds (Pushover, Wild Wheels title and jingles) export as an Atari ST program.');
  }
  if (subsong < 0 || subsong >= at.songs) throw new Error(`Song ${subsong + 1} is outside 1 to ${at.songs}.`);
  const enable = findSpecialFxStMusicEnable(doda);
  if (enable < 0) throw new Error('This Special FX ST build has no music-enable test before its YM writes, so the program cannot switch its music on.');
  const base = 12;
  const driver = new Uint8Array(base + doda.length);
  driver.set([...braW(0, base + at.init), ...braW(4, base + at.exit), ...braW(8, base + at.play)]);
  driver.set(doda, base);
  driver[base + enable] |= 1; // the game's "music on" (see findSpecialFxStMusicEnable); the effects group stays as the file has it
  return packRunnerPrg(driver, SPECIAL_FX_ST_RATE_HZ, subsong + 1, { ...meta, song: subsong + 1, songs: at.songs });
}

/** The live song is a Special FX ST module (doda.* / *.doda); the pack refuses builds it cannot run. */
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

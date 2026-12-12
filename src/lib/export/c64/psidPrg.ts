/**
 * Commodore 64 program from a PSID file: the tune's own 6502 player, nothing converted. The payload stays at its
 * load address; buildC64Prg adds the player screen and a CIA 1 timer IRQ that calls init once with the subtune and
 * play per tick. Tick rate per the header speed flag: 0 = vertical blank (50 Hz PAL / 60 Hz NTSC), 1 = CIA timer at
 * the KERNAL default period, or the period the tune's init writes.
 */
import { buildC64Prg, c64CpuClock } from './c64Prg';

/** KERNAL default CIA 1 timer A period (the 60 Hz jiffy IRQ) on PAL / NTSC machines. */
const KERNAL_CIA_LATCH = { pal: 0x4025, ntsc: 0x4295 } as const;

export interface PsidHeader {
  magic: 'PSID' | 'RSID'; version: number; load: number; init: number; play: number; songs: number; startSong: number;
  speed: number; flags: number; name: string; author: string; payload: Uint8Array; secondSid: number;
}

const latin1 = (b: Uint8Array): string => String.fromCharCode(...b.subarray(0, b.indexOf(0) < 0 ? b.length : b.indexOf(0))).trim();

export function parsePsid(f: Uint8Array): PsidHeader | null {
  if (f.length < 0x7c) return null;
  const magic = String.fromCharCode(f[0], f[1], f[2], f[3]);
  if (magic !== 'PSID' && magic !== 'RSID') return null;
  const w = (o: number): number => (f[o] << 8) | f[o + 1];
  const version = w(4), offset = w(6);
  let load = w(8), payload = f.subarray(offset);
  if (load === 0) { load = payload[0] | (payload[1] << 8); payload = payload.subarray(2); }
  return {
    magic, version, load, init: w(0xa) || load, play: w(0xc), songs: w(0xe), startSong: w(0x10),
    speed: ((f[0x12] << 24) | (f[0x13] << 16) | (f[0x14] << 8) | f[0x15]) >>> 0,
    flags: version >= 2 ? w(0x76) : 0, name: latin1(f.subarray(0x16, 0x36)), author: latin1(f.subarray(0x36, 0x56)),
    payload, secondSid: version >= 3 ? f[0x7a] : 0,
  };
}

/**
 * Scroller message: the player's default "TITLE BY AUTHOR   ***   " (c64Prg.ts) followed by `extra`, or undefined when
 * there is no extra text so buildC64Prg keeps its own default. buildC64Prg cuts the message at 250 characters.
 */
export function c64Message(title: string, author: string, extra: string): string | undefined {
  return extra ? `${title} BY ${author}   ***   ${extra}   ***   ` : undefined;
}

/** `song`: 0-based subtune (default: the header's start song); `meters`: see buildC64Prg; `extra`: scroller text after title and author. Throws a message naming the reason for any file it refuses. */
export function psidToC64Prg(file: Uint8Array, song?: number, meters = true, extra = ''): { prg: Uint8Array; hz: number; ntsc: boolean; song: number; cia: boolean } {
  const h = parsePsid(file);
  if (!h) throw new Error('Not a PSID/RSID file.');
  if (h.magic === 'RSID') throw new Error('RSID tunes need the real-machine start-up environment (own interrupts, BASIC or KERNAL state); this program wrapper cannot provide it.');
  if (h.play === 0) throw new Error('This tune installs its own interrupt (play address 0); the program wrapper cannot drive it.');
  if (h.flags & 2) throw new Error('This tune is PlaySID-specific (digi samples through the PlaySID extension); a real Commodore 64 cannot play it.');
  if (h.secondSid) throw new Error('The Commodore 64 program plays one SID; this tune uses two.');
  const n = Math.max(1, h.songs), s = Math.min(n - 1, Math.max(0, song ?? h.startSong - 1));
  const cia = ((s < 32 ? h.speed >>> s : h.speed >>> 31) & 1) === 1;
  const ntsc = ((h.flags >> 2) & 3) === 2;
  const clock = c64CpuClock(ntsc);
  // hz such that buildC64Prg's latch (round(clock / hz) - 1) is the KERNAL period.
  const hz = cia ? clock / ((ntsc ? KERNAL_CIA_LATCH.ntsc : KERNAL_CIA_LATCH.pal) + 1) : ntsc ? 60 : 50;
  const player = new Uint8Array(h.payload.length + 2);
  player[0] = h.load & 0xff; player[1] = h.load >> 8;
  player.set(h.payload, 2);
  const prg = buildC64Prg(player, h.name, h.author, c64Message(h.name, h.author, extra), { hz, ntsc }, { init: h.init, play: h.play, song: s, songs: n, ciaFromInit: cia }, meters);
  return { prg, hz, ntsc, song: s, cia };
}

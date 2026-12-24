/**
 * Mega Drive native player, MDSDRV route (plan 2026-11-20-megadrive-native-player, Phase 1):
 * Furnace Genesis song -> MDSDRV sequence data (third-party/mdsdrv/doc/mdsseq.md), the song data
 * for the real driver, never a register stream.
 *
 * Blob layout (offsets from `sdtop`, so the blob is position independent and must sit on an even address):
 *   header  `10 01 1f 00`, version word 3, sequence count word 2
 *   sdtop   dc.l pcm_tab-sdtop, dc.l bgm-sdtop
 *   items   pcm_tab (`dc.w 0`), FM voices, PSG envelopes, pitch envelopes, macro tables, subroutines
 *   bgm     dc.w tbase-bgm, dc.b tvol, tcount, per track `dc.b chan,0; dc.w pos-tbase`
 *   tbase   dc.w item-sdtop (song table, index 0..255; E1/E8/EB/FE take this index)
 *   tracks  one command stream per used channel
 *
 * One Furnace order occurrence becomes one chunk per channel. Chunks whose bytes repeat become `FE`
 * subroutines. The song loop is `FA` at the loop chunk and `FB 00` at the end. The driver updates once per
 * Furnace engine tick (YM2612 timer B at s.hz, MdsSong.tickHz, mds_timer_update), not per VINT: comments below that say
 * "frame" or "NTSC frame" mean one driver update. `F9 7F` is one sequence tick per update; every length byte is ticks-1.
 */
import { compatFlagLosses, ignoresNextOrder, rowJump } from '../furnaceCompatLosses';
import type { FurnaceModule } from '../../import/formats/FurnaceSongParser';
import type { FurnaceInstrument, FurnaceMacro } from '../../import/formats/furnace/FurnaceInstrumentParser';
import { convertFurnaceNoteValue } from '../../import/formats/furnace/FurnacePatternParser';
import { arpFixedNote, arpIsFixed, expandProcMacro } from '../nes/famistudioSong';
import { FurnaceSpeeds } from '../furnaceSpeeds';
import { keyOffClearsArp } from '../furnaceKeyOn';

export interface MdsKeyOn { tick: number; ch: number; note: number }
export interface MdsSong {
  /** The sequence, to `incbin` at the driver's sequence address (even aligned). */
  seq: Uint8Array;
  /** One line per lossy Furnace item with its count. */
  lossy: string[];
  /** Furnace note-ons in play order (Furnace note value, C-4 = 48), for the MAME key-on check. */
  keyOns: MdsKeyOn[];
  /** Driver updates per second (the Furnace engine rate): buildMdRom sets YM2612 timer B from it. */
  tickHz: number;
  /** Signed 8-bit PCM blob for FM6 sample instruments, to `incbin` at the pcm address passed to mds_init (32 KiB aligned). */
  pcm: Uint8Array;
}

type Kind = 'fm' | 'psg' | 'noise';
const MDS_CHAN: number[] = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9];
const KIND: Kind[] = ['fm', 'fm', 'fm', 'fm', 'fm', 'fm', 'psg', 'psg', 'psg', 'noise'];
/**
 * Furnace "YM2612 Extended Channel 3" (file id 0xa0, or 0x42 Genesis Extended): FM1, FM2, OP1-OP4 of FM3, FM4-FM6, then PSG (genesisext.cpp).
 * OP1 rides MDSDRV channel 2 (its E1 loads the FM3 voice), OP2-OP4 ride dummy ids 0a-0c; each track sets FM3 special mode with
 * EC 8x, x = operators it leaves alone (bit i = slot i+1; Furnace OPn writes slot n: A9/AA/A8/A2 in genesisext.cpp).
 */
// Furnace tremTable (engine.cpp): short(255 * 0.5 * (1 - cos(2 pi i / 128))).
const TREM_TABLE = Array.from({ length: 128 }, (_, i) => Math.trunc(255 * 0.5 * (1 - Math.cos((i / 128) * 2 * Math.PI))));
const EXT_CHAN: number[] = [0, 1, 2, 0x0a, 0x0b, 0x0c, 3, 4, 5, 6, 7, 8, 9];
const EXT_KIND: Kind[] = ['fm', 'fm', 'fm', 'fm', 'fm', 'fm', 'fm', 'fm', 'fm', 'psg', 'psg', 'psg', 'noise'];
const EXT_OP: number[] = [0, 0, 1, 2, 3, 4, 0, 0, 0, 0, 0, 0, 0];
/**
 * YM2612 DualPCM (0xbe: FM1-FM5, FM6/PCM1, PCM2) and DualPCM Extended (0xbd: FM1, FM2, FM3 OP1-OP4, FM4, FM5, FM6/PCM1, PCM2, CSM)
 * (sysDef.cpp). PCM2 rides MDSDRV id 0a (mds_pcm2_ch_update; the Z80 mixes 2 channels by default, mdssub.z80 DEFAULT_MODE 2), so the
 * 0xbd OP2-OP4 tracks move to ids 0b-0d (mds_pcm3_ch_update / mds_dummy_update run FM3 operator tracks too). CSM gets no track (-1).
 */
const DUAL_CHAN: number[] = [0, 1, 2, 3, 4, 5, 0x0a, 6, 7, 8, 9];
const DUAL_KIND: Kind[] = ['fm', 'fm', 'fm', 'fm', 'fm', 'fm', 'fm', 'psg', 'psg', 'psg', 'noise'];
const DUAL_EXT_CHAN: number[] = [0, 1, 2, 0x0b, 0x0c, 0x0d, 3, 4, 5, 0x0a, -1, 6, 7, 8, 9];
const DUAL_EXT_KIND: Kind[] = ['fm', 'fm', 'fm', 'fm', 'fm', 'fm', 'fm', 'fm', 'fm', 'fm', 'fm', 'psg', 'psg', 'psg', 'noise'];
const DUAL_EXT_OP: number[] = [0, 0, 1, 2, 3, 4, 0, 0, 0, 0, 0, 0, 0, 0, 0];
/** Channel layout per first system id; fm = channel count without the SN76489 (a lone YM2612 system). */
const LAYOUT: Record<number, { ids: number[]; kinds: Kind[]; ops?: number[]; fm: number }> = {
  0x02: { ids: MDS_CHAN, kinds: KIND, fm: 6 }, 0x83: { ids: MDS_CHAN, kinds: KIND, fm: 6 },
  0x42: { ids: EXT_CHAN, kinds: EXT_KIND, ops: EXT_OP, fm: 9 }, 0xa0: { ids: EXT_CHAN, kinds: EXT_KIND, ops: EXT_OP, fm: 9 },
  0xbe: { ids: DUAL_CHAN, kinds: DUAL_KIND, fm: 7 }, 0xbd: { ids: DUAL_EXT_CHAN, kinds: DUAL_EXT_KIND, ops: DUAL_EXT_OP, fm: 11 },
};
/**
 * With voice transpose $30 the FM note equals the Furnace note value. PSG key k writes period PSG_TAB[k%12] >> (k/12)
 * (key 0 = 1710), the period Furnace 0.6.8.3 writes for note value k truncated instead of rounded: Furnace writes
 * round(clock / f / 32) (engine.cpp calcFreq, sms.cpp toneDivider 64), so the PSG key is the note value with no offset
 * and psgFix() adds a per-key detune where the driver's truncation lands one period high.
 */
const FM_TRANSPOSE = 0x30;
const MAX_NOTE = 0xdf - 0x82;
/** First FM key whose block 7 F-number passes 2047 after the driver's per-octave doubling (A-8: 1083 * 2), so it plays clamped. */
const FM_TOP_AUDIBLE = 105;
const MACRO_VOL = 0, MACRO_ARP = 1, MACRO_DUTY = 2, MACRO_PITCH = 4, MACRO_PHASE_RESET = 14;
// Notes below octave 0 convert to negative values (C--1 = -12), so "no note" needs its own value; -1 stays empty (B--1 shares it).
// MegadriveOverdrive FM5 C--1..C--3 were dropped as empty cells: no key-on at all.
const NO_NOTE = -1000;
const noteOf = (cell: Parameters<typeof convertFurnaceNoteValue>[0] | undefined): number => { const v = cell ? convertFurnaceNoteValue(cell) : -1; return v === -1 ? NO_NOTE : v; };
const FX_FLOW = new Set([0x0b, 0x0d, 0x09, 0x0f, 0xff]);
const NTSC_HZ = 59.922743;
/** Furnace SN noise mode bits (sms.cpp snNoiseMode: bit 0 white, bit 1 PSG3 period) -> MDSDRV `EA` (mdsseq.md). Reset value 3. */
const NOISE_EA = [0, 0, 0xe3, 0xe7];

/** MDSDRV PSG period at keycode k with fine pitch 0: mds_psg_freq_tab >> octave (mdsdrv.68k mds_get_psg_pitch). */
const PSG_TAB = [1710, 1614, 1524, 1438, 1357, 1281, 1209, 1141, 1077, 1017, 960, 906];
const psgPeriod = (k: number): number => PSG_TAB[k % 12] >> Math.floor(k / 12);
/** mds_get_psg_pitch for pitch p = key * 256 + fraction: table interpolation, then `lsr` by octave (truncates). */
export function mdsPsgPitch(p: number): number {
  const k = p >> 8, f = p & 255, n = k % 12, a = PSG_TAB[n], b = n === 11 ? 855 : PSG_TAB[n + 1];
  return (a - Math.floor(((a - b) * f) / 256)) >> Math.floor(k / 12);
}
/**
 * Detune (1/256 semitone) that makes the driver write Furnace's rounded period for PSG key k (measured highscorefollin PSG1
 * note 54: Furnace 76, MDSDRV 75 at detune 0). Of the detunes that hit the key, take the one that also hits Furnace's period for
 * the most pitch offsets within half a semitone, so 04xy vibrato and slides stay on the rounded period (newer_song_lol PSG1: the
 * smallest-|d| edge detune sat one period high on 810 of the 04 55 nodes over keys 24..72). shortcut: corrects the base key only (arp macro steps keep the truncated period), and keys
 * 85+ (period under 13, over 8 kHz) would need a detune past one byte, so they stay one period high; upgrade with a note-byte borrow.
 */
// MDSDRV PCM volume: mds_z80_get_vol maps E2 attenuation a (0.75 dB units) through mds_psg_vol_table to level L (2 dB steps),
// and the Z80 multiplies by volume_table[L] / 256 (mdsdrv.68k). Furnace DAC: sample * dacVolTable[vol] >> 7 = 10^(-0.75 (127 - vol) / 20).
const PCM_LEVEL = [5, 3, 2, 3, 3, 2, 3, 3, 2, 3, 3, 2, 3, 3, 24, 64].flatMap((n, l) => new Array<number>(n).fill(l));
const PCM_GAIN = [256, 203, 161, 128, 102, 81, 64, 51, 40, 32, 26, 20, 16, 13, 10, 0];
export const pcmGain = (a: number): number => PCM_GAIN[PCM_LEVEL[Math.max(0, Math.min(127, a))]] / 256;
export const furnaceDacGain = (vol: number): number => (vol <= 0 ? 0 : 10 ** (-0.75 * (127 - Math.min(127, vol)) / 20));
/** genesis.cpp dacVolTable[vol]: unsigned char 128 * 10^(-0.75 (127 - vol) / 20), truncated; entry 0 is 0. */
export const furnaceDacTable = (vol: number): number => (vol <= 0 ? 0 : Math.trunc(128 * furnaceDacGain(vol)));
/** E2 attenuation with the smallest driver PCM gain not below Furnace's dacVolTable gain, so the baked residual (pcmDacScale) is <= 1. */
export function pcmDacAtt(vol: number): number {
  const want = furnaceDacTable(vol) / 128;
  let best = 0;
  for (let a = 1; a < 128; a++) if (pcmGain(a) >= want && pcmGain(a) < pcmGain(best)) best = a;
  return best;
}
/** Gain baked into the FM6 sample data so driver gain pcmGain(pcmDacAtt(vol)) times it is Furnace's dacVolTable[vol] / 128. */
export const pcmDacScale = (vol: number): number => {
  const g = pcmGain(pcmDacAtt(vol));
  return g ? furnaceDacTable(vol) / 128 / g : 0;
};

const psgFixMemo = new Map<number | string, number>();
const OFFS_HALF = Array.from({ length: 129 }, (_, i) => i - 64);
/** Offsets (1/128 semitone) a 04xy vibrato plays: positions reachable from 0 in steps of rate (vibratoEnvelope off()). */
export function vibOffsets(rate: number, depth: number, fine = 15): number[] {
  const out = new Set<number>([0]);
  for (let p = 0; p < 64; p++) out.add(Math.trunc(((depth * VIB_TABLE[(p * rate) % 64] * fine) >> 4) / 15));
  return [...out];
}
/**
 * offs: the pitch offsets the note plays (vibOffsets under 04xy). Without them the detune is scored over every offset within half a
 * semitone; with them it is scored on exactly the vibrato's offsets, which leaves fewer one-period misses (newer_song_lol PSG1 04 55).
 */
export function psgFix(k: number, offs?: number[], o0 = 0): number {
  const mk = offs || o0 ? `${k}:${o0}:${offs?.join(',')}` : k;
  const hit = psgFixMemo.get(mk); if (hit !== undefined) return hit;
  // o0: a pitch offset (1/128 semitone) the note sits at, e.g. a 03xx slide step under 04xy (slideCmd); the result is then 2 * o0 + fix.
  const per = (o: number) => Math.min(1023, Math.round(sndPeriod(k + (o0 + o) / 128)));
  // Of the detunes that write Furnace's period at the key, take the one that also writes it for most offsets within a half
  // semitone: the driver interpolates linearly and truncates where Furnace rounds, so the edge detune put 04xy vibrato and slide
  // offsets one period high (newer_song_lol PSG1). Ties go to the detune nearest 0.
  let best = 2 * o0, bestMiss = Infinity;
  for (let a = 0; a <= 128; a++) for (const d of (a ? [-a, a] : [0]).map((x) => x + 2 * o0)) {
    if ((!o0 && d > 127) || k * 256 + d < 0 || mdsPsgPitch(k * 256 + d) !== per(0)) continue;
    let miss = 0;
    for (const o of offs ?? OFFS_HALF) if (k * 256 + d + 2 * o >= 0 && mdsPsgPitch(k * 256 + d + 2 * o) !== per(o)) miss++;
    if (miss < bestMiss) { best = d; bestMiss = miss; }
  }
  psgFixMemo.set(mk, best);
  return best;
}

/**
 * Pitch offsets (1/128 semitone) a PSG note plays for psgFix: every arp macro step (x128) plus every absolute pitch macro value plus every
 * 04xy vibrato offset. The driver adds them to key*256 + detune (mtab transpose, E8 envelope), so one detune must fit them all
 * (newer_song_lol PSG1 instrument 10 arp 1,0: the edge detune left the +1 step one period low). undefined: no macro, no vibrato.
 */
export function psgOffsets(ins: FurnaceInstrument | undefined, version: number, vib?: number[], vibAt?: (t: number) => number): number[] | undefined {
  const am = macro(ins, MACRO_ARP, version), pm = macro(ins, MACRO_PITCH, version);
  const arp = am && !am.data.slice(0, am.length).some(arpIsFixed) ? am.data.slice(0, am.length).map((v) => ((v << 2) >> 2) * 128) : [0];
  const pit = pm && !(pm.mode & 1) ? pm.data.slice(0, pm.length) : [0];
  if (!vib && arp.length + pit.length === 2) return undefined;
  const out = new Set<number>();
  // vibAt: the vibrato offset on Furnace tick t after the note-on (phase reset at the note). A non-looping arp's leading steps only play
  // on their first ticks, so they get exactly those offsets; crossing them with every vibrato offset spent the detune on offsets never
  // played (newer_song_lol PSG1 arp 1,0: 04 55 note-on plays 128 + 18, 04 22 peak +15 missed; one period off each).
  const lead = vibAt && am && arp.length > 1 && (am.loop < 0 || am.loop >= am.length || am.loop === 255) ? arp.length - 1 : 0, sp = Math.max(1, am?.speed ?? 1);
  for (let i = 0; i < lead; i++) for (let t = i * sp; t < (i + 1) * sp; t++) for (const q of pit) out.add(arp[i] + q + vibAt!(t));
  for (const a of arp.slice(lead)) for (const q of pit) for (const v of vib ?? [0]) out.add(a + q + v);
  return [...out].sort((x, y) => x - y);
}

/**
 * Furnace 03xx on an SN tone channel steps the period by xx per tick until it reaches the target period (sms.cpp, linear in period).
 * MDSDRV's own `E7 pta` glide is exponential in pitch, so the slide is written as a pitch envelope (`E8`, one node per tick, relative to the
 * target note, 1/256 semitone) holding Furnace's per-tick period sequence; the driver adds it to the slurred note's pitch (mdsdrv.68k @do_peg).
 * shortcut: ideal 2^(-semitone/12) period curve, not the driver's table, (a chunk start keeps a running slide, see insCmd).
 */
const sndPeriod = (nv: number): number => 3579545 / (27.5 * 2 ** ((nv + 3) / 12)) / 64;
/**
 * FM 03xx (measured, Fancy_Promenard FM4 03 70: 1567.06, 1749.13, 1931.19, then the target 1975.08 Hz): Furnace steps the frequency linearly in Hz
 * by xx fnum units of the target's block per tick (1.6256 Hz per xx at block 6, 3.25 Hz at block 7; block = lowest with fnum <= 1215) and clamps at the target. Hz = 27.5 * 2^((nv-9)/12), nv = the converter's FM key (83 = 1975 Hz).
 * shortcut: ideal equal-temperament target Hz (Furnace's fnum quantisation differs by under 0.03 percent), NTSC clock only.
 */
const FM_FNUM_HZ = 7670454 / 144 / 2 ** 21; // Hz per fnum unit at block 0
// Hz per fnum unit at this pitch: the block spans one octave from note 60's fnum (fmshared_OPN.h boundaryBottom = calcBaseFreq(60)).
const fmHzPerXx = (hz: number): number => FM_FNUM_HZ * 2 ** Math.max(0, 5 + Math.floor(Math.log2(hz / fmHz(60))));
const fmHz = (nv: number): number => 27.5 * 2 ** ((nv - 9) / 12);
/**
 * FM 04xy without linear pitch: Furnace adds the vibrato offset to the fnum of the note's block (engine.cpp calcFreq non-linear:
 * base + ((pitch * octave) >> 1), genesis.cpp passes octave 2), so the depth in cents shrinks as the fnum rises through the octave.
 * Returns that offset in 1/128 semitone at FM key nv. Same ideal-Hz shortcut as fmHzPerXx.
 */
export const fmVibMap = (nv: number) => (o: number): number => Math.round(1536 * Math.log2(Math.max(0.5, 1 + (o * fmHzPerXx(fmHz(nv))) / fmHz(nv))));
/**
 * PSG 04xy without linear pitch: Furnace subtracts the vibrato offset from the tone period (engine.cpp calcFreq non-linear, period:
 * base - pitch), so the depth in cents grows as the period shrinks. Returns that offset in 1/128 semitone at PSG key nv.
 */
export const psgVibMap = (nv: number) => (o: number): number => (o ? Math.round(1536 * Math.log2(sndPeriod(nv) / Math.max(1, Math.round(sndPeriod(nv)) - o))) : 0);
/**
 * Linear-pitch songs (compatFlags.linearPitch, measured RubyIllusions FM3 03 0F: 7 steps of 0.47 semitone): Furnace keeps the base frequency
 * as note<<7 and steps it by xx * pitchSlideSpeed per tick on every chip (genesis.cpp / sms.cpp DIV_CMD_NOTE_PORTA, playback.cpp
 * portaSpeedMultiplier), so the slide is linear in pitch; pass that step as `linStep` (1/128 semitone) and the nodes are exact.
 * MDSDRV steps a pitch envelope once per frame, not once per sequence tick (measured djtBMX FM1 at F9 ff: 36 nodes of 0.31 semitone over
 * a 72-tick slide), so `tpf` (Furnace ticks per frame: (tempo + 1) / 128 sequence ticks times s.hz / rate) picks the Furnace tick each frame node lands on.
 */
// Per-Furnace-tick pitch of a slide, tick 0 = a. Non-linear FM steps the fnum, so the Hz step follows the block the pitch is in now: it
// halves after the pitch drops below a block (fmshared_OPN.h PLEASE_HELP_ME renormalises fnum/block each tick; measured Fancy_Promenard FM2 E2:
// 29.26 Hz/tick, then 14.63 below ~512 Hz).
const portaTicks = (a: number, b: number, xx: number, fmNl: boolean): number[] => {
  const up = a < b, ticks = [a];
  for (let p = a; p !== b && ticks.length < 512; ) { const d = fmNl ? xx * fmHzPerXx(p) : xx; p = up ? Math.min(b, p + d) : Math.max(b, p - d); ticks.push(p); }
  return ticks;
};
/** Non-linear-pitch slide as converter keys (fractional) per Furnace tick, tick 0 = fromNv: FM in Hz, PSG in period (sndPeriod inverted). */
export const portaPath = (fromNv: number, toNv: number, xx: number, fm: boolean): number[] =>
  portaTicks(fm ? fmHz(fromNv) : sndPeriod(fromNv), fm ? fmHz(toNv) : sndPeriod(toNv), xx, fm)
    .map((p) => (fm ? 9 + 12 * Math.log2(p / 27.5) : 12 * Math.log2(3579545 / (1760 * p)) - 3));
export function portaEnvelope(fromNv: number, toNv: number, xx: number, fm = false, linStep = 0, tpf = 1, psgBase?: number, relNv?: number): number[] {
  const lin = linStep > 0;
  const a = lin ? fromNv * 128 : fm ? fmHz(fromNv) : sndPeriod(fromNv), b = lin ? toNv * 128 : fm ? fmHz(toNv) : sndPeriod(toNv), out: number[] = [];
  if (lin) xx = linStep;
  // relNv (non-linear 01xx/02xx): nodes are relative to the playing note, not the far-off end b, and the last node reached holds.
  // shortcut: such a slide stops after 120 frames (2 s), upgrade with a longer node list if a song holds a slid note longer.
  const r = relNv === undefined ? b : fm ? fmHz(relNv) : sndPeriod(relNv);
  // psgBase: the target's driver pitch (key * 256 + detune). The driver interpolates its period table linearly and truncates where Furnace
  // rounds the exact period, so each PSG node takes the value nearest the ideal one that writes Furnace's period (newer_song_lol PSG1 03 12:
  // the ideal node wrote 141 where Furnace wrote 142 on 27 slide frames).
  const fit = (w: number, p: number) => {
    if (psgBase === undefined || fm) return w;
    const want = Math.min(1023, Math.round(lin ? sndPeriod(p / 128) : p));
    for (let e = 0; e <= 32; e++) for (const v of [w - e, w + e]) if (psgBase + v >= 0 && mdsPsgPitch(psgBase + v) === want) return v;
    return w;
  };
  const node = (p: number, len: number) => {
    const w = Math.max(-0x8000, Math.min(0x7eff, fit(Math.round(lin ? 2 * (p - b) : 256 * 12 * Math.log2(fm ? p / r : r / p)), p))) & 0xffff;
    out.push(w >> 8, w & 0xff, 0, len);
  };
  const ticks = portaTicks(a, b, xx, !lin && fm);
  let n = 0;
  for (; n < 120 && Math.round((n + 1) * tpf) < ticks.length; n++) node(ticks[Math.round((n + 1) * tpf)], 0);
  node(relNv === undefined ? b : ticks[Math.min(ticks.length - 1, Math.round((n + 1) * tpf))], 255); // length counts delay 0..len; 0 = one tick
  out.push(0x7f, n);
  return out;
}

/**
 * MDSDRV pitch (key * 256 + fraction) for a noise note in a PSG3-rate mode (20xy, x=1); f = converter key * 128 + a 1/128-semitone
 * offset (01xx/02xx). Furnace "easy noise" (sms.cpp snCalcFreq / NOTE_SN): above the threshold each semitone steps the PSG3 period
 * down by one from 16 (linear pitch: (16<<7 - (curFreq - threshold)) >> 7, so a slide moves in whole period steps), and with
 * snNoLowPeriods any note above 153 writes period 1. Below the threshold the tone mapping applies (pitch = 2 * f).
 * shortcut: assumes noiseDivider 64 (Sega PSG chipType 0) and no pitch/arp offset; upgrade when a song uses chipType 1/2.
 */
function noisePitch(m: FurnaceModule, f: number): number {
  const F = f + 60 * 128, N = Math.floor(F / 128); // FurnacePatternParser drops the +60 of splitNoteToNote; actualNote is the full note.
  const oct = Math.log2(3579545 / (16 * 64) / (0.0625 * (m.tuning || 440)));
  let p: number;
  if (m.compatFlags.linearPitch) { // snCalcFreq, 1/128-semitone units
    const thr = Math.round(128 * 12 * oct) - 384 + 64 + 60 * 128;
    if (F <= thr) return 2 * f;
    p = Math.max(0, (2048 - (F - thr)) >> 7);
  } else { // NOTE_SN, whole notes
    const thr = Math.round(12 * oct) - 3 + 60;
    if (N <= thr) return 2 * f;
    p = Math.max(0, 16 - (N - thr));
  }
  if (m.compatFlags.snNoLowPeriods && N > 153) p = 1;
  // Sega VDP PSG plays a period-0 register as 0x400 (sn76496.cpp segapsg write, MAME the same); key 9 (period 1017) is the
  // nearest key under the 10-bit register limit, 12 cents off.
  if (p < 1) return 9 * 256;
  for (let k = 119; k >= 0; k--) if (psgPeriod(k) >= p) return k * 256; // highest key at or above the period: exact for 1..16
  return 0;
}
/** MDSDRV keycode for a noise note in a PSG3-rate mode (see noisePitch). */
const noiseKey = (m: FurnaceModule, nv: number): number => noisePitch(m, nv * 128) >> 8;

// Non-linear pitch: Furnace slides the easy-noise period itself (sms.cpp NOTE_PORTA on NOTE_SN), not semitones.
// shortcut: dropped and reported; upgrade by stepping the period per tick through noisePitch's period-to-key search.
const EASY_SLIDE = '01xx/02xx on an easy-noise note without linear pitch (period steps, not semitones)';

export class Lossy {
  private counts = new Map<string, number>();
  add(item: string, n = 1): void { this.counts.set(item, (this.counts.get(item) ?? 0) + n); }
  list(): string[] { return [...this.counts].map(([k, n]) => `${k}: ${n}`); }
}

function macro(ins: FurnaceInstrument | undefined, code: number, version: number): FurnaceMacro | undefined {
  const m = ins?.macros.find((x) => x.code === code && x.length > 0);
  const x = m && m.type !== 0 ? expandProcMacro(m, version) : m;
  return x && code === MACRO_PITCH && x.mode & 1 ? relPitchAbs(x) : x;
}

/**
 * A relative pitch macro as the absolute one it plays: genesis.cpp / sms.cpp add each step to pitch2, which macroInit zeroes at every
 * note-on, so per note the pitch is the running sum. A loop that moves the pitch is unrolled until the sum passes +-128 semitones
 * (16384, the E8 envelope's range; FM and PSG both sit at their frequency floor or ceiling there), then held. A sum that never gets
 * there within 256 steps stays relative (pitchEnvelope flags it).
 */
export function relPitchAbs(m: FurnaceMacro): FurnaceMacro {
  const len = m.length, lp = m.loop >= 0 && m.loop < len && m.loop !== 255 ? m.loop : -1, data: number[] = [];
  let acc = 0;
  for (let k = 0; k < len; k++) data.push(acc = Math.max(-1048576, Math.min(1048575, acc + m.data[k])));
  if (lp < 0 || m.data.slice(lp, len).reduce((a, v) => a + v, 0) === 0) return { ...m, mode: 0, data, length: len, loop: lp }; // ends held, or a loop pass that nets 0 repeats
  for (let k = lp; Math.abs(acc) < 16384; k = k + 1 < len ? k + 1 : lp) { if (data.length >= 256) return m; data.push(acc += m.data[k]); }
  return { ...m, mode: 0, data, length: data.length, loop: -1 };
}

/** Macro steps as per-tick values; `loop` is a tick index or -1. */
function ticksOf(m: FurnaceMacro, lossy: Lossy, what: string): { vals: number[]; loop: number } {
  const sp = Math.max(1, m.speed), first = m.delay > 0 ? m.delay + 1 : sp; // step 0 lasts delay+1 ticks, as macroStep
  if (m.release >= 0 && m.release < m.length) lossy.add(`${what} macro release point (ignored)`);
  const data = m.data.slice(0, m.length), loop = m.loop >= 0 && m.loop < m.length && m.loop !== 255 ? m.loop : -1;
  const vals = data.flatMap((v, k) => Array<number>(k ? sp : first).fill(v));
  if (loop !== 0 || first === sp) return { vals, loop: loop > 0 ? first + (loop - 1) * sp : loop };
  // A loop back to step 0 plays it for speed ticks, not delay+1 (the delay applies only once): loop onto a plain copy.
  return { vals: [...vals, ...data.flatMap((v) => Array<number>(sp).fill(v))], loop: vals.length };
}

/** Furnace macro step at engine tick f after macroInit (macroInt.cpp doMacro): step 0 on the first tick, step 1 after delay+1 ticks
 *  (speed when no delay), then one per speed; past the end it loops or holds. on: Furnace's `has` after this step (false once the
 *  last step of a non-looping macro is read). */
export function macroStep(m: FurnaceMacro, f: number): { k: number; v: number; on: boolean } {
  const sp = Math.max(1, m.speed), first = m.delay > 0 ? m.delay + 1 : sp;
  const k = f < first ? 0 : 1 + Math.floor((f - first) / sp);
  const loop = m.loop >= 0 && m.loop < m.length && m.loop !== 255 ? m.loop : -1;
  const w = k < m.length ? k : loop >= 0 ? loop + ((k - m.length) % (m.length - loop)) : m.length - 1;
  return { k, v: m.data[w], on: loop >= 0 || k < m.length - 1 };
}

/** 30-byte FM voice in register order (+0,+4,+8,+C). Furnace operators are already stored in register order (genesis.cpp writes op[i] at opOffs[i] = 4*i), as MDSDRV reads them (mdsdrv.68k load inst data). */
/** MDSDRV mds_fm_op_table: operator i (register order) of algorithm a is a carrier when i >= MDS_FIRST_CARRIER[a]. */
const MDS_FIRST_CARRIER = [3, 3, 3, 3, 2, 1, 1, 0];
// Furnace operator effect index (12xx..15xx, 16xy x-1) to register-order operator (genesis.cpp orderedOps).
const FM_ORDER = [0, 2, 1, 3];

// Furnace instrument.h DivInstrumentFM(): the FM patch every instrument carries. An instrument without FM data (a PSG or sample
// instrument, or a missing index: getIns falls back to nullIns) plays this patch on YM2612 channels (genesis.cpp commitState).
const FURNACE_DEFAULT_FM = {
  feedback: 4, algorithm: 0,
  operators: [[42, 31, 8, 15, 3, 5, 5], [48, 31, 4, 11, 1, 1, 5], [18, 31, 10, 15, 4, 1, 0], [2, 31, 9, 15, 9, 1, 0]]
    .map(([tl, ar, dr, sl, rr, mult, dt]) => ({ tl, ar, dr, sl, rr, mult, dt, d2r: 0, am: false, rs: 0, ssg: 0 })),
};

function fmVoice(ins: FurnaceInstrument | undefined): number[] {
  const fm = ins?.fm && ins.fm.operators.length >= 4 ? ins.fm : FURNACE_DEFAULT_FM;
  const DT = [7, 6, 5, 0, 1, 2, 3, 4];
  const ops = fm.operators.slice(0, 4);
  const row = (f: (o: (typeof ops)[number]) => number) => ops.map(f);
  return [
    ...row((o) => (DT[o.dt & 7] << 4) | (o.mult & 15)),
    ...row((o) => ((o.rs ?? 0) << 6) | (o.ar & 31)),
    ...row((o) => (o.am ? 0x80 : 0) | (o.dr & 31)),
    ...row((o) => o.d2r & 31),
    ...row((o) => ((o.sl & 15) << 4) | (o.rr & 15)),
    ...row((o) => (o.ssg ?? 0) & 15),
    ...row((o) => o.tl & 127),
    ((fm.feedback & 7) << 3) | (fm.algorithm & 7),
    FM_TRANSPOSE,
  ];
}

/**
 * Per-tick macro values resampled to driver frames (MDSDRV steps PSG and pitch envelopes once per NTSC VINT, Furnace macros once per tick):
 * frame f plays the tick at its midpoint, floor((f + 0.5) * tickHz / NTSC_HZ). Within the 0.5 Hz "on frame" band it stays one frame per tick.
 */
/** A PSG key-on: driver frame f0 it plays on, Furnace engine tick k it stands for. */
export type HitPhase = { f0: number; k: number };

function framesOf(tv: { vals: number[]; loop: number }, tickHz: number, phase?: HitPhase): { vals: number[]; loop: number } {
  const r = Math.abs(tickHz - NTSC_HZ) > 0.5 ? tickHz / NTSC_HZ : 1;
  // Per hit: key-on on driver frame f0 at Furnace tick k, so driver frame f0 + f plays the Furnace tick live at its midpoint, minus k.
  // shortcut: a looping macro keeps the key-on-anchored table (its loop would need one phase per pass); cut it per hit if a song needs it.
  if (phase && r !== 1 && tv.loop < 0) {
    const vals: number[] = [];
    for (let f = 0; ; f++) {
      const j = Math.floor((phase.f0 + f) * r) - phase.k; // hit frame f0 starts on Furnace tick k: no half-frame rounding (2k: +0.5 cost 0.25 dB on Solar_Man PSG4)
      if (j >= tv.vals.length && vals.length) break;
      vals.push(tv.vals[Math.max(0, Math.min(tv.vals.length - 1, j))]);
    }
    return { vals, loop: -1 };
  }
  const vals = Array.from({ length: Math.max(1, Math.round(tv.vals.length / r)) }, (_, f) => tv.vals[Math.min(tv.vals.length - 1, Math.floor((f + 0.5) * r))]);
  return { vals, loop: tv.loop >= 0 ? Math.min(vals.length - 1, Math.max(0, Math.ceil(tv.loop / r - 0.5))) : -1 };
}

/**
 * PSG envelope: `xy` nodes (x frames 1..15, y attenuation), `01` sustain + `00` end, or `02 pos` loop.
 * MDSDRV steps the envelope once per NTSC frame (mds_psg_update_env runs every VINT), so the macro goes through framesOf
 * (measured Solar_Man PSG4 at 56 Hz: -0.3 dB from a 7% fast decay).
 */
export function psgEnvelope(ins: FurnaceInstrument | undefined, version: number, lossy: Lossy, tickHz = NTSC_HZ, phase?: HitPhase): number[] {
  const m = macro(ins, MACRO_VOL, version);
  if (!m) return [0x10, 0x01, 0x00];
  // Release point (macroInt.cpp doMacro): held, the macro plays steps 0..rel and holds rel (or loops loop..rel); a release (=== / REL)
  // goes on from rel+1. The driver's `01` is that point: held it sustains, a key-off reads on past it (mds_psg_update_env).
  const len = m.length, lp = m.loop >= 0 && m.loop < len && m.loop !== 255 ? m.loop : -1;
  const rel = m.release >= 0 && m.release < len ? m.release : -1;
  if (rel >= 0 && lp >= 0 && lp < rel && rel < len - 1) lossy.add('PSG volume macro loop before its release point (a release silences)');
  const relOn = rel >= 0 && rel < len - 1 && !(lp >= 0 && lp < rel);
  const held = framesOf(ticksOf(rel >= 0 ? { ...m, length: rel + 1, loop: lp <= rel ? lp : -1, release: -1 } : m, lossy, 'PSG volume'), tickHz, phase);
  // The release tick still plays rel (pos-- held it there), rel+1 one macro step later. shortcut: exact at speed 1; at speed > 1 the
  // release lands on a step boundary.
  const relM = relOn ? { ...m, data: m.data.slice(rel, len), length: len - rel, loop: lp >= 0 ? lp - rel : -1, delay: 0, release: -1 } : undefined;
  const steps = (tv: { vals: number[]; loop: number }) => {
    const out: number[] = [];
    let loopPos = -1;
    for (let t = 0; t < tv.vals.length;) {
      if (t === tv.loop) loopPos = out.length;
      let n = 1;
      while (n < 15 && t + n < tv.vals.length && tv.vals[t + n] === tv.vals[t] && t + n !== tv.loop) n++;
      out.push((n << 4) | (15 - Math.max(0, Math.min(15, tv.vals[t]))));
      t += n;
    }
    return { out, loopPos };
  };
  const h = steps(held), r = relM ? steps(framesOf(ticksOf(relM, lossy, 'PSG volume'), tickHz)) : undefined;
  // Furnace silences a PSG note-off at once; the driver walks the remaining steps one per frame after key off
  // (mds_psg_update_env), so every held step after the first sits behind `02 <its pos>`: a no-op jump while held, silence once keyed
  // off. Past `01` the key-off has set sustain again, so the release steps run plain. A hard note-off on an envelope with a release
  // gets an E1 first (furnaceToMds), which stops the envelope at once.
  const hb = h.out.length * 3 - 2;
  if (hb + 3 + (r ? r.out.length + 2 : 0) <= 0xff) {
    const at = h.out.map((_, k) => (k ? 3 * k : 0)), out: number[] = [];
    for (let k = 0; k < h.out.length; k++) { if (k) out.push(0x02, at[k]); out.push(h.out[k]); }
    if (!r) return h.loopPos >= 0 ? [...out, 0x02, at[h.loopPos]] : [...out, 0x01, 0x00];
    out.push(0x01, ...r.out);
    return r.loopPos >= 0 ? [...out, 0x02, hb + 1 + r.loopPos] : [...out, 0x01, 0x00];
  }
  lossy.add('PSG volume macro too long for a key-off jump per step (note-off walks the rest of the envelope)');
  const out = [...h.out, ...(r ? [0x01, ...r.out] : [])], lpos = r ? (r.loopPos >= 0 ? h.out.length + 1 + r.loopPos : -1) : h.loopPos;
  if (lpos >= 0) return [...out, 0x02, lpos];
  return [...out, 0x01, 0x00];
}

/** True when a PSG envelope has a release section after its sustain `01` (not only the closing `01 00`). */
export const psgEnvReleases = (env: number[]): boolean => {
  for (let i = 0; i < env.length; i += env[i] === 0x02 ? 2 : 1) if (env[i] === 0x01 && i < env.length - 2) return true;
  return false;
};

/** Pitch envelope from an absolute pitch macro (1/128 semitone, Furnace linear pitch) in $100-per-semitone units. */
export function pitchEnvelope(rm: FurnaceMacro, lossy: Lossy, tickHz = NTSC_HZ): number[] | undefined {
  const m = rm.mode & 1 ? relPitchAbs(rm) : rm;
  if (m.mode & 1) { lossy.add('relative pitch macro (drifts past 256 steps)'); return undefined; }
  const { vals, loop } = framesOf(ticksOf(m, lossy, 'pitch'), tickHz); // @do_peg runs in the per-frame voice update
  const nodes: Array<[number, number]> = []; // [value, frames]
  for (let t = 0; t < vals.length; t++) {
    const last = nodes[nodes.length - 1];
    if (last && last[0] === vals[t] && last[1] < 256 && t !== loop) last[1]++; else nodes.push([vals[t], 1]);
  }
  const loopNode = loop < 0 ? nodes.length - 1 : nodes.findIndex((_, i) => nodes.slice(0, i).reduce((a, n) => a + n[1], 0) === loop);
  if (loop < 0) nodes[nodes.length - 1][1] = 256; // hold the last value
  const out: number[] = [];
  for (const [v, n] of nodes) { const w = Math.max(-0x8000, Math.min(0x7eff, v * 2)) & 0xffff; out.push(w >> 8, w & 0xff, 0, n - 1); } // a node lasts length+1 frames (mdsdrv.68k @do_peg)
  return [...out, 0x7f, Math.max(0, loopNode)];
}

/**
 * Macro table for a relative arpeggio: `16 tt` set transpose, `81 nn` hold nn+1 ticks, `80 nn` jump / `80 00` end.
 * The driver steps it per sequence tick, Furnace per engine tick at s.hz, so `spt` (sequence ticks per Furnace tick, rate / s.hz) scales the holds.
 * shortcut: holds round per step on a running total that restarts at each loop pass, so a looped fractional arp drifts under 1 tick per pass.
 */
export function arpTable(m: FurnaceMacro, lossy: Lossy, step = (v: number) => v, spt = 1, fixed?: (note: number) => number): number[] | undefined {
  // A fixed step pins a Furnace note whatever the note played; `16 tt` is relative to the note byte, so `fixed` maps the
  // fixed note to the transpose for one note (a per-note table, written at its note-on).
  if (!fixed && m.data.slice(0, m.length).some(arpIsFixed)) { lossy.add('fixed arpeggio macro'); return undefined; }
  const sp = Math.max(1, m.speed);
  const out: number[] = [];
  const loop = m.loop >= 0 && m.loop < m.length && m.loop !== 255 ? m.loop : -1;
  if (m.delay > 0) lossy.add('arpeggio macro delay (ignored)');
  const at = (i: number) => Math.round(i * sp * spt);
  m.data.slice(0, m.length).forEach((v, i) => out.push(0x16, (fixed && arpIsFixed(v) ? fixed(arpFixedNote(v)) : step((v << 2) >> 2)) & 0xff, 0x81, Math.max(0, Math.min(255, at(i + 1) - at(i) - 1))));
  const after = out.length / 2 + 1; // node position after the jump
  out.push(0x80, loop < 0 ? 0 : (loop * 2 - after) & 0xff);
  return out;
}

const be16 = (v: number): number[] => [(v >> 8) & 0xff, v & 0xff];

const VIB_TABLE = Array.from({ length: 64 }, (_, i) => Math.trunc(127 * Math.sin((i / 64) * 2 * Math.PI))); // engine.cpp vibTable
/**
 * Furnace 04xy (linear pitch, sine shape): every tick, after the row runs, pos += x (mod 64) and the pitch offset is
 * ((y * vibTable[pos] * fine) >> 4) / 15 in 1/128 semitone (playback.cpp per-tick vibrato; fine = E4xx, default 15), so the
 * first tick after `pos0` already plays pos0 + x. Written as an extended pitch envelope, one 1/256-semitone node per driver
 * frame, looping over the 64/gcd(64, x)-tick cycle; `tpf` (Furnace ticks per frame, see portaEnvelope) picks the Furnace tick each node lands on.
 */
export const vibOffAt = (rate: number, depth: number, fine: number, t: number, pos0 = 0): number => Math.trunc(((depth * VIB_TABLE[(pos0 + (t + 1) * rate) % 64] * fine) >> 4) / 15);
const vibFrames = (rate: number, tpf: number): number => { let g = 64; for (let r = rate; r; ) [g, r] = [r, g % r]; return rate ? Math.max(1, Math.round(64 / g / tpf)) : 1; };
// Offset (1/128 semitone) of cycle node n of vibratoEnvelope (no lead): the node MDSDRV plays n frames after the E8 or note byte.
export const vibNodeOff = (pos0: number, rate: number, depth: number, fine: number, tpf: number, n: number): number => vibOffAt(rate, depth, fine, Math.round((n % vibFrames(rate, tpf)) * tpf), pos0);
export function vibratoEnvelope(pos0: number, rate: number, depth: number, fine = 15, tpf = 1, lead: number[] = [], map: (o: number) => number = (o) => o): number[] {
  // map: Furnace's offset to 1/128 semitone when it is not one already (non-linear pitch, fmVibMap).
  const off = (t: number) => map(vibOffAt(rate, depth, fine, t, pos0));
  const frames = vibFrames(rate, tpf), L = lead.length;
  // lead: node values for the first frames of the note, played once, then the cycle goes on at its frame L (psgLead).
  const vals = [...lead, ...Array.from({ length: frames }, (_, n) => 2 * off(Math.round(n * tpf)))];
  return extRuns(vals, (f) => (f === L ? L + (L % frames) : f === L + frames ? L : f), [L, L + (L % frames)]);
}
/**
 * Per-frame pitch values as MDSDRV extended nodes: frame k of a node plays init + (k+1)*delta and the node lasts len+1 frames
 * (mdsdrv.68k @extended), so each exact arithmetic run of frames shares one node. jump(f): the frame played after frame f-1
 * (identity except at segment ends); `starts`: frames a jump lands on, which must begin a node.
 */
function extRuns(vals: number[], jump: (f: number) => number, starts: number[]): number[] {
  const begin = new Set([0, ...starts]), runs: Array<[number, number]> = [];
  for (let i = 0; i < vals.length; ) {
    let j = i;
    const d = i + 1 < vals.length && !begin.has(i + 1) ? vals[i + 1] - vals[i] : 0;
    while (j + 1 < vals.length && !begin.has(j + 1) && vals[j + 1] - vals[j] === d && j - i < 254) j++;
    runs.push([i, j]); i = j + 1;
  }
  const nodeAt = new Map(runs.map(([i], n) => [i, n]));
  return runs.flatMap(([i, j]) => {
    const a = (vals[i] - (j > i ? vals[i + 1] - vals[i] : 0)) & 0xffff, d = (j > i ? vals[i + 1] - vals[i] : 0) & 0xffff;
    return [a >> 8, a & 0xff, d >> 8, d & 0xff, j - i, nodeAt.get(jump(j + 1))!];
  });
}

// Furnace engine tick of virtual tick t at fpt engine ticks per virtual tick (playback.cpp nextTick: tempoAccum from 0, a tick each D).
export const furnaceTickOf = (t: number, fpt: number): number => Math.ceil((t + 1) * fpt - 1e-9) - 1;

/**
 * Per-tick F9 values that put sequence tick t on the NTSC frame nearest its Furnace engine tick F(t) (furnaceTickOf) in time.
 * Driver (mdsdrv.68k request loop): each frame counter += tempo + 1 and runs one sequence tick per 128; the last tick a frame runs sets
 * the next frame's tempo. Frame 0 plays tick 0 at the header tempo 7f (counter back to 0). The counter is held at 64 so a frame can run
 * 0, 1 or 2 ticks. At 180/150 this gives Furnace's 1,1,1,1,2 ticks per frame instead of one fixed F9 (1.203125 ticks/frame, drifting).
 */
export function frameTempos(n: number, fpt: number, hz: number, busy?: ArrayLike<number>, fps = NTSC_HZ): number[] {
  // Furnace frame f -> NTSC frame D[f]. NTSC frames are longer, so now and then two Furnace frames share one; only merge two whose ticks
  // fit one driver frame (at most 2), else defer the merge a frame (a 2-tick frame next to any other would need 3).
  // A merge drops what Furnace frame f-1 played (the driver runs both ticks, then writes f), so with `busy` (per Furnace frame, how many
  // channels change pitch or volume) each merge goes on the frame with the fewest changing channels (then nearest the nominal point)
  // while the unmerged drift eu stays in (0, 0.75]: every frame keeps within 0.75 NTSC frame of Furnace time (loop-pass test bound). It stays on the nominal point
  // (first eu > 0.5) unless that frame has more changing channels.
  const nF = furnaceTickOf(n - 1, fpt) + 1, cnt = new Array<number>(nF).fill(0), D = [0], R = fps / hz;
  for (let t = 0; t < n; t++) cnt[furnaceTickOf(t, fpt)]++;
  for (let f = 1, shared = cnt[0], at = -1, open = false; f < nF; f++) {
    const eu = (j: number) => D[f - 1] + 1 + (j - f) - j * R; // drift at j if nothing merges from f to j
    if (busy && !open && eu(f) > 0) {
      open = true; at = -1;
      let nom = -1, best = Infinity;
      for (let j = f; j < nF && eu(j) <= 0.75; j++) {
        if ((j > f ? cnt[j - 1] : shared) + cnt[j] > 2) continue;
        if (nom < 0 && eu(j) > 0.5) nom = j;
        const score = busy[j] * 4 + Math.abs(eu(j) - 0.5);
        if (score < best) [best, at] = [score, j];
      }
      if (nom < 0) at = -1; // nominal point past the song end: no merge needed
        else if (busy[at] >= busy[nom]) at = nom;
    }
    const merge = at >= f ? f === at : eu(f) > 0.5 && shared + cnt[f] <= 2;
    if (merge) open = false;
    D.push(merge ? D[f - 1] : D[f - 1] + 1);
    shared = merge ? shared + cnt[f] : cnt[f];
  }
  const G = (t: number) => D[furnaceTickOf(t, fpt)];
  const out = new Array<number>(n).fill(-1);
  let t = 1, c = 0, last = 0;
  for (let g = 1; t < n; g++) {
    let want = 0;
    while (want < 2 && t + want < n && G(t + want) <= g) want++;
    const d = Math.max(1, Math.min(256, want * 128 + 64 - c));
    out[last] = d - 1;
    const k = (c + d) >> 7;
    c = (c + d) & 127;
    if (k) last = t + k - 1;
    t += k;
  }
  // Ticks that are not the last of their frame set nothing that plays: hold the previous value so runs merge.
  for (let i = 0; i < n; i++) if (out[i] < 0) out[i] = i ? out[i - 1] : 0x7f;
  return out;
}

/** Conductor bytes for per-tick F9 values: runs of F9 vv ll (ll = ticks - 1, max 128), repeated groups of up to 4 runs in FA .. FB kk loops. */
export function encodeTempos(v: number[]): number[] {
  const seg: number[][] = [];
  for (let i = 0; i < v.length;) {
    let j = i + 1;
    while (j < v.length && v[j] === v[i] && j - i < 128) j++;
    seg.push([0xf9, v[i], j - i - 1]);
    i = j;
  }
  const same = (x: number, y: number, p: number) => y + p <= seg.length && seg.slice(x, x + p).every((s, q) => s.join() === seg[y + q].join());
  const out: number[] = [];
  for (let i = 0; i < seg.length;) {
    let bp = 1, bk = 1;
    for (let p = 1; p <= 4; p++) {
      let k = 1;
      while (k < 255 && same(i, i + k * p, p)) k++;
      if (k > 1 && k * p > bp * bk) [bp, bk] = [p, k];
    }
    if (bk > 1) { out.push(0xfa, ...seg.slice(i, i + bp).flat(), 0xfb, bk); i += bp * bk; }
    else out.push(...seg[i++]);
  }
  return out;
}

/**
 * File-format system ids the converter accepts: Genesis (0x02) or Genesis Extended (0x42), YM2612 (0x83), YM2612 Extended
 * Channel 3 (0xa0), YM2612 DualPCM (0xbe) or DualPCM Extended (0xbd) alone or followed by SN76489 (0x03).
 */
const YM2612_IDS = [0x83, 0xa0, 0xbd, 0xbe];
export function mdsSystemsSupported(sys: readonly number[]): boolean {
  return (sys.length === 1 && [0x02, 0x42, ...YM2612_IDS].includes(sys[0])) || (sys.length === 2 && YM2612_IDS.includes(sys[0]) && sys[1] === 0x03);
}

export function furnaceToMds(m: FurnaceModule, subsong = 0): MdsSong {
  const lossy = new Lossy();
  const sys = m.systems;
  if (!mdsSystemsSupported(sys)) {
    throw new Error(`MDSDRV export needs a Genesis song (YM2612 + SN76489); systems are ${sys.map((x) => x.toString(16)).join(',')}`);
  }
  const { ids, kinds, ops: opOf, fm: fmCh } = LAYOUT[sys[0]];
  const dual = sys[0] === 0xbd || sys[0] === 0xbe;
  const s = m.subsongs[subsong];
  const nCh = sys.length === 1 && YM2612_IDS.includes(sys[0]) ? fmCh : kinds.length;
  for (const l of compatFlagLosses(m, subsong, nCh, ['arpNonPorta', 'brokenShortcutSlides', 'ignoreDuplicateSlides', 'stopPortaOnNoteOff', 'e1e2StopOnSameNote', 'e1e2AlsoTakePriority', 'brokenSpeedSel', 'noteOffResetsSlides', 'oneTickCut', 'noSlidesOnFirstTick', 'buggyPortaAfterSlide', 'loopModality'])) lossy.add(l);
  // Driver: each update (YM2612 timer B at the engine rate hz, mdsdrv command 0x13; buildMdRom sets it from tickHz) adds tempo+1 to a counter and steps one tick per 128 (Phase 0), so ticks/s = (dd+1)*hz/128.
  // F0xx on the first row sets the tick rate before the first tick (playback.cpp: divider = xx*2/5, at least 1).
  const f0 = Array.from({ length: kinds.length }, (_, ch) => m.patterns.get(`${subsong}_${ch}_${s.orders[ch]?.[0]}`)?.rows[0]?.effects ?? [])
    .flat().filter((e) => e.type === 0xf0).pop();
  const hz = f0 ? Math.max(1, Math.max(0, f0.value) * 2 / 5) : s.hz;
  // The driver tops out at 2 ticks per frame (119.85 Hz). A faster song runs at hz / k with k Furnace ticks per sequence tick and
  // each row shortened to speed / k ticks, so row timing stays exact (needs speeds divisible by k; else rounded and flagged lossy).
  const vtRatio = (s.virtualTempo || 1) / (s.virtualTempoD || 1);
  const maxHz = 2 * hz;
  const rowDiv = Math.max(1, Math.ceil((hz * vtRatio) / maxHz - 1e-9));
  const rate = (hz * vtRatio) / rowDiv;
  const tempo = Math.max(0, Math.min(255, Math.round(rate * 128 / hz) - 1));
  // Furnace runs per-tick effects and macros at hz; virtual tempo only moves the row counter (playback.cpp tempoAccum), so a sequence
  // tick holds fpt Furnace ticks (1 without virtual tempo; 5/6 at 180/150).
  const fpt = hz / rate;
  if (hz < 13.01) lossy.add(`engine rate ${hz.toFixed(2)} Hz below the 13 Hz of YM2612 timer B (clamped)`);
  if (rate * 128 / hz < 1) lossy.add(`tick rate ${rate.toFixed(2)} Hz under 1/128 of the engine rate (clamped)`);
  if (Math.abs((m.tuning || 440) - 440) > 0.5) lossy.add(`tuning ${m.tuning} Hz: played at 440 Hz`);
  // An effect with no value plays as value 0 (playback.cpp: effectVal==-1 -> 0); the parser keeps -1 (0D with no value meant row -1).
  const cellAt = (ch: number, o: number, r: number) => {
    const c = m.patterns.get(`${subsong}_${ch}_${s.orders[ch]?.[o]}`)?.rows[r];
    return c?.effects?.some((e) => e.type >= 0 && e.value < 0) ? { ...c, effects: c.effects.map((e) => (e.type >= 0 && e.value < 0 ? { ...e, value: 0 } : e)) } : c;
  };

  // 1. Order flow: (order, start row) pairs until one repeats (the loop target) or FFxx stops the song.
  const speeds = new FurnaceSpeeds(s, m.grooves ?? []);
  const chunks: Array<{ o: number; rows: number[]; ticks: number[] }> = [];
  const seen = new Map<string, number>();
  let o = 0, start = 0, loopChunk = -1;
  while (chunks.length < 4096) {
    const key = `${o}:${start}`;
    if (seen.has(key)) { loopChunk = seen.get(key)!; break; }
    seen.set(key, chunks.length);
    const c = { o, rows: [] as number[], ticks: [] as number[] };
    chunks.push(c);
    let next: [number, number] | null = null, stop = false;
    for (let r = start; r < s.patLen && !next && !stop; r++) {
      for (let ch = 0; ch < nCh; ch++) for (const e of cellAt(ch, o, r)?.effects ?? []) {
        speeds.effect(e.type, e.value);
        if (e.type === 0xff) stop = true;
      }
      const fx = Array.from({ length: nCh }, (_, ch) => cellAt(ch, o, r)?.effects ?? []).flat();
      const to = rowJump(fx, Number(m.compatFlags?.jumpTreatment ?? 0), ignoresNextOrder(m, subsong, o));
      if (to.order !== -1) next = [to.order >= 0 ? to.order : o + 1, to.row];
      c.rows.push(r);
      {
        const sp = speeds.next();
        if (sp % rowDiv) lossy.add(`row speed ${sp} not divisible by ${rowDiv} (tick rate above the driver maximum, row length rounded)`);
        c.ticks.push(Math.max(1, Math.round(sp / rowDiv)));
      }
    }
    if (stop) break;
    [o, start] = next ?? [o + 1, 0];
    if (o >= s.ordersLen) o = 0;
    if (start >= s.patLen) start = 0;
  }

  // 2. Song table items.
  const items: number[][] = [];
  const item = (bytes: number[]): number => { items.push(bytes); return items.length - 1; };
  // Song table entries for `pat` subroutines and macro tables are offsets from tbase, all others from sdtop (mdsseq.md, mdsdrv.68k @cmd_pat / @cmd_mtab).
  const tbaseRel = new Set<number>();
  const tbItem = (bytes: number[]): number => { const i = item(bytes); tbaseRel.add(i); return i; };
  const slideItems = new Map<string, number>();
  const slideItem = (b: number[]) => { const k = b.join(','); if (!slideItems.has(k)) slideItems.set(k, item(b)); return slideItems.get(k)!; };
  // Extended pitch envelopes (mdsseq.md: entry has bit 15 set, 6-byte nodes with a word delta) for 01xx/02xx.
  const extRel = new Set<number>();
  const extItem = (b: number[]) => { const i = slideItem(b); extRel.add(i); return i; };
  // FM6 samples: Furnace steps the sample at c4Rate * 2^((freq note - C-4) / 12) with no interpolation (genesis.cpp softPCM);
  // each (sample, freq note) pair is resampled the same way to MDSDRV rate 8 and gets an 8-byte PCM header item (sdtop-relative).
  // shortcut: MDSDRV rate 8 taken as 8 * 2190 Hz (mdsseq.md "~2190 Hz steps"); upgrade if a measured Z80 loop rate differs.
  const PCM_HZ = 8 * 2190, pcm: number[] = [], pcmItems = new Map<string, number>();
  // vol: the FM6 volume at note-on; its residual to the driver's 2 dB PCM step is baked into this copy of the sample (pcmDacScale).
  // off: 90xx-92xx sample offset in source frames. MDSDRV has no offset command, so the header points at a copy that starts there
  // (deduped per offset); an offset at or past the end plays nothing (genesis.cpp: dacPos >= samples ends the sample), as -1.
  // A looped sample: MDSDRV headers have no loop (mdsseq.md "PCM header format"), so the copy is unrolled through the loop for the
  // longest note that plays it (pcmNeed, seconds); genesis.cpp loops forward only (dacPos >= loopEnd -> loopStart).
  const pcmJobs: { i: number; smp: number; freqNote: number; vol: number; off: number }[] = [], pcmNeed = new Map<number, number>();
  // 03xx slide headers: each plays one slide tick, so its copy stops at its longest use (pcmNeed) plus a margin, not at the sample end.
  const pcmCap = new Set<number>();
  const pcmLoops = (sm: { loop: boolean; loopStart: number; loopEnd: number; length: number }) => sm.loop && sm.loopStart >= 0 && sm.loopStart < sm.loopEnd && sm.loopEnd <= sm.length;
  const pcmRef = (smp: number, freqNote: number, vol: number, off = 0): number => {
    const k = `${smp}:${freqNote}:${vol}:${off}`;
    if (pcmItems.has(k)) return pcmItems.get(k)!;
    const sm = m.samples[smp];
    if (off >= (pcmLoops(sm) ? Math.max(sm.loopEnd, sm.length) : sm.length)) return -1;
    if (sm.depth !== 8 && sm.depth !== 16) lossy.add(`FM6 sample depth ${sm.depth} (played as 8-bit data)`);
    const i = item([]);
    pcmJobs.push({ i, smp, freqNote, vol, off });
    pcmItems.set(k, i);
    return i;
  };
  // PCM blob budget: a 4 MB ROM less the player and a 64 KiB sequence, rounded to the 32 KiB PCM alignment (mdRom.ts buildMdRom).
  const PCM_BUDGET = 0x400000 - 0x18000;
  const pcmBuild = () => {
    const plan = pcmJobs.map((j) => {
      const sm = m.samples[j.smp], step = (sm.c4Rate || 8363) * 2 ** ((j.freqNote - 108) / 12) / PCM_HZ;
      const once = Math.max(1, Math.floor((sm.length - j.off) / step));
      const need = Math.max(1, Math.ceil((pcmNeed.get(j.i) ?? 0) * PCM_HZ));
      return { ...j, step, once, n: pcmCap.has(j.i) ? Math.min(pcmLoops(sm) ? need + 64 : once, need + 64) : pcmLoops(sm) ? need : once };
    });
    const lay = () => {
      pcm.length = 0;
      for (const { i, smp, vol, off, step, n } of plan) {
        const sm = m.samples[smp], sc = pcmDacScale(vol), lp = pcmLoops(sm);
        const src = sm.depth === 16 ? Array.from(sm.data, (v) => v >> 8) : Array.from(sm.data);
        const at = (j: number) => { const q = off + Math.floor(j * step); return lp && q >= sm.loopEnd ? sm.loopStart + ((q - sm.loopEnd) % (sm.loopEnd - sm.loopStart)) : q; };
        // MDSDRV volume tables take unsigned samples (mdsdrv.68k: -128 + byte before the multiply); Furnace data is signed.
        // 2-channel mode at rate 8 reads 32-byte blocks (mdssub.z80 alignment table); keep each sample inside one 32 KiB bank when it fits.
        while (pcm.length & 31) pcm.push(0);
        if (n <= 0x8000 && (pcm.length & 0x7fff) + n > 0x8000) while (pcm.length & 0x7fff) pcm.push(0);
        const a = pcm.length;
        for (let j = 0; j < n; j++) pcm.push((Math.max(-128, Math.min(127, Math.round(src[at(j)] * sc))) + 128) & 0xff);
        for (let j = 0; j < 32; j++) pcm.push(0); // the driver reads a few bytes past the end
        items[i] = [8, (a >> 16) & 0xff, (a >> 8) & 0xff, a & 0xff, ...be16(n >>> 16), ...be16(n & 0xffff)];
      }
    };
    lay();
    // Over budget: the longest unrolls go back to one pass through the sample (measured Equinox Intro: 4.79 MB fully unrolled).
    while (pcm.length > PCM_BUDGET) {
      const byExtra = plan.filter((p) => p.n > p.once).sort((x, y) => (y.n - y.once) - (x.n - x.once));
      if (!byExtra.length) break;
      let cut = 0;
      for (const p of byExtra) { if (cut >= pcm.length - PCM_BUDGET) break; cut += p.n - p.once; p.n = p.once; }
      lossy.add('FM6 sample loop unrolled past the 4 MB ROM (the longest notes play the sample once)');
      lay();
    }
  };
  // Conductor track on dummy channel 0f. F9 is one byte in 1/128 NTSC frames, so 60 Hz falls between 7f (59.92 Hz) and 80 (60.39 Hz);
  // one fixed value drifts 0.13 percent (measured: highscorefollin 40 ms late at 31.6 s). Dither both per 128-tick block so tick k
  // stays at Furnace's k / rate seconds; each span (intro, loop body) is balanced on its own so loop passes do not accumulate.
  const fIdeal = hz / rate, lo = Math.max(0, Math.min(254, Math.floor(rate * 128 / hz + 1e-9) - 1)), fLo = 128 / (lo + 1), fHi = 128 / (lo + 2);
  const conduct = (n: number): number[] => {
    const nHi = Math.max(0, Math.min(n, Math.round((n * (fLo - fIdeal)) / (fLo - fHi)))), out: number[] = [];
    for (let a = 0; a < n; a += 128) {
      const e = Math.min(n, a + 128), h = Math.round((e * nHi) / n) - Math.round((a * nHi) / n);
      if (h) out.push(0xf9, lo + 1, h - 1);
      if (e - a - h) out.push(0xf9, lo, e - a - h - 1);
    }
    return out;
  };
  const spanTicks = (from: number, to: number) => chunks.slice(from, to).reduce((n, c) => n + c.ticks.reduce((x, y) => x + y, 0), 0);
  const introEnd = loopChunk >= 0 ? loopChunk : chunks.length;
  const nIntro = spanTicks(0, introEnd), nBody = loopChunk >= 0 ? spanTicks(loopChunk, chunks.length) : 0;
  // Virtual tempo above the engine rate: Furnace runs 1 or 2 ticks per engine frame (tempoAccum), so the conductor sets each frame's
  // tick count. One conductor loop holds K bodies: K * nBody ticks is a whole number of Furnace frames (tempoAccum phase repeats) and
  // the fewest whole NTSC frames off per pass, so loop passes keep Furnace's frame phase (measured newer_song_lol: one body, 6399 ticks
  // = 5332.5 Furnace frames, drifted 0.41 NTSC frames per pass). Channel tracks loop on their own, so a longer conductor loop is fine.
  const useFt = fpt < 1 - 1e-9 && rate >= hz;
  let K = 1;
  for (let k = 1, best = Infinity; useFt && nBody && k <= 8; k++) {
    const fF = k * nBody * fpt, x = fF, e = Math.abs(x - Math.round(x)) / k;
    if (Math.abs(fF - Math.round(fF)) < 1e-6 && e < best - 1e-9) [best, K] = [e, k];
  }
  // One extra body after the loop so the block's last frame tempo leads into the next pass, not into silence.
  const nFt = nIntro + (K + 1) * nBody, bits = (b: number) => { let c = 0; for (; b; b &= b - 1) c++; return c; };
  // Furnace frames where some channel changes pitch or volume, from the cells: a row with data, a running 00/01/02/04/0A, a 03/E1/E2
  // porta until the next note, an instrument vol/arp/pitch macro after its note. frameTempos keeps its NTSC merges off them (busy[f] = bitmask of changing channels).
  // shortcut: a looped macro or a 03 porta counts as busy until the next note, FM operator macros are not read; a tighter model frees more frames.
  const busy = new Uint16Array(useFt ? furnaceTickOf(nFt - 1, fpt) + 1 : 0);
  for (let ch = 0; useFt && ch < nCh; ch++) {
    const run = new Set<number>();
    let t = 0, mac = 0, porta = false, insN = -1;
    for (let ci = 0; ci >= 0 && t < nFt; ci = ci + 1 < chunks.length ? ci + 1 : loopChunk) {
      const c = chunks[ci];
      c.rows.forEach((r, i) => {
        const cell = cellAt(ch, c.o, r), note = cell?.note ?? -1;
        if (cell && cell.instrument >= 0) insN = cell.instrument;
        if (note >= 0) { porta = false; mac = 0; }
        if (note >= 0 && note < 180) {
          const ins = m.instruments[insN];
          for (const code of [MACRO_VOL, MACRO_ARP, MACRO_PITCH]) {
            const mm = macro(ins, code, m.version);
            const lp = mm && mm.loop >= 0 && mm.loop < mm.length && mm.loop !== 255 && new Set(mm.data.slice(mm.loop, mm.length)).size > 1;
            if (mm) mac = Math.max(mac, lp ? Infinity : Math.ceil((mm.length * Math.max(1, mm.speed) + mm.delay) / fpt));
          }
        }
        for (const e of cell?.effects ?? []) {
          const k = e.type === 0x02 ? 0x01 : e.type === 0xfa ? 0x0a : e.type;
          if (k === 0x00 || k === 0x01 || k === 0x04 || k === 0x0a) { if (e.value > 0) run.add(k); else run.delete(k); }
          if (e.type === 0x03 || e.type === 0xe1 || e.type === 0xe2) { porta = e.value > 0; run.delete(0x01); }
        }
        const lit = run.size > 0 || porta, ed = cell?.effects?.some((e) => e.type === 0xed && e.value > 0);
        if (cell && (note >= 0 || cell.volume >= 0 || cell.effects?.some((e) => e.type >= 0))) busy[furnaceTickOf(t, fpt)] |= 1 << ch;
        for (let q = 0; q < c.ticks[i]; q++, t++, mac--) if (lit || ed || mac > 0) busy[furnaceTickOf(t, fpt)] |= 1 << ch;
      });
    }
  }
  const ft = useFt ? frameTempos(nFt, fpt, hz, Array.from(busy, bits), hz) : null;
  const span = (a: number, n: number) => (ft ? encodeTempos(ft.slice(a, a + n)) : conduct(n));
  // Driver frame of each first-pass sequence tick (mdsdrv.68k request loop, as frameTempos models it): frame 0 plays tick 0, then each
  // frame adds the last run tick's F9 + 1 to the counter and runs one tick per 128. PSG envelopes are cut per hit against it.
  const tempoTicks = ft ?? [];
  if (!ft) {
    const cb = [...span(0, nIntro), ...(loopChunk >= 0 ? span(nIntro, K * nBody) : [])]; // conduct(): only F9 vv ll triples
    for (let j = 0; j < cb.length; j += 3) for (let q = 0; q <= cb[j + 2]; q++) tempoTicks.push(cb[j + 1]);
  }
  const frameOfTick = [0];
  for (let g = 1, c = 0; frameOfTick.length < tempoTicks.length + 1; g++) {
    const d = (tempoTicks[frameOfTick.length - 1] ?? 0x7f) + 1, k = (c + d) >> 7;
    c = (c + d) & 127;
    for (let j = 0; j < k; j++) frameOfTick.push(g);
  }
  const phaseOf = (t: number) => ({ f0: frameOfTick[Math.min(t, frameOfTick.length - 1)], k: furnaceTickOf(t, fpt) });
  const noiseArps = new Map<string, number>();
  const hasFixedArp = (idx: number) => { const am = macro(m.instruments[idx], MACRO_ARP, m.version); return !!am && am.data.slice(0, am.length).some(arpIsFixed); };
  const insCache = new Map<string, { ins: number; peg: number; mtab: number }>();
  const envItems = new Map<string, number>();
  const mulItems = new Map<string, number>(); // FM voices with 16xy multipliers patched in, keyed on content
  const insRef = (kind: Kind, idx: number, phase?: HitPhase) => {
    const key = `${kind === 'fm' ? 'fm' : 'psg'}:${idx}`;
    let v = insCache.get(key);
    if (!v) {
      const ins = m.instruments[idx];
      const pm = macro(ins, MACRO_PITCH, m.version), am = macro(ins, MACRO_ARP, m.version);
      // Furnace runs macros once per engine tick at hz; virtual tempo only moves the row counter (playback.cpp tempoAccum), and the driver updates at hz, so envelopes go one step per tick.
      // A fixed arp gets its real table per note-on (noteArp); this one only holds the slot (fixed steps at transpose 0).
      const peg = pm && pitchEnvelope(pm, lossy), mt = am && arpTable(am, lossy, undefined, 1 / fpt, () => 0);
      v = { ins: item(kind === 'fm' ? fmVoice(ins) : psgEnvelope(ins, m.version, lossy)), peg: peg ? item(peg) : -1, mtab: mt ? tbItem(mt) : -1 };
      insCache.set(key, v);
    }
    if (kind === 'fm' || !phase || items.length >= 224) return v; // shortcut: per-hit tables only without virtual tempo and while the 256-item table has room; upgrade by sharing tables across close phases
    // Each hit gets the envelope cut for its own tick phase; hits with the same table share one item (keyed on content).
    const env = psgEnvelope(m.instruments[idx], m.version, new Lossy(), undefined, phase), ek = env.join();
    let e = envItems.get(ek);
    if (e === undefined) envItems.set(ek, (e = ek === items[v.ins].join() ? v.ins : item(env)));
    return { ...v, ins: e };
  };

  // 3. Per channel, per chunk: standalone command bytes.
  const keyOns: MdsKeyOn[] = [];
  // FMS/AMS live in B4 beside the pan (EA on an FM track keeps the pan bits). Furnace enables the LFO at reset (genesis.cpp lfoValue=8,
  // reg 22) and MDSDRV never writes 22, so a song that uses the LFO starts with F6 22 08. Off for other songs, keeping their bytes.
  const lfoOf = (n: number) => { const f = m.instruments[n]?.fm; return ((f?.ams ?? 0) & 3) << 4 | ((f?.fms ?? 0) & 7); };
  const songLfo = m.instruments.some((_, n) => lfoOf(n) !== 0);
  const tracks: Array<{ ch: number; op: number; chunks: Array<{ bytes: number[]; tieStart: boolean; head: number }>; wrap: number[] }> = [];
  for (let ch = 0; ch < nCh; ch++) {
    if (ids[ch] < 0) { // CSM timer: no MDSDRV track
      if (chunks.some((c) => c.rows.some((r) => (cellAt(ch, c.o, r)?.note ?? -1) >= 0))) lossy.add('CSM timer channel notes (no MDSDRV track)');
      continue;
    }
    const kind = kinds[ch], op = opOf?.[ch] ?? 0, pcm2 = dual && ids[ch] === 0x0a, fm6 = ids[ch] === 5 || pcm2;
    // ECxx timer (playback.cpp chan.cut): under delayBehavior 2 it runs on across rows until it fires or another ECxx replaces it.
    let pendCut = -1;
    let dacH = -1, dacT = 0; // the DAC header playing and its start tick: a looped sample is unrolled for its longest note (pcmNeed)
    // The playing header's source: sample, freq note, start offset (source frames), baked volume, and the note that keyed it (EAxx legato).
    let dac0 = { smp: -1, fn: 0, off: 0, v: 0, nv: 0 }, dacNext = dac0;
    const dacEnd = () => { if (dacH >= 0) pcmNeed.set(dacH, Math.max(pcmNeed.get(dacH) ?? 0, (tick - dacT) / rate)); dacH = -1; };
    // A header for the playing sample at freq note fn, starting at the source frame it reached by sequence tick t (loop-wrapped); sets dacNext.
    const dacAt = (t: number, fn: number): number => {
      const sm = m.samples[dac0.smp], fps = (sm.c4Rate || 8363) * 2 ** ((dac0.fn - 108) / 12);
      let off = dac0.off + Math.floor(((t - dacT) / rate) * fps);
      if (pcmLoops(sm) && off >= sm.loopEnd) off = sm.loopStart + ((off - sm.loopEnd) % (sm.loopEnd - sm.loopStart));
      dacNext = { ...dac0, fn, off };
      return pcmRef(dac0.smp, fn, dac0.v, off);
    };
    // 03xx on a playing sample (genesis.cpp NOTE_PORTA in dacMode): the freq note per Furnace tick from f0 (p[k + 1] = after tick k's step).
    let dacSl: { p: number[]; f0: number } | undefined;
    let envPh: HitPhase | undefined, trs = 0, kb = 0, ins = 0, vol = kind === 'fm' ? 127 : 15, pan = 0xc0, dtn = 0, noise = 3, sounding = false, any = false, tick = 0, slideEnd = 0, prevKey = -1, retN = -1, retNv = 0, pegDirty = false, portaXx = 0, legato = 0, arpBase = 0, hardRst = false;
    // E8xy/E9xy quick legato (playback.cpp nextTick): at Furnace tick legF the note moves by legT, no key-on and no macro restart.
    // genesis.cpp / sms.cpp DIV_CMD_LEGATO set the base frequency from the note alone, so a finished arp offset drops too: E4 to
    // kb + lg (absolute t_trs) does both and keeps the E8 envelope running, where a slurred note byte would restart it. lg: the offset now.
    let legF = -1, legT = 0, lg = 0;
    // 01xx/02xx (linear pitch): rate in 1/128 semitone per Furnace tick, poff = offset after the last tick so far. Furnace keeps the slide
    // running across notes and note offs (playback.cpp 0x01/0x02 leave inPorta false; NOTE_ON resets baseFreq, the slide goes on), so each
    // key-on restarts the envelope from 0 and only 01 00 / 02 00 / 03xx stop it, holding the reached offset until the next note.
    // The slide stops at Furnace's target (01: note 179, 02: note 0, genesis.cpp NOTE_PORTA clamps baseFreq) and targetResetsSlides
    // then clears portaSpeed (playback.cpp per-tick porta), so later notes do not slide. Furnace note = converter note + 60.
    // shortcut: limitSlides (156 / dispatch porta floor) and offsets past the driver's signed 16-bit range are clamped, lossy.
    // The driver key (note byte + transpose) must stay in 0..MAX_NOTE (mds_get_fm_pitch indexes its octave/note tables with it), so a slide
    // past that holds at the driver's end key instead of Furnace's (measured: golden_shit FM1 kick 02 c0 wrapped to 4 kHz below key 0).
    // PSG: E2 $80|v gives attenuation 15-v, added to the envelope attenuation 15-macro and clamped, the same sum as Furnace VOL_SCALE_LOG.
    // FM6 on a sample instrument: the driver turns E2 into one of 16 PCM gains (pcmDacAtt, the step at or above Furnace's dacVolTable) and
    // pcmRef bakes the rest into the sample. noOPN2Vol plays the DAC at full volume (genesis.cpp).
    const dacVol = (v: number) => (m.compatFlags.noOPN2Vol ? 127 : v);
    // Furnace KVS (fmsharedbase.h KVS): an operator takes the channel volume when kvs is 1, or 2 on a carrier; MDSDRV adds it to the carriers
    // of mds_fm_op_table[alg] only (same carriers as Furnace isOutput). An operator whose KVS differs gets base TL tl + att*(kvs - carrier)
    // through EE (fmtl), restated after every E1 (which reloads the voice TLs) and every E2. kvsIns is the voice the driver holds.
    let kvsIns = -1;
    // 12xx-15xx / 16xy operator TL and MUL overrides, register order (-1: the instrument's). Furnace keeps them in chan.state until a
    // note-on after an instrument change (genesis.cpp commitState), so E1 restates them: EE for TL, a patched voice for MUL.
    const tlOv = [-1, -1, -1, -1], mulOv = [-1, -1, -1, -1];
    let arOv = -1; // 19xx: attack rate of all four operators, until the instrument changes
    const drOv = [-1, -1, -1, -1]; // 56xx-5Axx: decay rate per register-order operator, until the instrument changes
    // all: restate every overridden TL (E1 reloads t_fm_tl from the voice); only: the one operator a 12xx-15xx just set.
    const kvsCmd = (v: number, all = false, only = -1): number[] => {
      const ops = kind === 'fm' ? m.instruments[kvsIns]?.fm?.operators : undefined;
      if (!ops || ops.length < 4 || pcm2 || (fm6 && m.instruments[ins]?.type === 4)) return [];
      const alg = m.instruments[kvsIns]!.fm!.algorithm & 7, att = 127 - v, out: number[] = [];
      for (let i = 0; i < 4; i++) {
        if (only >= 0 && i !== only) continue;
        const car = i >= MDS_FIRST_CARRIER[alg], k = ops[i].kvs ?? 2, scaled = k === 1 || (k === 2 && car), tl = tlOv[i] >= 0 ? tlOv[i] : ops[i].tl & 127;
        if (scaled === car) { if ((all || only === i) && tlOv[i] >= 0) out.push(0xee, i, tl); continue; }
        // FM3 special mode scales w_fm3_tl, which EE does not reach.
        if (op) { lossy.add('FM KVS on an extended channel 3 operator'); continue; }
        const base = tl + (scaled ? att : -att);
        if (base < 0 || base > 127) lossy.add('FM KVS operator TL beyond 0..127 (clamped)');
        out.push(0xee, i, Math.max(0, Math.min(127, base)));
      }
      return out;
    };
    const volCmd = (v: number) => [0xe2, kind === 'fm' ? (fm6 && m.instruments[ins]?.type === 4 ? pcmDacAtt(dacVol(v)) : 127 - v) : 0x80 | Math.max(0, Math.min(15, v)), ...kvsCmd(v)];
    // Sequence tick t runs on Furnace tick ceil((t + 1) * fpt) - 1: engine tick f adds N to tempoAccum and consumes every virtual tick
    // that brings it to D (playback.cpp nextTick, accum from 0), so at 180/150 the row ticks 4 and 5 share an engine tick (0,1,2,3,4,4).
    // Counted absolutely so carried phase does not drift.
    const fTick = (t: number) => furnaceTickOf(t, fpt);
    // Per-note macro the driver has no envelope for: FM volume (genesis.cpp outVol = VOL_SCALE_LOG_BROKEN(vol, val, 127)) and the noise
    // duty macro (sms.cpp snNoiseMode = val, the 20xy bits). outV: Furnace outVol, what E2 carries; a running volume macro owns it
    // (DIV_CMD_VOLUME only sets it while the macro is not running). macT: Furnace tick of the note-on, macK: last step emitted.
    let outV = vol, mac: FurnaceMacro | undefined, macT = 0, macK = -1, macOn = false;
    // A phase-reset macro step of 1 re-keys the playing FM note (genesis.cpp tick: std.phaseReset val 1 + active sets keyOn): F4 (DEViLBOX
    // MDSDRV re-key) keys off and on without restarting the arp table or pitch envelope. Step 0 is the note-on itself. prM: macro, prK: last step.
    let prM: FurnaceMacro | undefined, prK = -1;
    const prStep = (t: number): number[] | null => {
      if (!prM || !sounding) return null;
      const s = macroStep(prM, fTick(t) - macT);
      if (s.k === prK) return null;
      prK = s.k;
      return s.k > 0 && s.v === 1 && (s.on || s.k < prM.length) ? [0xf4] : null;
    };
    const vScale = (v: number, x: number) => m.compatFlags.newVolumeScaling ? Math.max(0, Math.min(127, v + x - 127)) : Math.floor((v * x + (m.compatFlags.ceilVolumeScaling ? 126 : 0)) / 127);
    const macStep = (t: number): number[] | null => {
      if (!mac || !macOn) return null;
      const s = macroStep(mac, fTick(t) - macT);
      if (s.k === macK) return null;
      macK = s.k; macOn = s.on;
      if (kind === 'fm') { const o = vScale(vol, Math.min(127, s.v)); if (o === outV) return null; outV = o; return volCmd(outV); }
      const nm = s.v & 3;
      if (nm === noise) return null;
      if ((nm ^ noise) & 2 && sounding && macK > 0) lossy.add('noise duty macro switches the PSG3 rate mode mid-note');
      noise = nm; return [0xea, NOISE_EA[noise]];
    };
    let prate = 0, poff = 0, pInit = false, pLimWas = NaN, curNv = -1, curKey = 0, dtnOut = 0;
    // PSG: E6 carries E5xx plus psgFix(key); each PSG chunk restates it, since a subroutine chunk can follow any detune.
    // Furnace's 04xy offset as 1/128 semitone at the playing key: fnum units (FM) or period units (PSG) without linear pitch.
    const vMap = (): ((o: number) => number) | undefined => m.compatFlags.linearPitch ? undefined : kind === 'psg' ? psgVibMap(curKey) : fmVibMap(curKey);
    const vO = (o: number): number => vMap()?.(o) ?? o;
    const psgOffs = () => psgOffsets(m.instruments[ins], m.version, vDepth ? vibOffsets(vRate, vDepth, vFine).map(vO) : undefined, vDepth && !m.compatFlags.continuousVibrato ? (t) => vO(vibOffAt(vRate, vDepth, vFine, t)) : undefined);
    const effDtn = () => kind === 'psg' ? Math.max(-128, Math.min(127, dtn + psgFix(curKey, psgOffs()))) : dtn;
    // Pitch offset under the slide plus detune: a PSG slide step gets its own fix, since the driver truncates the interpolated period.
    // Under 04xy the step is scored on the E8 node the driver plays at tick t: MDSDRV restarts the envelope at node 0 on every note
    // byte (slurred too, @do_peg nf_key_on) and every E8, then steps one node per frame; E4/E6 leave it alone (newer_song_lol PSG2
    // 30.017 s: node -36 at step 2 wrote 124 where Furnace has 125). eT/eP: tick and vibrato pos of the last envelope restart.
    // shortcut: E5xx detune under such a slide keeps the plain psgFix detune; upgrade if a song slides a detuned PSG under 04xy.
    let eT = -1, eP = 0;
    const slidePitch = (off: number, t?: number) => {
      if (kind !== 'psg' || !off) return 2 * off + effDtn();
      const base = Math.max(-128, Math.min(127, dtn)) + psgFix(curKey, psgOffs(), off);
      if (!vDepth || dtn || t === undefined || eT < 0 || t < eT) return base;
      const o = vibNodeOff(eP, vRate, vDepth, vFine, fpf, t - eT), at = (c: number) => mdsPsgPitch(curKey * 256 + c + 2 * o);
      const want = Math.min(1023, Math.round(sndPeriod(curKey + (off + o) / 128)));
      for (let j = 0; j <= 64; j++) for (const c of j ? [base - j, base + j] : [base]) if (curKey * 256 + c + 2 * o >= 0 && at(c) === want) return c;
      return base;
    };
    // 03xx under a running 04xy: MDSDRV has one pitch envelope (E8, the vibrato), so the linear slide goes out per sequence tick as
    // E4 transpose + E6 detune, which mds_pitch_update adds before the envelope (pitch = note + trs + dtn, then + E8 output).
    // sA: slide offset from the target at the note (1/128 semitone, 0 = none), stepped sStep per Furnace tick from Furnace tick sF0.
    // shortcut: the E4 state is not re-set at the song loop point; a slide running across the loop starts the loop transposed.
    // An arp macro table writes t_trs too (`16 tt`, absolute, every step), so while it runs it would overwrite the slide's E4. Under
    // such a slide the slur note gets its own table (arpBake): arp value + slide transpose per sequence tick, and E4 stays out.
    let sA = 0, sStep = 0, sF0 = 0, trsOut = 0, arpT0 = 0, baked = false;
    let kbArp = false, fxTabEnd = -1; // an FM note past C-0..A-7 runs its own copy of the instrument arp table with the key offset kb in each step
    // 00xy as Furnace's chan state (playback.cpp nextTick): arpStage steps note, +x, +y every arpSpeed Furnace ticks, each a LEGATO,
    // so slideCmd adds the offset the last step set (fxO) to its E4. fxRow: that offset per Furnace tick of this row from fxF0.
    // shortcut: the PSG period fix (psgFix) is the base note's, an arp step may land one period off; upgrade if a PSG arp is measured off.
    const ko = { keyOn: false }; // Furnace chan.keyOn, for keyOffAffectsArp
    let fxArp = 0, fxSp = Math.max(1, s.arpLen ?? 1), fxTk = 1, fxSt = 255, fxO = 0, fxRow: number[] = [], fxF0 = 0, fxYield = false, fxRst = false;
    const fxArpAt = (f: number) => (fxRow.length ? fxRow[Math.max(0, Math.min(fxRow.length - 1, f - fxF0))] : fxO);
    // sTail: last Furnace tick a keyed-off slide still steps on. Furnace runs NOTE_PORTA while keyOff is set (playback.cpp:2537), so a
    // slide keeps stepping past a note-off until it lands on its target (measured 1:1, newer_song_lol FM1-3 22.75 s and 58.9 s).
    let sTail = -1;
    const slideOff = (f: number) => (sA ? Math.sign(sA) * Math.max(0, Math.abs(sA) - sStep * (f - sF0 + 1)) : 0);
    // Furnace keeps inPorta after a 03xx note until the slide reaches its target (targetResetsSlides), 03 00, 01xx/02xx or a note off:
    // a note in between without 03 only retargets the slide (playback.cpp commit note on: inPorta && keyOn -> portaNote = note, no
    // NOTE_ON), so it slides on from the pitch reached, macros not restarted. fA/fF0: the linear E8 slide in flight, as sA above;
    // pXx: the 03xx speed it runs at (0 = no porta in flight). Non-linear pitch: nlPath is the slide in flight per Furnace tick from
    // nlF0 (portaPath), the same retarget holds (Fancy_Promenard FM2 o0 r4: an A-4 after E2 97 slides on 468.98, 454.35, 440.13 Hz).
    let fA = 0, fF0 = 0, pXx = 0, nlPath: number[] = [], nlF0 = 0;
    // Non-linear 01xx/02xx: nrate = signed xx, kept across notes until 0100/0200/03xx/E1/E2 like Furnace's portaSpeed. Every note-on
    // restarts it from the note (the key-on tick already holds one step: Fancy_Promenard FM1 18.707 s 02 2F on 698.19 Hz keys on at
    // 659.99, then 621.78, 583.58). npPath: this note's slide per Furnace tick from npF0 (portaPath), a held single key after a stop.
    let nrate = 0, npPath: number[] = [], npF0 = 0;
    const flyOff = (f: number) => (fA ? Math.sign(fA) * Math.max(0, Math.abs(fA) - pXx * pss * (f - fF0 + 1)) : 0);
    // 01xx/02xx and an absolute pitch macro under a running 04xy: the one E8 envelope is the vibrato, and a summed envelope cannot hold
    // them (a ramp plus a sine never repeats, and t_peg_pos is a byte: 256 nodes, ~4 s), so their offset goes out per sequence tick in
    // slideCmd too, added to sA (Furnace: pitch = base + pitch (vibrato) + pitch2 (macro), playback.cpp / genesis.cpp calcFreq).
    // Ramp: offset rB before Furnace tick rF0, rRate per tick from rF0 on (first step on the row tick, as pslideCmd), held at rLim.
    // pm: the instrument's pitch macro, stepped from the note's Furnace tick pmF0 (macroStep). rEnd: E4/E6 still carry an ended one.
    let rOn = false, rEnd = false, rB = 0, rRate = 0, rF0 = 0, rLim = 0, pm: FurnaceMacro | undefined, pmF0 = 0;
    const rampOff = (f: number): number => (!rOn ? 0 : !rRate ? rB : rRate > 0 ? Math.min(rLim, rB + rRate * (f - rF0 + 1)) : Math.max(rLim, rB + rRate * (f - rF0 + 1)));
    const setRamp = (t: number, base: number) => {
      const on = vDepth > 0 && (prate !== 0 || base !== 0);
      rEnd ||= rOn && !on; rOn = on; rB = base; rRate = prate; rF0 = fTick(t); if (prate) rLim = pLimit();
    };
    const setPm = () => { const p = vDepth && insRef(kind, ins).peg >= 0 ? macro(m.instruments[ins], MACRO_PITCH, m.version) : undefined; rEnd ||= !!pm && !p; pm = p; };
    const legFire = (t: number): boolean => {
      if (legF < 0 || fTick(t) < legF) return false;
      const f = fTick(t), am = macro(m.instruments[ins], MACRO_ARP, m.version);
      if (kind !== 'fm' && kind !== 'psg') lossy.add('E8xy/E9xy quick legato on the noise or sample channel (dropped)');
      else if ((am && ((am.loop >= 0 && am.loop < am.length) || f - pmF0 < am.length * Math.max(1, am.speed))) || fxArp || baked || f < fxTabEnd) lossy.add('E8xy/E9xy quick legato under a running arp (the arp table keeps its transpose)');
      else { lg += legT; prevKey += legT; curKey += legT; }
      legF = -1; legT = 0;
      return true;
    };
    const slideCmd = (t: number): number[] => {
      const f = fTick(t), so = slideOff(f), off = so + rampOff(f) + (pm ? macroStep(pm, f - pmF0).v : 0), o = slidePitch(off, t), st = Math.floor((o + 128) / 256), tr = kb + lg + st + fxArpAt(f), d = o - 256 * st, out: number[] = [];
      if (!so) sA = 0;
      rEnd = false;
      if (baked || f < fxTabEnd) trsOut = tr;
      else if (tr !== trsOut) out.push(0xe4, (trsOut = tr) & 0xff);
      if (d !== dtnOut) out.push(0xe6, (dtnOut = d) & 0xff);
      return out;
    };
    // 04xy state: pos was `vPos` at tick `vAt` and advances by vRate per tick while vDepth > 0 (playback.cpp).
    let vDepth = 0, vRate = 0, vPos = 0, vAt = 0, vFine = m.compatFlags.linearPitch ? 15 : 4; // engine.cpp: vibratoFine 4 without linear pitch
    const vSync = (t: number) => { if (vDepth) vPos = (vPos + (fTick(t) - fTick(vAt)) * vRate) % 64; vAt = t; };
    // Driver mtab steps once per sequence tick after the row's commands (mds_update_mtab), from table position 0 at note-on or EB.
    // shortcut: a looping arp macro is not baked (lossy); upgrade by appending its loop body with a jump if a song needs it.
    const arpBake = (t0: number): number | undefined => {
      const am = macro(m.instruments[ins], MACRO_ARP, m.version);
      if (!am || insRef(kind, ins).mtab < 0) return undefined;
      if (am.loop >= 0 && am.loop < am.length && am.loop !== 255) { lossy.add('03xx under 04xy on a looping arp macro (arp overwrites the slide transpose)'); return undefined; }
      if (am.data.slice(0, am.length).some(arpIsFixed)) { lossy.add('03xx under 04xy on a fixed arp macro'); return undefined; }
      const sp = Math.max(1, am.speed), at = (i: number) => Math.round((i * sp) / fpt), vals = am.data.slice(0, am.length).map((v) => (v << 2) >> 2);
      const arpAt = (j: number) => { let i = 0; while (i + 1 < vals.length && at(i + 1) <= j) i++; return vals[i]; };
      const out: number[] = [];
      for (let k = t0; ; k++) {
        const off = slideOff(fTick(k)), v = arpAt(k - arpT0) + Math.floor((slidePitch(off, k) + 128) / 256);
        if (out.length && out[out.length - 3] === (v & 0xff) && out[out.length - 1] < 255) out[out.length - 1]++;
        else out.push(0x16, v & 0xff, 0x81, 0);
        if (!off && k - arpT0 >= at(vals.length - 1)) break;
      }
      out.push(0x80, 0);
      const key = out.join(',');
      if (!noiseArps.has(key)) noiseArps.set(key, tbItem(out));
      return noiseArps.get(key)!;
    };
    // PSG note-on under 04xy with a non-looping arp: the leading arp steps play one vibrato offset each (phase reset at the note), and
    // the single detune cannot fit them and the whole vibrato on another key (newer_song_lol PSG1 key 42 04 55: detune -13 misses
    // vibrato +25, -12/-11 miss the note-on 128 + 18, 142 vs 141). Those frames get their own E8 node, the value nearest the vibrato
    // that writes Furnace's period. Empty when the plain node already hits.
    const psgLead = (): number[] => {
      const am = macro(m.instruments[ins], MACRO_ARP, m.version);
      if (kind !== 'psg' || sA || dtn || !vRate || !am || am.length < 2 || macro(m.instruments[ins], MACRO_PITCH, m.version)) return [];
      if ((am.loop >= 0 && am.loop < am.length && am.loop !== 255) || am.data.slice(0, am.length).some(arpIsFixed)) return [];
      const sp = Math.max(1, am.speed), out: number[] = [];
      for (let n = 0; ; n++) {
        const T = Math.round(n * fpf), i = Math.floor(T / sp);
        if (i >= am.length - 1) break;
        const a = (am.data[i] << 2) >> 2, o = vO(vibOffAt(vRate, vDepth, vFine, T)), base = curKey * 256 + dtnOut + 256 * a;
        const want = Math.min(1023, Math.round(sndPeriod(curKey + a + o / 128)));
        let w = 2 * o;
        for (let j = 1; j <= 64 && mdsPsgPitch(base + w) !== want; j++) w = [2 * o - j, 2 * o + j].find((c) => mdsPsgPitch(base + c) === want) ?? 2 * o;
        out.push(w);
      }
      return out.some((w, n) => w !== 2 * vO(vibOffAt(vRate, vDepth, vFine, Math.round(n * fpf)))) ? out : [];
    };
    const vibCmd = (t: number, noteOn = false): number[] => {
      vSync(t); eT = t; eP = vPos;
      // The PSG detune depends on the vibrato (psgFix offsets), so a 04xy change restates E6; a slide in flight owns E6 (slideCmd).
      const d = kind === 'psg' && !sA && effDtn() !== dtnOut ? [0xe6, (dtnOut = effDtn()) & 0xff] : [];
      return [...d, 0xe8, extItem(vibratoEnvelope(vPos, vRate, vDepth, vFine, fpf, noteOn && !vPos ? psgLead() : [], vMap())) + 1];
    };
    // 0Axy: Furnace keeps volume in 1/256 steps and adds x*64 (or -y*64) every tick, the row's first tick included, until it clamps at
    // 0 or the channel maximum (playback.cpp per-tick volume slides); the driver gets an E2 on every tick where volume>>8 changes.
    const vmax = kind === 'fm' ? 127 : 15;
    let vol256 = vol << 8, vspeed = 0;
    // volStep runs once per sequence tick and steps the slide once per Furnace tick that falls in it (fpt per sequence tick).
    let fAcc = 0;
    const volStep = (): number[] | null => {
      let cmd: number[] | null = null;
      for (fAcc += fpt; fAcc >= 1 - 1e-9; fAcc -= 1) cmd = volStep1() ?? cmd;
      return cmd;
    };
    // 07xy tremolo: per tick with no volume slide, pos += x (mod 128) and the chip gets max(0, volume - tremTable[pos] * y) >> 8
    // (playback.cpp per-tick tremolo; volume itself stays). A nonzero 0Axy/FAxy/F3xx/F4xx clears it.
    let trDepth = 0, trRate = 0, trPos = 0;
    const volStep1 = (): number[] | null => {
      if (!vspeed && trDepth) {
        trPos = (trPos + trRate) & 127;
        const o = Math.max(0, vol256 - TREM_TABLE[trPos] * trDepth) >> 8;
        if (o === outV || (kind === 'fm' && macOn)) return null;
        outV = o; return volCmd(outV);
      }
      if (!vspeed) return null;
      const before = vol;
      vol256 += vspeed;
      if (vol256 > vmax << 8) { vol256 = vmax << 8; if (!m.compatFlags.noVolSlideReset) vspeed = 0; }
      else if (vol256 < 0) { vol256 = m.compatFlags.legacyVolumeSlides ? (vmax << 8) + 1 : 0; if (!m.compatFlags.noVolSlideReset) vspeed = 0; }
      vol = vol256 >> 8;
      if (vol === before || (kind === 'fm' && macOn)) return null;
      outV = vol; return volCmd(outV);
    };
    // tpf: sequence ticks per frame; fpf: Furnace ticks per frame (what per-frame pitch envelopes step through).
    const pss = Number(m.compatFlags.pitchSlideSpeed) || 1, tpf = (tempo + 1) / 128, fpf = tpf * fpt;
    // PSG3-rate noise maps every offset through noisePitch, so its driver key never passes MAX_NOTE (the easy region tops out at period 1).
    const easyMap = () => kind === 'noise' && !!(noise & 2);
    // Up: FM keys run to B-9 in mds_get_fm_pitch (block 7 doubling above A-7), so an FM slide stops where Furnace's does, or at the
    // envelope's signed 16-bit offset (127 semitones); PSG keys stop at the driver's note-byte range. Down stops at key 0 (inaudible).
    const pLimit = () => (prate > 0 ? Math.min(119 - curNv, kind === 'fm' ? 127 : easyMap() ? 119 : MAX_NOTE - curKey) : -Math.min(curNv + 60, curKey)) * 128;
    // MDSDRV extended node: frame k of a node is init + (k+1)*delta, held len+1 frames (mdsdrv.68k @extended).
    // Node 0 runs the slide up to the frame before the target, node 1 holds the target.
    const npNow = (f: number) => (npPath.length ? npPath[Math.min(npPath.length - 1, Math.max(0, f - npF0))] : curNv);
    const nslideCmd = (from: number, f: number): number[] => {
      const end = nrate ? (nrate > 0 ? 119 : -60) : from, xx = Math.abs(nrate), fm = kind === 'fm'; // Furnace slides to note 0 / the top note
      npPath = portaPath(from, end, xx, fm); npF0 = f; pegDirty = true;
      return [0xe8, slideItem(portaEnvelope(from, end, xx, fm, 0, fpf, !fm ? curKey * 256 + dtnOut : undefined, curNv)) + 1];
    };
    const pslideCmd = (): number[] => {
      const w = (v: number) => { const c = Math.max(-0x8000, Math.min(0x7fff, Math.round(v))); if (c !== Math.round(v)) lossy.add('01xx/02xx offset beyond 128 semitones (clamped)'); return c & 0xffff; };
      const node = (v: number, dv: number, len: number, next: number) => { const a = w(v), d = w(dv); return [a >> 8, a & 0xff, d >> 8, d & 0xff, len, next]; };
      pInit = poff !== 0; pegDirty = true; pLimWas = prate ? pLimit() : NaN;
      let env: number[];
      // Easy noise (noisePitch): Furnace writes a PSG3 period per semitone above the threshold, so each frame's offset goes through
      // noisePitch (driver pitch relative to the note's own). A slide that touches that region follows it frame by frame.
      const nz = easyMap() ? noisePitch(m, curNv * 128) : 0, pv = (v: number) => (easyMap() ? noisePitch(m, curNv * 128 + v) - nz : 2 * v);
      if (!prate) env = node(pv(poff), 0, 255, 0);
      else {
        // Furnace steps the offset once per engine tick, not per frame: frame k plays tick round((k + 1) * fpf), so the first 64 frames
        // follow that staircase (Solar_Man FM4 68.77 s, 02 20 at 56 Hz: a smooth per-frame ramp ran up to 50 cents off). Runs of
        // equal steps share a node; `next` is the node index the driver goes to after len + 1 frames. Beyond 64 frames the ramp goes on linearly.
        const lim = pLimit(), past = (v: number) => (prate > 0 ? v >= lim : v <= lim), vals: number[] = [];
        // shortcut: an easy-noise slide follows up to 200 frames (3.3 s at 60 Hz), then the end value holds; upgrade if a song slides slower.
        const mapped = pv(poff) !== 2 * poff || pv(lim) !== 2 * lim, cap = mapped ? 200 : 64;
        for (let k = 0; k < cap && !past(poff + prate * Math.round((k + 1) * fpf)); k++) vals.push(poff + prate * Math.round((k + 1) * fpf));
        const nodes: Array<[number, number, number]> = [];
        for (let i = 0, prev = pv(poff); i < vals.length; ) {
          const dv = pv(vals[i]) - prev; let j = i;
          while (j + 1 < vals.length && pv(vals[j + 1]) - pv(vals[j]) === dv && j - i < 254) j++;
          nodes.push([prev, dv, j - i]); prev = pv(vals[j]); i = j + 1;
        }
        const last = vals.length ? vals[vals.length - 1] : poff, d = 2 * prate * fpf, j = Math.ceil((2 * (lim - last)) / d) - 1;
        if (!mapped && vals.length === 64 && j >= 1) nodes.push([2 * last, d, Math.min(254, j - 1)]);
        env = [...nodes.flatMap(([v, dv, len], i) => node(v, dv, len, i + 1)), ...node(pv(lim), 0, 255, nodes.length)];
      }
      return [0xe8, extItem(env) + 1];
    };
    const out: Array<{ bytes: number[]; tieStart: boolean; head: number }> = [];
    let wrap: number[] = [], mtabOn = false;
    // The loop point sits at the track's first note in the loop chunk: the rows before it (rests, 04xy on the release tail) replay in
    // the wrap with song-end state, so a vibrato E8 there continues Furnace's song-end phase (newer_song_lol FM4 96.17 s).
    const lc = chunks[loopChunk];
    const firstNote = lc ? lc.rows.findIndex((r) => { const cell = cellAt(ch, lc.o, r); const v = noteOf(cell); return v > NO_NOTE && v < 253; }) : -1;
    // Furnace 0.6.8.3 genesis.cpp: 17xx sets dacMode; a non-sample note keeps it (compat DAC) unless the last DAC note was a sample instrument.
    // Channel state, not chunk state: a 17 01 in one order still holds in the next.
    let lastIns = -1; // voice the driver holds at a chunk end (curIns of the chunk before)
    // FM voice item the last E1 loaded. A chunk head skips E1 when it would load the same one: E1 rewrites ~30 YM registers (~0.9 ms of
    // the tick per channel), so an order boundary that restated every voice put the last channels' key-ons 4-6 ms after the tick
    // (Fancy_Promenard 3.86 s PSG2 +4.1 ms); Furnace writes nothing there.
    let drvVoice = -1;
    let psgEnv = -1; // PSG envelope item of the last E1
    let relHeld = false; // a PSG === left the note sounding (no release section) but Furnace's channel keyed off
    let dacMode = false, furnaceDac = false, sOff = 0; // sOff: 90xx-92xx offset bytes (playback.cpp chan.sampleOff, kept across rows)
    type Tok = { cmd: 'note' | 'tie' | 'rest'; n: number; t: number; pre: number[] };
    // A chunk's last token waits for the next chunk's first row: a 30xx note there keys it off one tick early (bytes stay the chunk's own).
    let carry: { t: Tok; emit: (t: Tok) => void } | undefined;
    for (const [ci, c] of (lc ? [...chunks, lc] : chunks).entries()) {
      const wrapPass = ci === chunks.length;
      let faAt = -1;
      // A note held across the chunk start keeps its voice: E1 keys the channel off (FM) or restarts the envelope from silence (PSG), and
      // Furnace writes nothing there (Fancy_Promenard FM2 3.86 s, Puyopuyo FM2/4/5 3.73 s). Such a chunk starts with a tie, so it is never
      // a shared subroutine and its state is the linear one. A note or key-off on row 0 ends the note itself, so the head stays.
      const c0 = cellAt(ch, c.o, c.rows[0]), n0 = noteOf(c0);
      const held = sounding && (n0 === NO_NOTE || !!c0?.effects?.some((e) => e.type === 0xed && e.value > 0));
      // A finished one-shot arp table replays from step 0 when the head restates EB, and the driver steps it on rests too (Solar_Man FM4
      // 34.3 s: a key-off row at a chunk head played the +12 step on the release tail). EB 00 + E4 <last step> holds the pitch Furnace keeps;
      // `baked` makes the next note restate the table.
      const am0: FurnaceMacro | undefined = kind === 'noise' || baked ? undefined : macro(m.instruments[ins], MACRO_ARP, m.version);
      const arpHold: number | undefined = am0 && insRef(kind, ins).mtab >= 0 && !(am0.loop >= 0 && am0.loop < am0.length && am0.loop !== 255)
        && tick - arpT0 >= Math.round(((am0.length - 1) * Math.max(1, am0.speed)) / fpt)
        ? (arpIsFixed(am0.data[am0.length - 1]) ? arpFixedNote(am0.data[am0.length - 1]) - arpBase : (am0.data[am0.length - 1] << 2) >> 2) : undefined;
      // A slide still running at a chunk start keeps its envelope: E8 would restart it from the instrument's own one.
      const insCmd = (chunkStart = false) => {
        const r = insRef(kind, ins, envPh);
        const peg = (chunkStart ? sounding && (prate || poff) : prate) ? pslideCmd() : chunkStart && tick < slideEnd ? [] : [0xe8, r.peg + 1];
        kvsIns = ins;
        // E1 loads DT/MUL later in the frame (nf_ins), over any ED, so 16xy overrides travel in the voice itself.
        let vIns = r.ins;
        if (kind === 'fm' && (arOv >= 0 || mulOv.some((x) => x >= 0) || drOv.some((x) => x >= 0))) {
          const v = items[r.ins].map((b, j) => (j < 4 && mulOv[j] >= 0 ? (b & 0xf0) | mulOv[j] : j >= 4 && j < 8 && arOv >= 0 ? (b & 0xc0) | arOv : j >= 8 && j < 12 && drOv[j - 8] >= 0 ? (b & 0x80) | drOv[j - 8] : b)), k = v.join();
          vIns = mulItems.get(k) ?? (k === items[r.ins].join() ? r.ins : item(v));
          mulItems.set(k, vIns);
        }
        // An arp table's `16 tt` steps write t_trs and EB 00 leaves the last one in force (Solar_Man FM5 47.3 s: an octave up after
        // an 0/12 arp instrument), so an instrument without one restates the transpose; a chunk head can follow any table.
        const tr = r.mtab < 0 && (chunkStart || mtabOn) ? [0xe4, (kind === 'noise' ? (Number.isNaN(trs) ? (trs = 0) : trs) : Number.isNaN(trsOut) ? kb : trsOut) & 0xff] : [];
        mtabOn = r.mtab >= 0;
        // EA on a dummy id sets the noise mode: an OP2-OP4 track leaves the LFO to OP1's channel 2 track.
        const lfo = songLfo && kind === 'fm' && op <= 1 ? [0xea, lfoOf(ins)] : [];
        const e1 = chunkStart && kind === 'fm' && vIns === drvVoice ? [] : [0xe1, vIns];
        if (kind === 'fm') drvVoice = vIns; else psgEnv = vIns;
        if (chunkStart && arpHold !== undefined) return [...e1, ...lfo, ...peg, 0xeb, 0, 0xe4, arpHold & 0xff, ...kvsCmd(outV, true)];
        return [...e1, ...lfo, ...peg, 0xeb, r.mtab + 1, ...tr, ...kvsCmd(outV, true)];
      };
      // FM6 with a sample instrument plays PCM (genesis.cpp: dacMode from the instrument type at each note-on); E1 would leave PCM mode.
      const isDac = (n: number) => kind === 'fm' && fm6 && m.instruments[n]?.type === 4;
      let curPcm = -1, pcmOn = false;
      if (!held) { baked = arpHold !== undefined; arpT0 = tick; } // insCmd(true) restates EB, which restarts the instrument's arp table
      // Chunk head: the channel state a chunk starts from. The loop chunk's head plays once; the wrap restates it from the song-end state.
      const head = (): number[] => [...(isDac(ins) || pcm2 || dacMode || held ? [] : insCmd(true)), ...(vDepth && any ? vibCmd(tick) : []), ...volCmd(outV), ...(kind === 'fm' ? [0xe9, pan] : []), ...(kind === 'noise' ? [0xea, NOISE_EA[noise]] : []), ...((sA || rOn || pm) && sounding ? (trsOut = dtnOut = NaN, slideCmd(tick)) : kind === 'psg' ? [0xe6, (dtnOut = effDtn()) & 0xff] : dtn ? [0xe6, (dtnOut = dtn) & 0xff] : (dtnOut = 0, []))];
      const bytes = head(), headLen = bytes.length;
      // One sequence tick's mid-row commands: 0Axy volume step and the per-tick slide.
      // A 03xx slide on a playing sample at sequence tick t: F0 with a header at this tick's pitch from the frame reached (the driver
      // restarts the Z80 on a new header while PCM plays, mds_pcm_update). Z80 rate steps are ~12.5%, so the pitch is baked per header.
      const dacSlide = (t: number): number[] => {
        if (!dacSl || dacH < 0) return [];
        const fn = dacSl.p[Math.min(dacSl.p.length - 1, fTick(t) - dacSl.f0 + 1)];
        if (fn === dac0.fn) return [];
        const h = dacAt(t, fn);
        if (h < 0) { dacSl = undefined; return []; } // the sample ended before this tick
        pcmNeed.set(dacH, Math.max(pcmNeed.get(dacH) ?? 0, (t - dacT) / rate));
        pcmCap.add(h); dacH = h; dacT = t; dac0 = dacNext; curPcm = h;
        return [0xf0, h];
      };
      const tickPre = (t: number): number[] | null => { const lf = legFire(t), v = [...(volStep() ?? []), ...(macStep(t) ?? []), ...(prStep(t) ?? []), ...dacSlide(t)], sl = lf || (sA && (sounding || fTick(t) <= sTail)) || ((rOn || pm || fxRow.length) && sounding) ? slideCmd(t) : []; return v.length || sl.length ? [...v, ...sl] : null; };
      let curIns = held ? lastIns : dacMode && !isDac(ins) ? -1 : ins; // a compat-DAC head sends no E1, so the next FM note must
      const tok: Tok[] = [];
      const emit = (t: Tok) => {
        bytes.push(...t.pre);
        let left = t.t, first = true;
        while (left > 0) {
          const len = Math.min(128, left);
          if (t.cmd === 'note' && first) bytes.push(0x82 + t.n, len - 1);
          else if (t.cmd === 'rest') bytes.push(len - 1);
          else bytes.push(0x81, len - 1);
          left -= len; first = false;
        }
      };
      let tieStart = false;
      // One sequence tick of the current state; `pre` or `cut` starts a new tie/rest token there (0A steps, ECxx, EDxx split rows).
      const addTick = (pre: number[] | null, cut = false) => {
        if (cut) sounding = false;
        if (pre || cut || !tok.length) {
          if (!tok.length && i0) tieStart = sounding;
          if (tok.length) emit(tok.pop()!);
          tok.push({ cmd: sounding ? 'tie' : 'rest', n: 0, t: 0, pre: pre ?? [] });
        }
        tok[tok.length - 1].t += 1;
      };
      let i0 = false;
      c.rows.forEach((r, i) => {
        if ((ci === loopChunk || wrapPass) && i === firstNote) { if (tok.length) emit(tok.pop()!); faAt = bytes.length; }
        if (wrapPass && faAt >= 0) return;
        const cell = cellAt(ch, c.o, r);
        let nv = noteOf(cell), shY = 0, shX = 0, shFrom = NaN;
        const insNew = !!cell && cell.instrument >= 0 && cell.instrument !== ins;
        if (cell && cell.instrument >= 0) ins = cell.instrument;
        // PCM2 only plays sample instruments (sysDef.cpp: DIV_INS_AMIGA); MDSDRV id 0a has no FM voice.
        if (pcm2 && nv > NO_NOTE && nv < 253 && !isDac(ins)) { lossy.add('DualPCM PCM2: non-sample instrument note dropped'); nv = NO_NOTE; }
        // === / REL on PSG only releases the macros (sms.cpp NOTE_OFF_ENV / ENV_RELEASE): with no release section in the envelope the
        // note sounds on, so no key-off. === still keys the channel off in playback.cpp (a later 03xx / EAxx note is a plain note-on).
        if ((kind === 'psg' || kind === 'noise') && (nv === 254 || nv === 255) && sounding && !(psgEnv >= 0 && psgEnvReleases(items[psgEnv]))) { relHeld ||= nv === 254; nv = NO_NOTE; }
        else if (nv >= 253) relHeld = false;
        else if (relHeld && nv > NO_NOTE) { sounding = false; relHeld = false; }
        // An OP2-OP4 instrument loads only its own operator plus its algorithm with OP1's feedback (driver E1 on an operator track,
        // mdsdrv.68k mds_fm_update_ins; Furnace genesisext.cpp commitStateExt, fbAllOps off).
        const cmds: number[] = [];
        const opEd: number[] = []; // cmds index of each 19xx/16xy ED register write: dropped when this row loads the voice
        let pChanged = false, pDrop = false, nChanged = false, vChanged = false, dacOff = false, rowOff = -1;
        // Furnace commits the instrument's operators at a note-on after an instrument change, before the row's post effects (12xx-16xy).
        if (kind === 'fm' && nv > NO_NOTE && nv < 253 && ins !== curIns) { tlOv.fill(-1); mulOv.fill(-1); arOv = -1; drOv.fill(-1); }
        // EDxx runs the whole row xx ticks late; ECxx keys off xx ticks after the row runs (playback.cpp rowDelay / cut, delayBehavior 2).
        // Both count Furnace engine ticks (hz), so under virtual tempo they land on the nearest sequence tick.
        const fxv = (t: number) => cell?.effects?.find((e) => e.type === t && e.value > 0)?.value ?? 0;
        // rowDiv > 1: sequence tick s runs Furnace tick k*s+k-1, so the first one at or after f is floor(f / k) (round would overshoot by a tick).
        const seqAt = (f: number) => (rowDiv > 1 ? Math.floor(f / fpt + 1e-9) : Math.round(f / fpt)) - tick, edF = fTick(tick) + fxv(0xed);
        let delay = fxv(0xed) ? Math.max(0, seqAt(edF)) : 0, cutAt = fxv(0xec);
        if (delay >= c.ticks[i]) { lossy.add('EDxx delay not shorter than the row (played on the row)'); delay = 0; }
        cutAt = cutAt ? Math.max(delay + 1, seqAt((fxv(0xed) ? edF : fTick(tick)) + cutAt)) : 0;
        // Strict policies (0, 1) drop a cut that does not fit the row, as Furnace does.
        if (cutAt && (cutAt < c.ticks[i] || m.compatFlags.delayBehavior === 2)) pendCut = tick + cutAt;
        const cutHere = (k: number) => { if (tick + k !== pendCut) return false; pendCut = -1; return true; };
        i0 = i === 0;
        for (let k = 0; k < delay; k++) addTick(tickPre(tick + k), cutHere(k));
        if (cell && cell.volume >= 0) { vol = cell.volume; vol256 = vol << 8; if (!(kind === 'fm' && macOn)) cmds.push(...volCmd(outV = vol)); }
        // A note while the key is off clears 00xy on PSG (sms.cpp keyOffAffectsArp, playback.cpp 887-896); FM keeps it.
        if (keyOffClearsArp(ko, cell) && kind !== 'fm') fxArp = 0;
        // Under compatibleArpeggio a note skips the arp on its tick (playback.cpp).
        if (nv > NO_NOTE && nv < 253) { if (fxArp && m.compatFlags.compatibleArpeggio) fxYield = true; }
        // E0xx arp speed: every channel's (arpSpeedGlobal) lands before any channel's tick runs.
        for (let c2 = 0; c2 < nCh; c2++) if (c2 === ch || m.compatFlags.arpSpeedGlobal) for (const e of cellAt(c2, c.o, r)?.effects ?? []) if (e.type === 0xe0 && e.value > 0) fxSp = e.value;
        for (const e of cell?.effects ?? []) {
          if (e.type < 0 || FX_FLOW.has(e.type)) continue;
          if (e.type === 0xe0) continue;
          // E8xy/E9xy: y semitones up/down x Furnace ticks into the row (playback.cpp legatoDelay x+1, stepped on the row tick too); y 0 cancels.
          if (e.type === 0xe8 || e.type === 0xe9) { const y = e.value & 15; legF = y ? fTick(tick + delay) + (e.value >> 4) : -1; legT = e.type === 0xe8 ? y : -y; continue; }
          if (e.type === 0x00 && kind !== 'noise') { fxArp = Math.max(0, e.value); if (!fxArp && m.compatFlags.arp0Reset) fxRst = true; continue; }
          // 10xy: LFO enable x, speed y (genesis.cpp DIV_CMD_FM_LFO). 80xx: linear pan, on Genesis only full left (00) and right (FF) mute a side.
          if (e.type === 0x10 && kind === 'fm') { cmds.push(0xf6, 0x22, ((e.value & 7) | ((e.value >> 4) << 3)) & 0xff); continue; }
          // 19xx: attack rate xx of all operators (genesis.cpp DIV_CMD_FM_AR, value -1), RS kept. Travels in the voice like 16xy.
          if (e.type === 0x19 && kind === 'fm' && !op) {
            arOv = e.value & 31;
            if (kvsIns >= 0 && !isDac(ins)) for (let r = 0; r < 4; r++) opEd.push(cmds.length), cmds.push(0xed, 0x50 + 4 * r, (items[insRef(kind, kvsIns).ins][4 + r] & 0xc0) | arOv);
            continue;
          }
          // 56xx: decay rate of all operators, 57xx-5Axx: of operator 1-4 (genesis.cpp DIV_CMD_FM_DR, orderedOps), AM kept. In the voice like 19xx.
          // On an extended channel 3 operator these still write FM3's operator by number (genesisext.cpp DIV_CMD_FM_DR); ED from an op track targets FM3.
          if (e.type >= 0x56 && e.type <= 0x5a && kind === 'fm') {
            for (const r of e.type === 0x56 ? [0, 1, 2, 3] : [FM_ORDER[e.type - 0x57]]) {
              drOv[r] = e.value & 31;
              if (kvsIns >= 0 && !isDac(ins)) opEd.push(cmds.length), cmds.push(0xed, 0x60 + 4 * r, (items[insRef(kind, kvsIns).ins][8 + r] & 0x80) | drOv[r]);
            }
            continue;
          }
          // 12xx-15xx: operator TL xx (DIV_CMD_FM_TL); 16xy: operator x (1..4, else ignored) multiplier y (DIV_CMD_FM_MULT), DT kept.
          if (e.type >= 0x12 && e.type <= 0x16 && kind === 'fm') {
            const o = e.type === 0x16 ? (e.value >> 4) - 1 : e.type - 0x12;
            if (o < 0 || o > 3) continue;
            if (op) { lossy.add('12xx-16xy on an extended channel 3 operator'); continue; }
            const r = FM_ORDER[o], live = kvsIns >= 0 && !isDac(ins);
            if (e.type === 0x16) { mulOv[r] = e.value & 15; if (live) opEd.push(cmds.length), cmds.push(0xed, 0x30 + 4 * r, (items[insRef(kind, kvsIns).ins][r] & 0xf0) | mulOv[r]); }
            else { tlOv[r] = e.value & 127; if (live) cmds.push(...kvsCmd(outV, false, r)); }
            continue;
          }
          if (e.type === 0x80 && kind === 'fm' && op <= 1) { pan = e.value === 0 ? 0x80 : e.value === 0xff ? 0x40 : 0xc0; cmds.push(0xe9, pan); continue; }
          if (e.type === 0x08 && kind === 'fm') { const l = e.value >> 4, rr = e.value & 15; pan = l && rr ? 0xc0 : l ? 0x80 : rr ? 0x40 : 0xc0; cmds.push(0xe9, pan); continue; }
          // E5xx: Furnace linear pitch offset xx-80 in 1/128 semitone (playback.cpp); MDSDRV dtn is 1/256 semitone, signed byte.
          if (e.type === 0xe5) {
            const d = (e.value - 0x80) * 2;
            if (d < -128 || d > 127) lossy.add('E5xx beyond 1/2 semitone (clamped)');
            dtn = Math.max(-128, Math.min(127, d)); dtnOut = effDtn(); cmds.push(0xe6, dtnOut & 0xff); continue;
          }
          if (e.type === 0x20 && kind === 'noise') {
            noise = ((e.value >> 4) & 1) << 1 | (e.value & 1);
            if (!(noise & 2)) lossy.add('noise fixed-rate mode (20xy, x=0)');
            cmds.push(0xea, NOISE_EA[noise]); continue;
          }
          // EAxx legato: a note keys no new note-on and restarts no macro, only the pitch moves (playback.cpp DIV_CMD_LEGATO), as E0.
          if (e.type === 0xea) { legato = e.value; continue; }
          // 30xx: hard reset on every later key-on (genesis.cpp DIV_CMD_FM_HARD_RESET); not on extended channel 3, as Furnace (tick(): extMode skip).
          if (e.type === 0x30 && kind === 'fm') { hardRst = e.value > 0 && !op; continue; }
          // 0Axy slides 64/256 of a volume step per tick; FAxy is the same with four times the speed (playback.cpp case 0xfa).
          if (e.type === 0x0a || e.type === 0xfa) { const u = e.type === 0xfa ? 256 : 64; vspeed = !e.value ? 0 : e.value & 15 ? -(e.value & 15) * u : (e.value >> 4) * u; if (vspeed) trDepth = trRate = 0; continue; }
          // F3xx/F4xx: fine volume slide up/down, volSpeed = +-xx (64 times slower than 0Axy, playback.cpp case 0xf3/0xf4).
          if (e.type === 0xf3 || e.type === 0xf4) { vspeed = e.type === 0xf3 ? e.value : -e.value; if (vspeed) trDepth = trRate = 0; continue; }
          // 07xy: a start from depth 0 resets the phase, a nonzero depth stops the volume slide, depth 0 restores the volume.
          if (e.type === 0x07) {
            if (!trDepth) trPos = 0;
            trDepth = e.value & 15; trRate = e.value >> 4;
            if (trDepth) vspeed = 0;
            else if (outV !== vol && !(kind === 'fm' && macOn)) cmds.push(...volCmd(outV = vol));
            continue;
          }
          if (e.type === 0xec || e.type === 0xed || e.type === 0x0c) continue;
          // 17xx sets dacMode; the next note-on sets it again from the instrument, so only 1700 over a playing sample is heard (it stops).
          if (e.type === 0x17 && kind === 'fm') { if (fm6) dacMode = !!e.value; if (!e.value && pcmOn && sounding) dacOff = true; continue; }
          if (e.type === 0xe3 && !e.value) continue; // E3 00: Furnace's default vibrato direction (up and down), what vibratoEnvelope plays
          // Non-linear pitch: FM plays it per note in fnum units (fmVibMap), PSG in period units (psgVibMap).
          if ((e.type === 0x04 || e.type === 0xe4) && (kind === 'fm' || kind === 'psg')) {
            vSync(tick + delay);
            if (e.type === 0xe4) vFine = e.value; else { vDepth = e.value & 15; vRate = e.value >> 4; }
            vChanged = true; continue;
          }
          // E1xy/E2xy: shortcut for 03 (x*4) toward note +-y (playback.cpp 0xe1); y 0 or x 0 never moves the pitch.
          if ((e.type === 0xe1 || e.type === 0xe2) && (kind === 'psg' || kind === 'fm')) {
            // E1/E2 set portaNote/portaSpeed, the fields 01xx/02xx slide on, so they end a running 01xx/02xx (Solar_Man FM4 o3 r25).
            if (e.value & 15 && e.value >> 4) { shY = (e.type === 0xe1 ? 1 : -1) * (e.value & 15); shX = (e.value >> 4) * 4; if (prate) { prate = 0; pChanged = true; } if (nrate) { nrate = 0; nChanged = true; } }
            continue;
          }
          if (e.type === 0x03 && (kind === 'psg' || kind === 'fm')) { portaXx = e.value; if (!e.value) pXx = 0; if (prate) { prate = 0; pChanged = true; } if (nrate) { nrate = 0; nChanged = true; } continue; } // 03 00 only stops the porta
          // 01/02 (also 0100/0200 and an empty value) clear inPorta in every pitch mode (playback.cpp case 0x02): the next note keys on, no retarget.
          if (e.type === 0x01 || e.type === 0x02) pXx = 0;
          // Noise: a fixed-rate mode (20xy x=0) writes only note%12, so the slide is never heard (sms.cpp 324-338). A PSG3-rate mode
          // takes the period from chan[3].freq (sms.cpp 309-323), which MDSDRV's noise track runs through the PSG pitch path
          // (mdsdrv.68k mds_psgn_update: mds_pitch_update + mds_psg_set_pitch), so the PSG E8 slide applies in the tone region.
          // shortcut: the mode is the one before this row's note-on; upgrade if a song switches mode and slides on the same row.
          if ((e.type === 0x01 || e.type === 0x02) && kind === 'noise') {
            if (!(noise & 2)) continue;
            const k = nv > NO_NOTE && nv < 253 ? nv : curNv;
            if (e.value > 0 && k >= 0 && noiseKey(m, k) !== k && !m.compatFlags.linearPitch) { lossy.add(EASY_SLIDE); prate = nrate = 0; continue; }
          }
          if ((e.type === 0x01 || e.type === 0x02) && !m.compatFlags.linearPitch) {
            nrate = (e.type === 0x01 ? 1 : -1) * Math.max(0, e.value); nChanged = true; portaXx = 0; continue;
          }
          if ((e.type === 0x01 || e.type === 0x02) && m.compatFlags.linearPitch) {
            prate = (e.type === 0x01 ? 1 : -1) * e.value * pss; pChanged = true; portaXx = 0; sA = 0; pXx = 0; // 01xx/02xx end a 03xx (playback.cpp: inPorta false)
            if (m.compatFlags.limitSlides) lossy.add('01xx/02xx with limitSlides (slide range not limited)');
            if (!Number.isInteger(2 * e.value * pss * fpf)) lossy.add('01xx/02xx at a fractional sequence-tick-per-frame rate (rounded per frame)');
            continue;
          }
          if (e.type === 0xf0 && Math.max(1, e.value * 2 / 5) === hz) continue; // the start tick rate (or a repeat of it)
          // 90xx-92xx set offset bytes 0-2 and send SAMPLE_POS on this row; oldSampleOffset (pre-0.6.3 files): 9xxx = xxx * 256, 93-9F
          // too (playback.cpp 0x90). The row's NOTE_ON then starts there (genesis.cpp setPos), so the note picks a pre-offset sample.
          if (e.type >= 0x90 && e.type <= 0x9f) {
            if (m.compatFlags.oldSampleOffset) rowOff = (((e.type & 15) << 8) | e.value) * 256;
            else if (e.type < 0x93) rowOff = sOff = (sOff & ~(0xff << ((e.type - 0x90) * 8))) | (e.value << ((e.type - 0x90) * 8));
            continue;
          }
          lossy.add(`effect ${e.type.toString(16).padStart(2, '0').toUpperCase()}`);
        }
        // 0Cxx: Furnace re-keys the playing note (NOTE_ON null: macros restart, pitch kept) on row ticks 0, xx, 2xx..., this row only
        // (playback.cpp 1304, 2301). A note byte of the last note does the same in MDSDRV, but it also restarts an E8 envelope.
        const rtSp = fpt === 1 && !delay ? fxv(0x0c) : 0;
        if (fxv(0x0c) && !rtSp) lossy.add('0Cxx retrigger with EDxx or virtual tempo (dropped)');
        // The re-keyed E8 starts over: vibrato is restated at its running phase, an ended slide envelope goes back to the instrument's.
        const reKey = (t: number): number[] => {
          macT = pmF0 = fTick(t); macK = prK = -1; macOn = !!mac; keyOns.push({ tick: t, ch, note: retNv });
          if (vDepth) return vibCmd(t);
          if (!pegDirty) return [];
          if (prate || nrate || t < slideEnd) { lossy.add('0Cxx retrigger under a pitch slide envelope (the driver restarts it)'); return []; }
          pegDirty = false; return [0xe8, insRef(kind, ins).peg + 1];
        };
        const rt0 = rtSp > 0 && nv === NO_NOTE && !dacOff && sounding && retN >= 0;
        if (rt0) cmds.push(...reKey(tick));
        const vs = volStep();
        if (vs) cmds.push(...vs);
        const ms = macStep(tick + delay);
        if (ms) cmds.push(...ms);
        const ps = prStep(tick + delay);
        if (ps) cmds.push(...ps);
        // With a note, Furnace keys the note on (shorthandPorta skips the porta commit) and slides from it to note +-y; without one
        // it slides from the pitch playing to the current note +-y, as a 03xx slur. Both become a slide onto the target note.
        // shortcut: a note-less E1/E2 on a keyed-off channel (Furnace slides the release tail) is dropped.
        if (shY && !(kind === 'fm' && isDac(ins))) {
          if (nv > NO_NOTE && nv < 253) { shFrom = nv * 128; nv += shY; portaXx = shX; }
          else if (sounding && prevKey >= 0 && nv === NO_NOTE) { nv = prevKey + shY; portaXx = shX; }
        }
        // A sample instrument (DIV_INS_AMIGA = 4) on FM6 plays the DAC (genesis.cpp note-on): the note map (Furnace note = nv + 60)
        // picks sample and freq note, an unmapped note plays nothing. One F0 header per (sample, freq note) replaces drum mode.
        // DAC volume: driver PCM step (pcmDacAtt) times the residual baked per note-on volume (pcmRef) = dacVolTable[vol] >> 7.
        // shortcut: a volume change mid-note moves only the driver step (sample keeps its note-on residual, under 2 dB), and a DAC volume
        // macro is not applied; upgrade with a header per (sample, volume) at each change if a song needs it.
        const noteOn = nv > NO_NOTE && nv < 253;
        if (noteOn && kind === 'fm' && fm6 && !pcm2) {
          if (isDac(ins)) dacMode = true;
          else if (furnaceDac) { dacMode = false; furnaceDac = false; }
        }
        // compat DAC (0.6.8.3): sample 12*sampleBank+note%12 at its own rate, nothing when out of range; never an FM key-on.
        const compatDac = noteOn && kind === 'fm' && fm6 && !pcm2 && dacMode && !isDac(ins);
        const dac = (noteOn && isDac(ins)) || compatDac;
        let dacHdr = -1;
        // EAxx legato on a playing sample (genesis.cpp LEGATO): the same sample runs on at the new note's rate (note + sampleNoteDelta).
        // The new header starts at the source frame reached; the driver slur path (mds_pcm_key_on) restarts the Z80 there with no
        // volume reset. A 03xx slur slides the freq note per Furnace tick: baseFreq steps by xx in Hz (tuning * 2^((note - 57) / 12)), or
        // by xx * pitchSlideSpeed in 1/128 semitones under linear pitch; dacSlide restarts the Z80 at each tick's pitch (driver: F0 on a tie).
        const dacSlur = dac && dacH >= 0 && dac0.smp >= 0 && sounding && Number.isNaN(shFrom) && (legato > 0 || portaXx > 0);
        let slP: typeof dacSl;
        if (dacSlur) {
          // dac0.nv is the note whose pitch dac0 heads for: the slide target while one runs, else the pitch playing.
          const fnT = (dacSl ? dacSl.p[dacSl.p.length - 1] : dac0.fn) + nv - dac0.nv, lin = !!m.compatFlags.linearPitch;
          if (dac0.fn === fnT) dacHdr = dacH;
          else if (portaXx > 0) {
            // shortcut: the Hz path assumes 440 Hz tuning (non-440 is flagged lossy above); the scale constant only sets the step size.
            const hz = (fn: number) => 440 * 2 ** ((fn - 117) / 12);
            const p = lin ? portaTicks(dac0.fn * 128, fnT * 128, portaXx * pss, false).map((v) => v / 128) : portaTicks(hz(dac0.fn), hz(fnT), portaXx, false).map((v) => 117 + 12 * Math.log2(v / 440));
            slP = { p, f0: fTick(tick + delay) };
            dacHdr = dacAt(tick, p[Math.min(p.length - 1, 1)]);
            dacNext.nv = nv;
          } else { dacHdr = dacAt(tick, fnT); dacNext.nv = nv; }
        } else if (compatDac) {
          // The rate is the sample's own `rate` (dacRate = sample->rate), expressed as the freq note that steps it at that rate.
          // shortcut: sampleBank (EBxx) taken as 0 (no song in the corpus sets it); upgrade with per-song EB tracking if one does.
          const smp = ((nv + 60) % 12 + 12) % 12, sm = m.samples[smp];
          if (smp < m.samples.length && sm.length > 0) {
            dacNext = { smp, fn: 108 + 12 * Math.log2(Math.max(1, sm.compatRate) / (sm.c4Rate || 8363)), off: Math.max(0, rowOff), v: dacVol(vol), nv };
            dacHdr = pcmRef(smp, dacNext.fn, dacNext.v, dacNext.off);
          }
          if (cell?.effects?.some((e) => e.type === 0xeb)) lossy.add('FM6 compat DAC sample bank EBxx (bank 0 played)');
        } else if (dac) {
          furnaceDac = true;
          const a = m.instruments[ins].amiga, fn = Math.max(0, Math.min(179, nv + 60));
          // No SM feature in the file means the DivInstrumentAmiga defaults (instrument.h: initSample 0, no note map).
          const smp = a?.useNoteMap ? a.noteMap?.[fn]?.map ?? -1 : a?.initSample ?? 0;
          if (smp >= 0 && smp < m.samples.length && m.samples[smp].length > 0) {
            dacNext = { smp, fn: a?.useNoteMap ? a.noteMap?.[fn]?.freq ?? fn : fn, off: Math.max(0, rowOff), v: dacVol(vol), nv };
            dacHdr = pcmRef(smp, dacNext.fn, dacNext.v, dacNext.off);
          }
        }
        const isNote = nv > NO_NOTE && nv < 253 && (!dac || dacHdr >= 0), isOff = (dac && dacHdr < 0) || nv >= 253 || (dacOff && !isNote);
        // 00xy over this row's Furnace ticks: a NOTE_ON plays the base note, then the arp step of the same tick runs (playback.cpp).
        if (isNote) { fxO = 0; if (m.compatFlags.resetArpPhaseOnNewNote) fxSt = 255; }
        if (fxRst) { fxO = 0; fxRst = false; }
        if (m.compatFlags.rowResetsArpPos) fxSt = 255;
        fxRow = [];
        // Furnace adds a relative arp macro to the note 00xy has set (genesis.cpp LEGATO sets note, calcFreq adds arpOff; the old arp
        // strategy re-adds the macro on each macro tick, so speed 1 there), but `16 tt` replaces E4: a one-shot table ending on 0 gets
        // the row's 00xy offsets baked into a per-note copy (fxTab), and E4 carries 00xy after it ends.
        const amF = insRef(kind, ins).mtab >= 0 ? macro(m.instruments[ins], MACRO_ARP, m.version) : undefined;
        const fxTab = !!amF && !amF.delay && !(amF.loop >= 0 && amF.loop < amF.length && amF.loop !== 255) && !amF.data.slice(0, amF.length).some(arpIsFixed)
          && ((amF.data[amF.length - 1] << 2) >> 2) === 0 && (amF.speed <= 1 || (!!m.compatFlags.linearPitch && !m.compatFlags.oldArpStrategy));
        if (fxArp && (dac || pcmOn || delay || (insRef(kind, ins).mtab >= 0 && !fxTab))) lossy.add(dac || pcmOn ? '00xy on a sample' : delay ? '00xy with EDxx delay' : '00xy on an instrument arp macro (the table transpose replaces it)');
        else if (fxArp || fxO) {
          // Furnace steps the arp only while portaSpeed < 1 (playback.cpp nextTick, after the porta step of the same tick). A linear
          // 01xx/02xx keeps portaSpeed until its Furnace target (note 119 / -60) is reached with targetResetsSlides: per Furnace tick j
          // of the row the offset is p0 + prate * j. shortcut: a 03xx porta or non-linear 01xx/02xx holds the arp for the whole row;
          // upgrade with a per-tick porta model if a song arps into one.
          // A 03xx from an earlier row (pXx) holds only while its slide is in flight: on reaching the target Furnace sets portaSpeed 0
          // (targetResetsSlides), and a note row after that is a plain NOTE_ON (SpareHalloween2 FM5 o50 r0). fly(f): offset left after tick f.
          const fly = (f: number) => !!pXx && sounding && (m.compatFlags.linearPitch ? (slideOff(f) || flyOff(f)) !== 0 : f - nlF0 < nlPath.length - 1);
          const porta = !!(nrate || portaXx || (isNote && fly(fTick(tick) - 1))), nv0 = isNote ? nv : curNv, p0 = isNote ? 0 : poff;
          const pL = (prate > 0 ? 119 - nv0 : -(nv0 + 60)) * 128;
          const held = (j: number) => porta || (!isNote && fly(fTick(tick) + j - 1)) || (!!prate &&(nv0 < 0 || !m.compatFlags.targetResetsSlides || (prate > 0 ? p0 + prate * j < pL : p0 + prate * j > pL)));
          if (fxArp && porta) lossy.add('00xy under a 03xx porta or non-linear 01xx/02xx (held for the row)');
          fxF0 = fTick(tick);
          let fxLeg = -1;
          for (let f = fxF0; f < fTick(tick + c.ticks[i]); f++) {
            if (fxArp && !fxYield && !held(f - fxF0 + 1)) { if (--fxTk < 1) { fxTk = fxSp; fxSt = fxSt >= 2 ? 0 : fxSt + 1; fxO = [0, fxArp >> 4, fxArp & 15][fxSt]; if (fxLeg < 0) fxLeg = f; } }
            else fxYield = false;
            fxRow.push(fxO);
          }
          // Each arp step is a LEGATO, which sets baseFreq from the note (genesis.cpp), so the offset a 01xx/02xx left (after 0100/0200
          // or on reaching its target) is gone from the first step on (SpareHalloween2 FM1 o46 r8: 0100 under 00 37).
          if (fxLeg >= 0 && !isNote && (poff || prate)) {
            if (fxLeg === fxF0 && !prate) { poff = 0; pDrop = true; }
            else lossy.add('00xy step after a 01xx/02xx mid-row (slide offset kept to the row end)');
          }
        }
        // shortcut: a 90xx without a sample note (Furnace jumps the playing sample and the next note keeps setPos) is dropped; upgrade with a header at the jump.
        if (rowOff >= 0 && !dac) lossy.add('90xx-92xx sample offset without a sample note (ignored)');
        if (pcmOn && !isNote && cell && cell.volume >= 0 && isDac(ins) && !m.compatFlags.noOPN2Vol) lossy.add('FM6 DAC volume change mid-note (driver 2 dB step only)');
        const dacHold = dacSlur && dacHdr === dacH; // the playing sample runs on: same header, same start tick
        if ((isNote && !dacHold) || isOff) dacEnd();
        if (dac && isNote && !dacHold) { dacH = dacHdr; dacT = tick; dac0 = dacNext; }
        if (isNote || isOff) dacSl = slP;
        if (dac && isNote) { curIns = compatDac ? -1 : ins; drvVoice = -1; pcmOn = true; if (dacHdr !== curPcm) { curPcm = dacHdr; cmds.unshift(0xf0, dacHdr); } }
        else if (isNote) { pcmOn = false; curPcm = -1; }
        if (!isNote && sounding) {
          if (pChanged || pDrop || (vChanged && rOn !== (vDepth > 0 && (prate !== 0 || poff !== 0)))) setRamp(tick + delay, poff);
          if (vChanged) setPm();
        }
        const rowPoff = poff; // 01xx/02xx offset reached so far: a slide from the playing pitch starts there (baseFreq holds it)
        if (isNote) { poff = 0; curNv = nv; }
        // 03xx without a note slides to the note already playing, so it ends on its first tick and targetResetsSlides drops it
        // (playback.cpp NOTE_PORTA == 2): the next note keys on. shortcut: a 03xx row that retunes a slide still in flight is not kept.
        else if (portaXx && m.compatFlags.targetResetsSlides) portaXx = 0;
        else if (pChanged && sounding && (prate || poff) && !rOn) cmds.push(...pslideCmd());
        else if (pDrop && sounding && !rOn) { cmds.push(0xe8, insRef(kind, ins).peg + 1); pInit = false; pegDirty = true; }
        // 01xx/02xx on a held note slides on from the pitch it has now; 0100/0200 holds that pitch.
        if (!isNote && nChanged && sounding && curNv >= 0 && (nrate || npPath.length)) cmds.push(...nslideCmd(npNow(fTick(tick + delay)), fTick(tick + delay)));
        const lfRow = !isNote && legFire(tick + delay);
        if (!isNote && (sounding || lfRow) && (sA || trsOut !== kb + lg || rOn || pm || rEnd || fxRow.length)) cmds.push(...slideCmd(tick + delay));
        // 04xy without a note retunes the vibrato whatever the key state, also before the first note: Furnace runs vibrato per tick on
        // every channel, and a loop back into this chunk replays it on a release tail (FM4 newer_song_lol o2 r2, 10.83 s and 96.0 s).
        if (!isNote && vChanged) { cmds.push(...(vDepth ? vibCmd(tick + delay) : sounding && (prate || poff) ? pslideCmd() : [0xe8, insRef(kind, ins).peg + 1])); pegDirty = true; }
        const hitPh = isNote && kind !== 'fm' && fpt === 1 ? phaseOf(tick + delay) : undefined;
        if (isNote && !dac && (ins !== curIns || (hitPh && insRef(kind, ins, hitPh).ins !== insRef(kind, ins, envPh).ins))) {
          // The E1 voice carries the 19xx/16xy overrides and loads $30-$9C later in the frame (nf_ins), over these ED writes:
          // each one is a ~40 us driver write that only delays the key-ons after it (MD-PROF).
          for (const k of opEd.reverse()) cmds.splice(k, 3);
          curIns = ins; envPh = hitPh; cmds.unshift(...insCmd());
        }
        // A carried ECxx timer ending on this row's tick fires after the row runs (playback.cpp ticks cut after nextRow), so it keys off this row's note too.
        if (!isNote && !isOff) cmds.push(...dacSlide(tick + delay));
        const rowCut = cutHere(delay), cutRow = rowCut && !isNote;
        if (rowCut && isNote) lossy.add('ECxx timer ending on a note row (Furnace keys the note off at once)');
        // Furnace's note-off / ECxx silences a PSG note at once (sms.cpp NOTE_OFF), a release (=== / REL) only releases its macros: an
        // envelope with a release section needs E1 (envelope stopped, mds cmd_ins_psg_env) before a hard key-off.
        if ((cutRow || (isOff && nv === 253)) && sounding && kind !== 'fm' && psgEnv >= 0 && psgEnvReleases(items[psgEnv])) cmds.push(0xe1, psgEnv);
        if (cutRow) sounding = false;
        if (isNote || isOff || cutRow || cmds.length || i === 0 || rt0) {
          const prev = tok.length ? { t: tok.pop()!, emit } : carry;
          if (carry && prev !== carry) carry.emit(carry.t);
          carry = undefined;
          if (!isNote && prev) prev.emit(prev.t);
          if (isNote) {
            // 03xx: slur into the note (no key-off, envelope keeps running) and slide from the previous key; E7 00 turns it off again.
            // 03xx on a keyed-off channel is a plain note-on in Furnace (playback.cpp keeps doNote, NOTE_ON sets baseFreq to the target): no slide, PSG too.
            // Pitch reached at the end of the previous Furnace tick: this tick's porta step runs after the row (playback.cpp nextTick).
            const fNow = fTick(tick + delay);
            // Non-linear: still in flight after the previous tick (target not reached), and Furnace steps it again on this tick before writing.
            const nlOn = !m.compatFlags.linearPitch && pXx > 0 && sounding && Number.isNaN(shFrom) && fNow - 1 - nlF0 < nlPath.length - 1;
            const npOn = sounding && npPath.length > 0; // a 03xx starts from where a 01xx/02xx took the note
            const from = !Number.isNaN(shFrom) ? shFrom : nlOn ? Math.round(nlPath[Math.max(0, fNow - nlF0)] * 128) : npOn ? Math.round(npNow(fNow) * 128) : prevKey * 128 + slideOff(fNow - 1) + flyOff(fNow - 1) + rowPoff;
            // A retarget (no 03 on the row) still commits the note (doNote stays true), so it resets the vibrato phase (playback.cpp commit note on).
            const retarget = !portaXx && pXx > 0 && sounding && from !== prevKey * 128 && (m.compatFlags.linearPitch || nlOn); // the slide still in flight = Furnace inPorta still set
            if (retarget) portaXx = pXx;
            // 03xx on a keyed-on channel is no note-on (playback.cpp: doNote=false), so the vibrato phase is not reset.
            // A new instrument during a slide sends NOTE_ON(null) (playback.cpp newInsTriggersInPorta): key-on, the slide runs on.
            const portaSlur = portaXx > 0 && sounding && Number.isNaN(shFrom) && !(insNew && m.compatFlags.newInsTriggersInPorta);
            const slur = portaSlur || (legato > 0 && sounding && Number.isNaN(shFrom) && kind !== 'noise');
            if (legato > 0 && sounding && kind === 'noise') lossy.add('EAxx legato on the noise channel (keyed on)');
            if (!slur) {
              // Note-on: macroInit restarts the volume / noise macro; without one Furnace sets outVol = vol (genesis.cpp NOTE_ON).
              mac = kind === 'fm' ? (fm6 && m.instruments[ins]?.type === 4 ? undefined : macro(m.instruments[ins], MACRO_VOL, m.version)) : kind === 'noise' ? macro(m.instruments[ins], MACRO_DUTY, m.version) : undefined;
              macT = fTick(tick + delay); macK = -1; macOn = !!mac;
              const pr = kind === 'fm' && !isDac(ins) ? macro(m.instruments[ins], MACRO_PHASE_RESET, m.version) : undefined;
              prM = pr && !op ? pr : undefined; prK = -1;
              if (pr && op && pr.data.slice(0, pr.length).includes(1)) lossy.add('FM phase-reset macro on an extended channel 3 operator (no re-key)');
              if (mac && mac.release >= 0 && mac.release < mac.length) lossy.add(`${kind === 'fm' ? 'FM volume' : 'noise duty'} macro release point (ignored)`);
              if (!mac && kind === 'fm' && outV !== vol) cmds.push(...volCmd(outV = vol));
              const ms0 = macStep(tick + delay);
              if (ms0) cmds.push(...ms0);
            }
            let n = kind === 'fm' ? nv : kind === 'noise' && noise & 2 ? noiseKey(m, nv) : nv;
            if (kind === 'noise' && n !== nv && nrate) { lossy.add(EASY_SLIDE); nrate = 0; }
            // Keys above the note-byte range go through track transpose (E4). shortcut: trs state is linear, not re-set at the loop point.
            if (kind === 'noise' && !(n - trs >= 0 && n - trs <= MAX_NOTE)) { trs = n > MAX_NOTE ? n - MAX_NOTE : 0; cmds.push(0xe4, trs); }
            n -= trs;
            // FM keys past the note-byte range ride on E4 as kb, as Furnace CONVERT_FNUM_BLOCK: above A-7 (to B-9) the driver holds
            // block 7 and doubles the F-number per octave, clamped to 2047; below C-0 (to C-5 down) it holds block 0 and halves it.
            // slideCmd adds kb to every E4 it writes.
            if (kind === 'fm') {
              kb = n < 0 ? Math.max(-60, n) : Math.max(0, Math.min(119, n) - MAX_NOTE); n -= kb;
              // A keyed note gets its own kb table below (ownKb), or rides kb on E4 without a table; only a slur keeps the running one.
              if (kb && slur && insRef(kind, ins).mtab >= 0 && !hasFixedArp(ins)) lossy.add('FM note outside C-0..A-7 under an arp macro (the table transpose replaces the key offset)');
              if (ci === loopChunk && i === firstNote) trsOut = NaN; // the loop pass enters with the song-end E4
            }
            if (n < 0 || n > MAX_NOTE) { lossy.add(`${kind.toUpperCase()} note out of range (clamped)`); n = Math.max(0, Math.min(MAX_NOTE, n)); }
            curKey = n + trs + kb;
            // Easy noise steps the PSG3 period linearly per semitone, so an arp step is a noiseKey per (note + step), not a
            // tone-table transpose. The table's `16 tt` writes t_trs (the E4 transpose), so tt is absolute and trs is unknown after.
            // A fixed arp step pins a Furnace note: per note-on, `16 tt` = the fixed key minus the note byte (FM: the kb offset is
            // lost under any arp table, see above). Under a slur the running table keeps the old note's transpose.
            const easyNoise = kind === 'noise' && !!(noise & 2), am = macro(m.instruments[ins], MACRO_ARP, m.version), fixedArp = hasFixedArp(ins);
            // A relative arp table's `16 tt` replaces kb too, so an FM note outside C-0..A-7 gets the table with kb added to every step.
            // 00xy on a one-shot arp (fxTab): the copy also carries the row's 00xy offset per Furnace tick; E4 waits until it ends (fxTabEnd).
            const fxL = am ? am.length * Math.max(1, am.speed) : 0, fxOwn = fxTab && !slur && fxRow.slice(0, fxL).some(Boolean);
            if (fxOwn && fxL > fxRow.length) lossy.add('00xy on an instrument arp macro longer than the row (the row\'s last offset held)');
            if (!slur) fxTabEnd = fxOwn ? fxF0 + fxL : -1;
            const ownKb = ((kind === 'fm' && kb !== 0) || fxOwn) && !slur && !fixedArp && !!am;
            if (kbArp && !ownKb && !slur && insRef(kind, ins).mtab >= 0) cmds.push(0xeb, insRef(kind, ins).mtab + 1);
            if (!slur) kbArp = ownKb && insRef(kind, ins).mtab >= 0;
            if (am && (easyNoise || fixedArp || ownKb) && insRef(kind, ins).mtab >= 0) {
              const nb = n, key = (f: number) => (easyNoise ? noiseKey(m, f) : f) - nb;
              if (slur && fixedArp) lossy.add('fixed arpeggio macro under a legato or 03xx note (keeps the previous note\'s table)');
              // Relative steps keep the FM key offset kb here (the table is this note's own).
              const sp = Math.max(1, am.speed), amX: FurnaceMacro = fxOwn ? { ...am, speed: 1, length: fxL, data: Array.from({ length: fxL }, (_, j) => ((am.data[Math.floor(j / sp)] << 2) >> 2) + fxArpAt(fxF0 + j)) } : am;
              const t = slur && fixedArp ? undefined : arpTable(amX, lossy, (v) => (easyNoise ? key(nv + v) : v + kb), 1 / fpt, key);
              if (t) { const k = t.join(','); if (!noiseArps.has(k)) noiseArps.set(k, tbItem(t)); cmds.push(0xeb, noiseArps.get(k)! + 1); if (kind === 'noise') trs = NaN; baked = false; }
              arpBase = nb;
            }
            if (kind === 'psg' && effDtn() !== dtnOut) { dtnOut = effDtn(); cmds.push(0xe6, dtnOut & 0xff); }
            const slide = (kind === 'psg' || kind === 'fm') && (Number.isNaN(shFrom) ? sounding && prevKey >= 0 : true) && portaXx > 0 && from !== nv * 128;
            // E0 slurs every such note, also a PSG 03xx onto the note already reached (no slide): a key-on would restart the macros.
            // A slurred sample note holds the sample and its rate (mds_pcm_key_on: no key-off, no header or pitch write); the driver
            // clears nf_slur there too (DEViLBOX patch, third-party/mdsdrv/UPSTREAM_COMMIT), so E0 no longer sticks (Plok_Beach o1 r0).
            if (slur && dac && nv !== prevKey && dacHold) lossy.add('03xx or EAxx pitch change on a sample (held)');
            if ((kind === 'fm' || kind === 'psg') && slur) cmds.push(0xe0);
            const fresh = !m.compatFlags.continuousVibrato && !portaSlur;
            if (!m.compatFlags.continuousVibrato && (!portaSlur || retarget)) { vPos = 0; vAt = tick + delay; }
            if (vDepth) { vSync(tick + delay); eT = tick + delay; eP = vPos; } // the note byte restarts E8 (slide steps below score on it)
            if (!slur) pmF0 = fTick(tick + delay); // a slurred note keeps its macros running (no NOTE_ON)
            setRamp(tick + delay, 0); setPm();
            sA = 0; fA = 0; pXx = slide ? portaXx : 0; nlPath = []; npPath = [];
            if (slide && vDepth && m.compatFlags.linearPitch) {
              sA = from - nv * 128; sStep = portaXx * pss; sF0 = fTick(tick + delay);
              const bt = arpBake(tick + delay);
              if (bt !== undefined) { cmds.push(0xeb, bt + 1); baked = true; }
            } else if (slide) {
              const lin = !!m.compatFlags.linearPitch;
              if (lin) { fA = from - nv * 128; fF0 = fNow; }
              if (!lin) { nlPath = portaPath(nlOn || npOn || !Number.isNaN(shFrom) ? from / 128 : prevKey, nv, portaXx, kind === 'fm'); nlF0 = fNow; }
              const env = portaEnvelope(lin || nlOn || npOn || !Number.isNaN(shFrom) ? from / 128 : prevKey, nv, portaXx, kind === 'fm', m.compatFlags.linearPitch ? portaXx * (Number(m.compatFlags.pitchSlideSpeed) || 1) : 0, fpf, kind === 'psg' ? curKey * 256 + dtnOut : undefined);
              cmds.push(0xe8, slideItem(env) + 1); slideEnd = tick + Math.round((env[env.length - 1] + 1) * (tempo + 1) / 128);
            }
            // The envelope holds at this note's end key: a note with another end key needs its own (Puyopuyo FM6 4.21 s: a 21 Hz kick ran the
            // envelope of the 73 Hz note before it past key 0 and the driver wrapped to 25.7, 32.2 Hz).
            else if (prate) { if (!rOn && (pChanged || pInit || !pegDirty || pLimit() !== pLimWas)) cmds.push(...pslideCmd()); }
            else if (nrate) cmds.push(...nslideCmd(nv, fNow));
            else if (pegDirty) cmds.push(0xe8, insRef(kind, ins).peg + 1);
            lg = 0; legFire(tick + delay); // a note sets the key; an E8xy/E9xy due on this tick moves it after (nextRow before nextTick)
            if (trsOut !== kb + lg || sA || rOn || pm || rEnd || fxRow.length || (kind === 'fm' && dtnOut !== effDtn())) cmds.push(...slideCmd(tick + delay));
            pegDirty = slide || prate !== 0 || nrate !== 0; portaXx = 0;
            if (!slur) { arpT0 = tick + delay; if (baked && insRef(kind, ins).mtab >= 0) cmds.push(0xeb, insRef(kind, ins).mtab + 1); baked = false; }
            if (vDepth) {
              // A PSG 03xx without linear pitch keeps its slide (a jump to the target is the larger error); FM keeps the vibrato as before.
              const keepSlide = slide && !m.compatFlags.linearPitch && kind === 'psg';
              if (keepSlide) lossy.add('04xy on a PSG 03xx slide without linear pitch (no vibrato on that note)');
              else if (slide && !m.compatFlags.linearPitch) lossy.add('04xy with a pitch slide or pitch macro (vibrato replaces it)'); // a linear 03xx rides in sA
              if (!keepSlide) { cmds.push(...vibCmd(tick + delay, fresh)); pegDirty = true; }
            }
            prevKey = kind === 'psg' || kind === 'fm' ? nv + lg : -1;
            // 30xx (genesis.cpp tick()): Furnace keys off, writes SL_RR 0x0F to all four operators, waits hardResetCycles (~2.4 ms), keys on and
            // rewrites the instrument SL_RR. MDSDRV keys off and on in one update, so the RR 15 release gets the tick before the note.
            if (hardRst && !slur && !dac && prev) {
              const ed = (v: (r: number) => number) => [0, 1, 2, 3].flatMap((r) => [0xed, 0x80 + 4 * r, v(r)]);
              lossy.add('effect 30 (FM hard reset: released one tick before the note, Furnace 2.4 ms)');
              if (prev.t.cmd === 'rest' && prev.t.t === 1) prev.t.pre.push(...ed(() => 0x0f));
              else if (prev.t.t > 1) { prev.t.t -= 1; prev.emit(prev.t); prev.t = { cmd: 'rest', n: 0, t: 1, pre: ed(() => 0x0f) }; }
              else lossy.add('effect 30 after a one-tick note (no tick to release in)');
              cmds.push(...ed((r) => items[insRef(kind, ins).ins][16 + r]));
            }
            if (prev) prev.emit(prev.t);
            tok.push({ cmd: 'note', n, t: 0, pre: cmds }); sounding = true; any = true; retN = n; retNv = nv;
            keyOns.push({ tick: tick + delay, ch, note: nv });
          } else if (isOff) { tok.push({ cmd: 'rest', n: 0, t: 0, pre: cmds }); if (sounding) sTail = Infinity; sounding = false; }
          else { tok.push({ cmd: rt0 && sounding ? 'note' : sounding ? 'tie' : 'rest', n: retN, t: 0, pre: cmds }); if (i === 0) tieStart = sounding; }
        }
        tok[tok.length - 1].t += 1;
        for (let k = delay + 1; k < c.ticks[i]; k++) {
          if (rtSp && k % rtSp === 0 && sounding && retN >= 0 && tick + k !== pendCut) {
            const env = reKey(tick + k), pre = [...(tickPre(tick + k) ?? []), ...env];
            if (tok.length) emit(tok.pop()!);
            tok.push({ cmd: 'note', n: retN, t: 1, pre });
          } else addTick(tickPre(tick + k), cutHere(k));
        }
        if (prate && curNv >= 0) {
          const lim = pLimit();
          poff += prate * c.ticks[i] * fpt;
          if (prate > 0 ? poff >= lim : poff <= lim) {
            // Down: the driver's key 0 is Furnace note 60 (C-0, ~16 Hz), Furnace goes on to note 0 (~0.5 Hz): both inaudible, so only an up slide is lossy.
            // FM: from key 105 (A-8) up block 7 F-number is clamped to 2047 in Furnace and the driver alike, so an end key there sounds the same.
            if (prate > 0 && lim !== (119 - curNv) * 128 && !(kind === 'fm' && curNv + lim / 128 >= FM_TOP_AUDIBLE)) lossy.add('01xx/02xx past the driver top key (held at the end key)');
            // Only Furnace's own target ends the slide: held at a driver end key it runs on, so the next note slides again (Puyopuyo FM6
            // 4.32 s: 02 20 on a 21 Hz kick hit key 0 and every later note played a semitone sharp).
            poff = lim; if (m.compatFlags.targetResetsSlides && lim === (prate > 0 ? 119 - curNv : -(curNv + 60)) * 128) prate = 0;
          }
        }
        tick += c.ticks[i];
        if (carry) { carry.emit(carry.t); carry = undefined; }
      });
      if (carry) carry.emit(carry.t);
      carry = tok.length ? { t: tok.pop()!, emit } : undefined;
      lastIns = curIns;
      if (wrapPass) wrap = bytes;
      else out.push({ bytes, tieStart, head: ci === loopChunk ? (faAt >= 0 ? faAt : bytes.length) : headLen });
    }
    if (carry) { carry.emit(carry.t); carry = undefined; }
    dacEnd(); // shortcut: the last note is unrolled to the song end, not on through a loop wrap; upgrade if a pad rings across the wrap
    if (any) tracks.push({ ch, op, chunks: out, wrap });
  }
  pcmBuild();

  if (tracks.some((t) => t.op > 1) && !tracks.some((t) => t.op === 1)) lossy.add('extended channel 3: OP1 never plays, so no FM3 voice is loaded');

  // 4. Subroutines: repeated chunk bytes, only where neither this chunk nor the next starts with a tie
  //    (the driver looks ahead for 81 to skip the key-off; a call or return hides it).
  const uses = new Map<string, number>();
  const key = (b: number[]) => b.join(',');
  for (const t of tracks) for (const c of t.chunks) uses.set(key(c.bytes), (uses.get(key(c.bytes)) ?? 0) + 1);
  const subs = new Map<string, number>();
  const streams = tracks.map((t) => {
    const b: number[] = t.op ? [0xec, 0x80 | (0xf & ~(1 << (t.op - 1)))] : [];
    if (t === tracks[0] && songLfo) b.push(0xf6, 0x22, 0x08);
    t.chunks.forEach((c, i) => {
      // FA at the loop chunk's first note (c.head): the loop pass enters with the song-end state (t.wrap), not the first pass's.
      if (i === loopChunk) { b.push(...c.bytes.slice(0, c.head), 0xfa, ...c.bytes.slice(c.head)); return; }
      const k = key(c.bytes);
      const nextTie = t.chunks[(i + 1) % t.chunks.length]?.tieStart ?? false;
      if (c.bytes.length > 2 && (uses.get(k) ?? 0) > 1 && !c.tieStart && !nextTie && items.length < 255) {
        if (!subs.has(k)) subs.set(k, tbItem([...c.bytes, 0xff]));
        b.push(0xfe, subs.get(k)!);
      } else b.push(...c.bytes);
    });
    // shortcut: a loop chunk that starts with a tie loses its legato at the wrap; Furnace songs rarely do this.
    b.push(...(loopChunk >= 0 ? [...t.wrap, 0xfb, 0x00] : []), 0xff);
    return b;
  });
  streams.push([...span(0, nIntro), ...(loopChunk >= 0 ? [0xfa, ...span(nIntro, K * nBody), 0xfb, 0x00] : []), 0xff]);
  const chanIds = [...tracks.map((t) => ids[t.ch]), 0x0f];

  const sharedLayout = (): number[] | null => {
  if (items.length > 256) return null;
    // 5. Shared layout (null when it does not fit). sdtop-relative items (FM voices, PSG and pitch envelopes, PCM headers) are read through movea.w / lea d.w, so they must
    //    sit below sdtop+32 KiB (mdsdrv.68k "instrument data must fit within 32k of w_sdtop"); extended pitch envelopes go first, since
    //    their pointer has 15 bits and the node index is added before the signed lea. `pat` subroutines, macro tables and the streams
    //    are read as 0(tbase,pos.w): they share the signed 32 KiB window on each side of tbase, after the sdtop items.
    const sd: number[] = [0, 0, 0, 0, 0, 0, 0, 0, 0, 0]; // two dc.l + pcm_tab dc.w 0
    const even = () => { if (sd.length & 1) sd.push(0); };
    const itemOff: number[] = [];
    const put = (i: number) => { even(); itemOff[i] = sd.length; sd.push(...items[i]); };
    const sdItems = [...items.keys()].filter((i) => !tbaseRel.has(i));
    sdItems.filter((i) => extRel.has(i)).forEach(put);
    if (sdItems.some((i) => extRel.has(i) && itemOff[i] + items[i].length > 0x8000)) throw new Error('MDSDRV extended pitch envelopes beyond 32 KiB of song data');
    sdItems.filter((i) => !extRel.has(i)).forEach(put);
    if (sdItems.some((i) => itemOff[i] >= 0x8000)) throw new Error('MDSDRV instrument and envelope data beyond 32 KiB of song data');
    even();
    const bgm = sd.length;
    sd.push(0, 0, 0, streams.length);
    const trackHdr = sd.length;
    streams.forEach(() => sd.push(0, 0, 0, 0));
    [...items.keys()].filter((i) => tbaseRel.has(i)).forEach(put);
    // Streams that do not fit after the tbase table go in front of it.
    const place = (st: number[], i: number) => { sd.splice(trackHdr + i * 4, 4, chanIds[i], 0, ...be16(sd.length - tbase)); sd.push(...st); };
    let after = items.length * 2 + streams.reduce((n, st) => n + st.length, 0), nBefore = 0, tbase: number;
    while (after > 0x7fff && nBefore < streams.length) after -= streams[nBefore++].length;
    const preLen = sd.length + streams.slice(0, nBefore).reduce((n, st) => n + st.length, 0);
    tbase = preLen + (preLen & 1); // the table is read with move.w
    streams.slice(0, nBefore).forEach(place);
    even();
    if (sd.length !== tbase) throw new Error('MDSDRV layout: stream placement out of step');
    if (after > 0x7fff || bgm - tbase < -0x8000) return null;
    itemOff.forEach((a, i) => sd.push(...be16(tbaseRel.has(i) ? a - tbase : extRel.has(i) ? a | 0x8000 : a)));
    streams.slice(nBefore).forEach((st, k) => place(st, nBefore + k));
    even();
    sd.splice(0, 4, 0, 0, 0, 8);       // pcm_tab-sdtop
    sd.splice(4, 4, 0, 0, ...be16(bgm));
    sd.splice(bgm, 2, ...be16(tbase - bgm));
    return sd;
  };

  // 6. Far layout, when the shared one does not fit: every track starts with DEViLBOX `far` (F3 dd.l pp.w, mdsdrv.68k @cmd_far),
  //    which moves the track base to its own song table copy with local item numbers. A song is then bound to 256 items and one
  //    signed 32 KiB window per track (subroutines and macro tables before the table, the stream after it), not in total.
  const farLayout = (): number[] => {
    const sd: number[] = [0, 0, 0, 0, 0, 0, 0, 0, 0, 0];
    const even = () => { if (sd.length & 1) sd.push(0); };
    const sdOff: number[] = [];
    const put = (i: number) => { even(); sdOff[i] = sd.length; sd.push(...items[i]); };
    const sdItems = [...items.keys()].filter((i) => !tbaseRel.has(i));
    sdItems.filter((i) => extRel.has(i)).forEach(put);
    if (sdItems.some((i) => extRel.has(i) && sdOff[i] + items[i].length > 0x8000)) throw new Error('MDSDRV extended pitch envelopes beyond 32 KiB of song data');
    sdItems.filter((i) => !extRel.has(i)).forEach(put);
    if (sdItems.some((i) => sdOff[i] >= 0x8000)) throw new Error('MDSDRV instrument and envelope data beyond 32 KiB of song data');
    even();
    const bgm = sd.length;
    sd.push(0, 0, 0, streams.length);
    const trackHdr = sd.length;
    streams.forEach(() => sd.push(0, 0, 0, 0));
    even();
    const tbase = sd.length;
    sd.push(...be16(tbaseRel.has(0) ? 0 : sdOff[0] ?? 0)); // entry 0: the FM voice the driver loads at track init
    const stubs = streams.map((_, i) => { const at = sd.length; sd.splice(trackHdr + i * 4, 4, chanIds[i], 0, ...be16(at - tbase)); sd.push(0xf3, 0, 0, 0, 0, 0, 0); return at; });
    // Bytes per command e0..ff (mdsdrv.68k @cmd_length_table; fe pat reads 2, ff 1, f3 far 7).
    const LEN = [1, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 3, 3, 3, 2, 2, 2, 7, 1, 3, 3, 1, 2, 2, 1, 2, 2, 3, 2, 1];
    const subItems = new Set(subs.values());
    streams.forEach((stream, i) => {
      const local: number[] = [], loc = new Map<number, number>();
      const id = (g: number) => { if (!loc.has(g)) { loc.set(g, local.length); local.push(g); } return loc.get(g)!; };
      if (!tbaseRel.has(0)) id(0);
      // E1 ins, F0 pcm and FE pat carry the item number; E8 peg and EB mtab carry it plus one (0 = off).
      const remap = (b: number[]) => {
        const o = b.slice();
        for (let q = 0; q < o.length; q += o[q] < 0xe0 ? 1 : LEN[o[q] - 0xe0]) {
          if (o[q] === 0xe1 || o[q] === 0xf0 || o[q] === 0xfe) o[q + 1] = id(o[q + 1]);
          else if ((o[q] === 0xe8 || o[q] === 0xeb) && o[q + 1]) o[q + 1] = id(o[q + 1] - 1) + 1;
        }
        return o;
      };
      const st = remap(stream), bodies = new Map<number, number[]>();
      for (let k = 0; k < local.length; k++) if (tbaseRel.has(local[k])) bodies.set(local[k], subItems.has(local[k]) ? remap(items[local[k]]) : items[local[k]]);
      if (local.length > 256) throw new Error(`MDSDRV song table holds 256 items per track; track ${i} needs ${local.length}`);
      const at = new Map<number, number>();
      even();
      const first = sd.length;
      for (const [g, b] of bodies) { even(); at.set(g, sd.length); sd.push(...b); }
      even();
      const base = sd.length;
      local.forEach((g) => sd.push(...be16(tbaseRel.has(g) ? at.get(g)! - base : extRel.has(g) ? sdOff[g] | 0x8000 : sdOff[g])));
      const pos = sd.length - base;
      sd.push(...st);
      if (base - first > 0x8000 || sd.length - base > 0x7fff) throw new Error(`MDSDRV track ${i} does not fit its signed 32 KiB window`);
      const d = base - tbase;
      sd.splice(stubs[i] + 1, 6, (d >>> 24) & 0xff, (d >>> 16) & 0xff, (d >>> 8) & 0xff, d & 0xff, ...be16(pos));
    });
    even();
    sd.splice(0, 4, 0, 0, 0, 8);       // pcm_tab-sdtop
    sd.splice(4, 4, 0, 0, ...be16(bgm));
    sd.splice(bgm, 2, ...be16(tbase - bgm));
    return sd;
  };
  const sd = sharedLayout() ?? farLayout();
  return { seq: Uint8Array.from([0x10, 0x01, 0x1f, 0x00, 0x00, 0x03, 0x00, 0x02, ...sd]), lossy: lossy.list(), keyOns, pcm: Uint8Array.from(pcm), tickHz: hz };
}

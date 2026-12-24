/**
 * Furnace AY song -> song data for our own ZX Spectrum 128 player (public/zx/furplayer.asm). Nothing is rendered: the
 * data holds the rows (notes, instruments, volumes, effects) and the instruments' macros, and the Z80 player does what
 * Furnace does with them per tick (playback.cpp, macroInt.cpp, ay.cpp). This file walks the orders the way
 * DivEngine::nextRow does, so speeds, grooves, virtual tempo, jumps and row delays become waits in ticks.
 * Data format: thoughts/shared/plans/2026-12-23-zx-own-player.md.
 */
import { compatFlagLosses } from '../furnaceCompatLosses';
import type { FurnaceMacro } from '@lib/import/formats/furnace/FurnaceInstrumentParser';
import { convertFurnaceNoteValue } from '@lib/import/formats/furnace/FurnacePatternParser';
import type { FurnaceModule } from '@lib/import/formats/FurnaceSongParser';
import { playerHzFor } from './pt3Song';
import { basicLoader, codeBlocks, header, screenText, tapBlock } from './zxTap';

export interface FurPlayer {
  bytes: Uint8Array;
  loadAddress: number; entry: number; songAddress: number; pitchTable: number; dataAddress: number; bankSize: number;
  usableBanks: number[]; macroSlots: number; rateOffset: number; tickAddress: number;
}

export interface FurSong { common: Uint8Array; banks: Uint8Array[]; ticks: number; tempo: Array<{ tick: number; hz: number }>; warnings: string[] }

const COLOR_PAL = 283.75 * 15625 + 25;
/** AY clock of the ZX Spectrum in Furnace (ay.cpp, clockSel 1). */
export const ZX_FUR_CLOCK = (COLOR_PAL * 2) / 5;
const OFF = 253, RELEASE = 254, MACRO_RELEASE = 255;
const MAX_TICKS = 60 * 60 * 30;

/** Command bytes; the jump table CTAB in furplayer.asm has the same order. */
const C = {
  noteOff: 0xb4, release: 0xb5, macroRelease: 0xb6, rowDone: 0xb7, retriggerInSlide: 0xb8, retrigger: 0xb9, blockEnd: 0xba,
  arpFromStart: 0xbb, volume: 0xc0, instrument: 0xd0, slide: 0xd1, slideStop: 0xd2, porta: 0xd3, portaStop: 0xd4, shortSlide: 0xd5,
  arp: 0xd6, arpSpeed: 0xd7, vibrato: 0xd8, pitch: 0xd9, volumeSlide: 0xda, volumeSlideTo: 0xdb, tremolo: 0xdc, legato: 0xdd,
  cut: 0xde, volumeCut: 0xdf, legatoDelay: 0xe1, retrig: 0xe2, volumeStep: 0xe3, pitchStep: 0xe4, arpReset: 0xe5, noSlides: 0xe6,
  macroOff: 0xe7, macroOn: 0xe8, macroRestart: 0xe9, mode: 0xea, noise: 0xeb, envelope: 0xec, envelopeLow: 0xed, envelopeHigh: 0xee,
  envelopeSlide: 0xef, autoEnvelope: 0xf0, tempo: 0xf1, stop: 0xf2, wait: 0xf3,
} as const;

/** Furnace macro code -> the player's macro number, in the order ay.cpp's tick reads them (HTAB in furplayer.asm). */
const MACROS: Array<{ code: number; id: number; wide?: boolean }> = [
  { code: 0, id: 0 }, { code: 1, id: 1, wide: true }, { code: 2, id: 2 }, { code: 3, id: 3 }, { code: 4, id: 4, wide: true },
  { code: 14, id: 6 }, { code: 6, id: 7 }, { code: 7, id: 8 }, { code: 8, id: 9 }, { code: 15, id: 10, wide: true }, { code: 16, id: 11, wide: true },
];
const PITCH_RELATIVE = 5;

const word = (n: number): [number, number] => [n & 0xff, (n >> 8) & 0xff];

/** Furnace vibrato (playback.cpp nextTick): the pitch offset for each of the 64 positions. */
function vibratoTable(depth: number, fine: number, shape: number): number[] {
  const sine = (i: number): number => Math.trunc(127 * Math.sin((i / 64) * 2 * Math.PI));
  return Array.from({ length: 64 }, (_, p) => {
    let out = sine(p);
    if (shape === 1) out = Math.max(0, out);
    else if (shape === 2) out = Math.min(0, out);
    else if (shape === 3) { out = p & 16 ? 32 - (p & 31) : p & 31; out = (p & 32 ? -out : out) << 3; }
    else if (shape === 4) out = p << 1;
    else if (shape === 5) out = -p << 1;
    else if (shape === 6) out = p >= 32 ? -127 : 127;
    else if (shape === 8) out = p >= 32 ? 0 : 127;
    else if (shape === 9) out = p >= 32 ? 0 : -127;
    else if (shape === 10) out = sine(p >> 1);
    else if (shape === 11) out = sine(32 | (p >> 1));
    return Math.trunc(((depth * out * fine) >> 4) / 15);
  });
}

/** DivPitchTable::init + get (pitchTable.cpp) for the AY: per note its tone period and the distance to the next note's. */
export function pitchTable(clock: number, tuning: number): Array<{ period: number; step: number }> {
  const base = Math.fround(tuning) * 0.0625;
  const at = (note: number): number => Math.round(clock / (base * 2 ** ((note + 3) / 12)) / 8);
  let shift = 0;
  while (shift < 14 && at((shift - 4) * 12) > 4095) shift++;
  const octave = Array.from({ length: 13 }, (_, i) => at(i + (shift - 5) * 12));
  const round = (v: number, by: number): number => (v >> by) + (by > 0 ? (v >> (by - 1)) & 1 : 0);
  return Array.from({ length: 256 }, (_, note) => {
    const by = Math.floor(note / 12) - shift, i = note % 12;
    return by < 0 ? { period: 4095, step: 0 } : { period: round(octave[i], by), step: -round(octave[i + 1] - octave[i], by) };
  });
}

/** DivInstrumentMacro::convertOldADSRLFO (instrument.cpp): files before version 245 store other units for ADSR and LFO macros. */
function currentRates(old: number[], kind: number): number[] {
  const v = Array.from({ length: 16 }, (_, i) => old[i] ?? 0);
  if (v[0] >= v[1]) v[0] = v[1] + ((255 + (v[0] - v[1]) * 255) >> 8);
  const range = Math.abs(v[1] - v[0]);
  if (kind === 1) {
    for (const i of [2, 4, 7, 8]) v[i] = Math.trunc((v[i] * (range << 8)) / 255);
    v[5] = v[0] + Math.trunc(((v[1] - v[0]) * v[5]) / 255);
  } else v[11] = [(range * v[11]) >> 1, (range * v[11]) >> 2, v[11] << 6, v[11]][v[12] & 3];
  return v;
}

/** A macro as the player's DOMAC reads it. */
function macroBytes(m: FurnaceMacro, id: number, wide: boolean, linger: boolean, version: number): number[] {
  const kind = (m.type >> 1) & 3;
  const head = [id, kind | (m.type & 8 ? 4 : 0) | (linger ? 8 : 0) | (wide ? 16 : 0) | (id === 1 ? 32 : 0), (Math.max(1, m.speed) - 1) & 0xff, m.delay & 0xff];
  const src = version < 245 && (kind === 1 || kind === 2) ? currentRates(m.data, kind) : m.data;
  const at = (i: number): number => src[i] ?? 0;
  const rate = (i: number): number => Math.max(0, Math.min(0xffff, at(i)));
  if (kind === 1 || kind === 2) {
    const inv = at(0) > at(1), x = inv ? 0xff : 0;
    const range = [x, (at(0) ^ x) & 0xff, (at(1) ^ x) & 0xff];
    if (kind === 1) return [...head, ...range, rate(2) & 0xff, at(3) & 0xff, rate(4) & 0xff, (at(5) ^ x) & 0xff, at(6) & 0xff, rate(7) & 0xff, rate(8) & 0xff, ...[2, 4, 7, 8].map((i) => rate(i) >> 8)];
    const bottom = (at(0) << 8) | x, top = (at(1) << 8) | (x ^ 0xff), phase = at(13) & 1023, wave = at(12) & 3;
    let start = phase << 6;
    if (wave === 0) start = phase & 512 ? top + (((bottom - top) * (phase & 511)) >> 9) : bottom + (((top - bottom) * phase) >> 9);
    else if (wave === 1) start = bottom + (((top - bottom) * phase) >> 10);
    if (inv && wave < 2) start = 0xffff - start;
    return [...head, ...range, rate(11) & 0xff, ...word(start), wave === 0 && phase & 512 ? 1 : 0, wave, rate(11) >> 8];
  }
  const len = Math.min(m.length, 254), loop = m.loop < 0 ? 255 : m.loop, rel = m.release < 0 ? 255 : m.release;
  const end = loop < len && (loop >= rel || rel >= len) ? loop : linger ? len - 1 : 255;
  const held = loop < len && loop < rel ? loop : rel;
  const value = (v: number): number => {
    if (id !== 1) return v;
    const top = (v >>> 30) & 3; // bit 30 differs from the sign: a fixed note
    return top === 1 || top === 2 ? ((((v ^ 0x40000000) | 0) + 60) << 7) | 1 : v << 7;
  };
  const data = m.data.slice(0, len).map(value);
  return [...head, len, end, rel < len ? rel + 1 : 0, held & 0xff, rel & 0xff, ...(wide ? data.flatMap(word) : data.map((v) => v & 0xff))];
}

interface Chan {
  ins: number; volumeSlide: boolean; tremolo: number; retrig: boolean; lastPorta: number; lastVibrato: number;
  vibDepth: number; vibRate: number; shape: number; fine: number; delay: number; delayOrder: number; delayRow: number;
}
interface Event { tick: number; bytes: number[] }

/** m: a module with one AY-3-8910 (channels 0-2). clock: AY clock the data will play at. */
export function furnaceToZx(m: FurnaceModule, p: Pick<FurPlayer, 'songAddress' | 'pitchTable' | 'dataAddress' | 'bankSize' | 'usableBanks' | 'macroSlots'>, opts: { title?: string; author?: string; subsong?: number; clock?: number } = {}): FurSong {
  const subIndex = opts.subsong ?? 0, sub = m.subsongs[subIndex], cf = m.compatFlags;
  if (!sub) throw new Error('The song has no such subsong.');
  const on = (k: string): boolean => Boolean(cf[k]);
  const num = (k: string): number => Number(cf[k] ?? 0);
  if (num('linearPitch') === 0) throw new Error('The ZX Spectrum player needs a song with linear pitch.');
  const warnings = new Set<string>();
  for (const l of compatFlagLosses(m, subIndex, 3, ['oneTickCut'])) warnings.add(l);
  const pitchSpeed = num('pitchSlideSpeed') || 4, delayBehavior = num('delayBehavior'), jump = num('jumpTreatment');
  const resetOnLoop = num('loopModality') !== 2;

  // ---- instruments and vibrato tables, numbered in the order the song uses them
  const insIds = new Map<number, number>();
  const insId = (n: number): number => { if (!insIds.has(n)) insIds.set(n, insIds.size); return insIds.get(n)!; };
  const vibIds = new Map<string, { index: number; data: number[] }>();
  const vibId = (depth: number, fine: number, shape: number): number => {
    if (shape === 7) warnings.add('random vibrato shape plays as a sine');
    const data = vibratoTable(depth, fine, shape), key = data.join();
    if (!vibIds.has(key)) vibIds.set(key, { index: vibIds.size, data });
    return vibIds.get(key)!.index;
  };

  // ---- walk
  const newChan = (): Chan => ({ ins: -1, volumeSlide: false, tremolo: 0, retrig: false, lastPorta: 0, lastVibrato: 0, vibDepth: 0, vibRate: 0, shape: 0, fine: 15, delay: 0, delayOrder: 0, delayRow: 0 });
  const startSpeeds = (): number[] => [...(sub.speedPattern?.length ? sub.speedPattern : [sub.speed1, sub.speed2])];
  let chans: Chan[] = [], speeds: number[] = [], curSpeed = 0, nextSpeed = 1, virtualN = 1, virtualD = 1, accum = 0, ticks = 1;
  let order = 0, row = 0, changeOrder = -1, changePos = 0, stop = false;
  const reset = (): void => {
    chans = [newChan(), newChan(), newChan()]; speeds = startSpeeds(); curSpeed = 0; nextSpeed = speeds[0];
    virtualN = Math.max(1, sub.virtualTempo); virtualD = Math.max(1, sub.virtualTempoD); accum = 0; ticks = 1; stop = false;
  };
  reset();
  const events: Event[][] = [[], [], []];
  let tick = 0, hz = sub.hz;
  const startHz = sub.hz, tempos = [{ tick: 0, hz }];
  const tempo = (rate: number): number => Math.max(1, Math.min(0x7fff, Math.round((rate / playerHzFor(m, subIndex)) * 256)));
  const patterns = [0, 1, 2].map((ch) => (o: number) => m.patterns.get(`${subIndex}_${ch}_${sub.orders[ch]?.[o] ?? 0}`));

  const processRow = (ch: number, afterDelay: boolean): void => {
    const c = chans[ch], o = afterDelay ? c.delayOrder : order, r = afterDelay ? c.delayRow : row;
    const cell = patterns[ch](o)?.rows[r];
    const fx = (cell?.effects ?? []).filter((e) => e.type >= 0).map((e) => ({ type: e.type, v: Math.max(0, e.value) & 0xff }));
    if (!afterDelay) {
      let delayed = false;
      for (const { type, v } of fx) {
        if (type === 0x09) {
          if (m.grooves.length === 0) { if (v > 0) speeds[0] = v; } else if (v < m.grooves.length) { speeds = m.grooves[v].val.slice(0, m.grooves[v].len); curSpeed = 0; }
        } else if (type === 0x0f) { if (v > 0) speeds[speeds.length === 2 && m.grooves.length === 0 ? 1 : 0] = v; }
        else if (type === 0xfd) { if (v > 0) virtualN = v; }
        else if (type === 0xfe) { if (v > 0) virtualD = v; }
        else if (type === 0x0b) { if (changeOrder === -1 || jump === 0) { changeOrder = v; if (jump !== 0) changePos = 0; } }
        else if (type === 0x0d) {
          if ((order < sub.ordersLen - 1 || !on('ignoreJumpAtEnd')) && (jump !== 1 || changeOrder < 0)) { if (jump === 2 || changeOrder < 0) changeOrder = -2; changePos = v; }
        } else if (type === 0xed && v !== 0) {
          if (delayBehavior === 2 || (delayBehavior === 1 ? v <= nextSpeed : v < nextSpeed)) { c.delay = v; c.delayOrder = o; c.delayRow = r; delayed = true; }
        }
      }
      if (delayed) return;
    }
    const out: number[] = [];
    const inTime = (v: number): boolean => delayBehavior === 2 || v < nextSpeed;
    if (c.retrig) { out.push(C.retrig, 0); c.retrig = false; }
    let newIns = false, called = false, lastSlide = -1, commit = false, target: number | null = null;
    const note = cell ? convertFurnaceNoteValue(cell) : -1;
    if (cell && cell.instrument >= 0 && cell.instrument !== c.ins) { c.ins = cell.instrument; newIns = true; out.push(C.instrument, insId(c.ins)); }
    if (note !== -1) {
      if (note === OFF) out.push(C.noteOff);
      else if (note === RELEASE) out.push(C.release);
      else if (note === MACRO_RELEASE) out.push(C.macroRelease);
      else { out.push(Math.max(0, Math.min(179, note + 60))); commit = true; }
    }
    if (cell && cell.volume >= 0) {
      const v = Math.min(15, cell.volume);
      if (fx.some((e) => (e.type === 0xd3 || e.type === 0xd4) && e.v > 0)) target = v; else out.push(C.volume | v);
    }
    const slide = (speed: number): void => { out.push(C.volumeSlide, ...word(speed)); c.volumeSlide = speed !== 0; c.tremolo = 0; };
    const halt = (): void => { if (c.volumeSlide) { out.push(C.volumeSlide, 0, 0); c.volumeSlide = false; } };
    const slideNibbles = (v: number, unit: number): void => { if (v === 0) halt(); else slide(v & 15 ? -(v & 15) * unit : (v >> 4) * unit); };
    const vibrato = (): void => { if (c.vibDepth) out.push(C.vibrato, vibId(c.vibDepth, c.fine, c.shape), 0xfe, c.vibRate); else out.push(C.vibrato, 0, 0, 0); };
    const porta = (v: number): void => { called = true; out.push(C.porta, ...word(v * pitchSpeed)); lastSlide = 0x1337; };
    for (const { type, v } of fx) {
      switch (type) {
        case 0x01: case 0x02:
          if (on('ignoreDuplicateSlides') && (lastSlide === type || lastSlide === 0x1337)) break;
          lastSlide = type;
          if (v === 0) out.push(C.slideStop); else out.push(C.slide, type === 1 ? (on('limitSlides') ? 156 : 179) : 0, ...word(v * pitchSpeed));
          break;
        case 0x03: if (v === 0) out.push(C.portaStop); else { c.lastPorta = v; porta(v); } break;
        case 0x04: if (v) c.lastVibrato = v; c.vibDepth = v & 15; c.vibRate = v >> 4; vibrato(); break;
        case 0x05: { const l = v === 0 ? 0 : c.lastVibrato; c.vibDepth = l & 15; c.vibRate = l >> 4; vibrato(); slideNibbles(v, 64); break; }
        case 0x06: if (v === 0 || c.lastPorta === 0) out.push(C.portaStop); else porta(c.lastPorta); slideNibbles(v, 64); break;
        case 0x07: out.push(C.tremolo, v & 15, v >> 4); c.tremolo = v & 15; if (c.tremolo) c.volumeSlide = false; break;
        case 0x0a: slideNibbles(v, 64); break;
        case 0xfa: slideNibbles(v, 256); break;
        case 0xf3: slide(v); break;
        case 0xf4: slide(-v); break;
        case 0xf8: case 0xf9: halt(); out.push(C.volumeStep, 0, (type === 0xf8 ? Math.min(v, 15) : -Math.min(v, 15)) & 0xff); break;
        case 0xd3: case 0xd4: {
          const speed = type === 0xd3 ? v : Math.min(v, 15) * 256;
          if (target === null || speed === 0) slide(0); else { out.push(C.volumeSlideTo, 0, target, ...word(speed)); c.volumeSlide = true; c.tremolo = 0; }
          break;
        }
        case 0x00: out.push(C.arp, v); if (v === 0 && on('arp0Reset')) out.push(C.arpReset); break;
        case 0x0c: if (v) { out.push(C.retrig, v); c.retrig = true; } break;
        case 0xdc: if (v && inTime(v)) out.push(C.volumeCut, v + 1); break;
        case 0xe0: if (v) { out.push(C.arpSpeed, v); if (on('arpSpeedGlobal')) for (const k of [0, 1, 2]) if (k !== ch) events[k].push({ tick, bytes: [C.arpSpeed, v] }); } break;
        case 0xe1: case 0xe2: {
          const n = v & 15;
          out.push(C.shortSlide, (type === 0xe1 ? n : -n) & 0xff, ...word((v >> 4) * 4 * pitchSpeed));
          if (n) { commit = true; if (on('e1e2AlsoTakePriority')) lastSlide = 0x1337; }
          break;
        }
        case 0xe3: c.shape = v; if (c.vibDepth) vibrato(); break;
        case 0xe4: c.fine = v; if (c.vibDepth) vibrato(); break;
        case 0xe5: out.push(C.pitch, ...word(v - 0x80)); break;
        case 0xe6: out.push(C.legatoDelay, v & 15 ? ((v >> 4) & 7) + 1 : 0, (v & 128 ? -(v & 15) : v & 15) & 0xff); break;
        case 0xe8: case 0xe9: out.push(C.legatoDelay, v & 15 ? (v >> 4) + 1 : 0, (type === 0xe9 ? -(v & 15) : v & 15) & 0xff); break;
        case 0xea: out.push(C.legato, v); break;
        case 0xec: if (v && inTime(v)) out.push(C.cut, 0, v + 1); break;
        case 0xfc: if (inTime(v)) out.push(C.cut, 1, v + 1); break;
        case 0xe7: if (v && inTime(v)) out.push(C.cut, 2, v + 1); break;
        case 0xf5: case 0xf6: case 0xf7: {
          const cmd = type === 0xf5 ? C.macroOff : type === 0xf6 ? C.macroOn : C.macroRestart, mac = MACROS.find((x) => x.code === v);
          if (mac) out.push(cmd, mac.id);
          if (mac?.id === 4) out.push(cmd, PITCH_RELATIVE);
          break;
        }
        case 0xf0: case 0xc0: case 0xc1: case 0xc2: case 0xc3: {
          hz = Math.max(1, type === 0xf0 ? (v * 2) / 5 : ((type & 3) << 8) | v);
          out.push(C.tempo, ...word(tempo(hz)));
          tempos.push({ tick, hz });
          break;
        }
        case 0xff: stop = true; break;
        default: break;
      }
    }
    if (newIns && on('newInsTriggersInPorta')) out.push(called ? C.retrigger : C.retriggerInSlide);
    if (commit) out.push(C.rowDone);
    for (const { type, v } of fx) {
      switch (type) {
        case 0x20: if (v >> 4) warnings.add('timer effects (20xx) are not played'); out.push(C.mode, ((v & 15) + 1) & 7); break;
        case 0x21: out.push(C.noise, (31 - v) & 0xff); break;
        case 0x22: out.push(C.envelope, v >> 4, v & 15); break;
        case 0x23: out.push(C.envelopeLow, v); break;
        case 0x24: out.push(C.envelopeHigh, v); break;
        case 0x25: out.push(C.envelopeSlide, ...word(-v)); break;
        case 0x26: out.push(C.envelopeSlide, ...word(v)); break;
        case 0x29: out.push(C.autoEnvelope, v >> 4, v & 15); break;
        case 0x2c: warnings.add('timer effects (2Cxx) are not played'); break;
        case 0x2e: case 0x2f: warnings.add('writes to the AY I/O ports are not played'); break;
        case 0xf1: case 0xf2: out.push(C.pitchStep, type === 0xf1 ? (on('limitSlides') ? 156 : 179) : 0, ...word(v * pitchSpeed)); break;
        default: break;
      }
    }
    if (out.length) events[ch].push({ tick, bytes: out });
  };

  const cuts = new Set<number>([0]), seen = new Map<string, number>(), rowTicks: number[] = [];
  let walked = new Set<number>(), loopTick = -1, passes = 0, lastOrder = -1, ended = false;
  const songEnd = (): boolean => { // at a loop: does the song state match an earlier row?
    if (resetOnLoop) reset();
    const at = seen.get(stateKey());
    if (at !== undefined || ++passes > 8) { loopTick = at ?? rowTicks[0]; if (at === undefined) warnings.add('the song state never repeats at the loop'); return true; }
    walked = new Set();
    return false;
  };
  const stateKey = (): string => JSON.stringify([order, row, speeds, curSpeed, nextSpeed, virtualN, virtualD, accum, hz, chans]);
  let looped = false;
  while (tick < MAX_TICKS) {
    chans.forEach((c, ch) => { if (c.delay > 0 && --c.delay === 0) processRow(ch, true); });
    accum += virtualN;
    while (accum >= virtualD) {
      accum -= virtualD;
      if (--ticks > 0) continue;
      if (stop) { ended = true; break; }
      if (looped) { looped = false; if (songEnd()) { ended = true; break; } }
      const key = stateKey();
      if (!seen.has(key)) seen.set(key, tick);
      rowTicks.push(tick);
      if (order !== lastOrder || row === 0) { cuts.add(tick); lastOrder = order; }
      const first: number[] = on('noSlidesOnFirstTick') ? [C.noSlides] : [];
      if (on('rowResetsArpPos')) first.push(C.arpFromStart);
      if (first.length) for (const e of events) e.push({ tick, bytes: first });
      for (const ch of [0, 1, 2]) { if (delayBehavior !== 2) chans[ch].delay = 0; processRow(ch, false); }
      walked.add(order * 256 + row);
      if (changeOrder !== -1) {
        row = changePos; changePos = 0; order = changeOrder === -2 ? order + 1 : changeOrder; changeOrder = -1;
        if (order >= sub.ordersLen) { order = 0; looped = true; }
      } else if (++row >= sub.patLen) { row = 0; if (++order >= sub.ordersLen) { order = 0; looped = true; } }
      if (walked.has(order * 256 + row)) looped = true;
      if (on('brokenSpeedSel')) {
        const two = speeds.length >= 2 ? speeds[1] : speeds[0], odd = (row & 1) !== (sub.patLen & 1 && order & 1 ? 1 : 0);
        ticks = odd ? speeds[0] : two; nextSpeed = odd ? two : speeds[0];
      } else { ticks = speeds[curSpeed]; curSpeed = (curSpeed + 1) % speeds.length; nextSpeed = speeds[curSpeed]; }
      ticks = Math.max(1, ticks);
    }
    if (ended) break;
    tick++;
  }
  if (!ended) throw new Error('The song is longer than 30 minutes.');
  const songTicks = tick;
  if (loopTick >= 0) cuts.add(loopTick);
  const bounds = [...cuts].filter((t) => t < songTicks).sort((a, b) => a - b);

  // ---- blocks: one per channel and order position, equal blocks stored once
  interface Item { bytes: number[]; vibs: number[]; bank: number; addr: number }
  const items = new Map<string, Item>();
  const block = (parts: Event[], from: number, to: number): Item => {
    const bytes: number[] = [], vibs: number[] = [];
    let at = from;
    const wait = (n: number): void => { for (let k = n; k > 0; k -= 255) { const w = Math.min(k, 255); if (w <= 12) bytes.push(C.wait + w); else bytes.push(C.wait, w); } };
    for (const e of parts) {
      wait(e.tick - at); at = e.tick;
      bytes.push(...e.bytes);
    }
    wait(to - at);
    bytes.push(C.blockEnd);
    // vibrato commands hold a table number until the tables have an address
    for (let i = 0; i < bytes.length;) { if (bytes[i] === C.vibrato && bytes[i + 2] === 0xfe) vibs.push(i + 1); i += commandLength(bytes, i); }
    const key = bytes.join();
    if (!items.has(key)) items.set(key, { bytes, vibs, bank: 0, addr: 0 });
    return items.get(key)!;
  };
  const lists = events.map((list, ch) => {
    let i = 0;
    const out = bounds.map((from, k) => {
      const to = bounds[k + 1] ?? songTicks, parts: Event[] = [];
      while (i < list.length && list[i].tick < to) parts.push(list[i++]);
      return { from, item: block(parts, from, to) };
    });
    if (loopTick < 0) out.push({ from: songTicks, item: block([{ tick: 0, bytes: ch === 0 ? [C.stop, C.noteOff] : [C.noteOff] }], 0, 255) });
    return out;
  });

  // ---- instruments
  const instruments: Item[] = [...insIds.keys()].map((n) => {
    const macros = m.instruments[n]?.macros ?? [], found: number[][] = [];
    for (const mac of macros) if (mac.length > 0 && !MACROS.some((x) => x.code === mac.code)) warnings.add(`instrument ${n}: macro ${mac.code} is not played (needs a timer faster than one tick)`);
    for (const { code, id, wide } of MACROS) {
      const mac = macros.find((x) => x.code === code && x.length > 0);
      if (mac) found.push(macroBytes(mac, id === 4 && mac.mode & 1 ? PITCH_RELATIVE : id, !!wide, id === 0 && on('volMacroLinger'), m.version));
    }
    if (found.length > p.macroSlots) throw new Error(`Instrument ${n} has more than ${p.macroSlots} macros.`);
    return { bytes: [found.length, ...found.flatMap(() => [0, 0]), ...found.flat()], vibs: [0, ...found.map((f) => f.length)], bank: 0, addr: 0 };
  });

  // ---- place the blocks and instruments in the banks, biggest first
  const banks: number[][] = [];
  for (const it of [...items.values(), ...instruments].sort((a, b) => b.bytes.length - a.bytes.length)) {
    let b = banks.findIndex((x) => x.length + it.bytes.length <= p.bankSize);
    if (b < 0) { b = banks.length; banks.push([]); if (b >= p.usableBanks.length || it.bytes.length > p.bankSize) throw new Error('The song does not fit the memory of a ZX Spectrum 128.'); }
    it.bank = 0x10 | p.usableBanks[b]; it.addr = p.dataAddress + banks[b].length;
    banks[b].push(...it.bytes);
  }
  const put = (it: Item, at: number, value: number): void => { const b = banks[p.usableBanks.indexOf(it.bank & 15)], o = it.addr - p.dataAddress + at; [b[o], b[o + 1]] = word(value); };

  // ---- common block
  const pitch = pitchTable(opts.clock ?? ZX_FUR_CLOCK, m.tuning || 440);
  const common = new Array<number>(p.pitchTable - p.songAddress).fill(0);
  common.push(...pitch.flatMap(({ period, step }) => [...word(period), step, 0]));
  const here = (): number => p.songAddress + common.length;
  const insTable = here();
  for (const it of instruments) {
    common.push(it.bank, ...word(it.addr));
    let at = it.addr + 1 + (it.vibs.length - 1) * 2;
    it.vibs.slice(1).forEach((len, k) => { put(it, 1 + k * 2, at); at += len; });
  }
  const vibBase = here();
  for (const { data } of vibIds.values()) common.push(...data.flatMap(word));
  for (const it of items.values()) for (const at of it.vibs) put(it, at, vibBase + it.bytes[at] * 128);
  const starts: number[] = [], loops: number[] = [];
  for (const list of lists) {
    starts.push(here());
    const loopIndex = loopTick < 0 ? list.length - 1 : list.findIndex((x) => x.from === loopTick);
    loops.push(here() + loopIndex * 3);
    for (const { item } of list) common.push(item.bank, ...word(item.addr));
    common.push(0xff, ...word(loops[loops.length - 1]));
  }
  if (here() > p.dataAddress) throw new Error('The order list of the song does not fit the memory of a ZX Spectrum 128.');
  const bits = (names: Array<string | boolean>): number => names.reduce<number>((a, n, i) => a | ((typeof n === 'string' ? on(n) : n) ? 1 << i : 0), 0);
  const head = [
    bits(['continuousVibrato', 'brokenPortaLegato', 'e1e2StopOnSameNote', 'brokenShortcutSlides', 'resetMacroOnPorta', 'arpNonPorta', 'oldArpStrategy', 'brokenOutVol']),
    bits(['targetResetsSlides', 'noteOffResetsSlides', 'stopPortaOnNoteOff', 'buggyPortaAfterSlide', 'compatibleArpeggio', 'resetArpPhaseOnNewNote', 'oldAlwaysSetVolume', resetOnLoop && loopTick >= 0]),
    Math.max(1, sub.arpLen), 0, ...word(tempo(startHz)), ...starts.flatMap(word), ...word(insTable), ...loops.flatMap(word),
  ];
  if (on('oldArpStrategy') && !on('brokenPortaArp')) warnings.add('an arpeggio macro during a portamento can differ from Furnace');
  if (on('noVolSlideReset') || on('legacyVolumeSlides')) warnings.add('a volume slide past its limit can differ from Furnace');
  head.forEach((b, i) => { common[i] = b; });
  screenText(opts.title ?? '', 32).forEach((b, i) => { common[30 + i] = b; });
  screenText(opts.author ?? '', 32).forEach((b, i) => { common[66 + i] = b; });
  return { common: Uint8Array.from(common), banks: banks.map((b) => Uint8Array.from(b)), ticks: songTicks, tempo: tempos, warnings: [...warnings] };
}

/** Bytes of the command at i, arguments included. */
function commandLength(b: number[], i: number): number {
  const c = b[i];
  if (c < 0xd0) return 1;
  if (c > C.wait) return 1;
  const args: Record<number, number> = {
    [C.slide]: 3, [C.porta]: 2, [C.slideStop]: 0, [C.portaStop]: 0, [C.shortSlide]: 3, [C.vibrato]: 3, [C.pitch]: 2, [C.volumeSlide]: 2,
    [C.volumeSlideTo]: 4, [C.tremolo]: 2, [C.cut]: 2, [C.legatoDelay]: 2, [C.volumeStep]: 2, [C.pitchStep]: 3, [C.arpReset]: 0, [C.noSlides]: 0,
    [C.envelope]: 2, [C.envelopeSlide]: 2, [C.autoEnvelope]: 2, [C.tempo]: 2,
  };
  return 1 + (args[c] ?? 1);
}

/** Tape: BASIC loader, player with the common block, then the banks. */
export function buildFurTap(song: FurSong, player: FurPlayer, title: string, playerHz: number): Uint8Array {
  const code = new Uint8Array(player.songAddress - player.loadAddress + song.common.length);
  code.set(player.bytes);
  code[player.rateOffset] = playerHz === 60 ? 1 : 0;
  code.set(song.common, player.songAddress - player.loadAddress);
  const banks = player.usableBanks.slice(0, song.banks.length);
  const loader = basicLoader(banks, player);
  const parts = [tapBlock(0x00, header(0, title, loader.length, 10, loader.length)), tapBlock(0xff, loader), ...codeBlocks('player', player.loadAddress, code),
    ...banks.flatMap((b, i) => codeBlocks(`bank${b}`, player.dataAddress, song.banks[i]))];
  const out = new Uint8Array(parts.reduce((n, x) => n + x.length, 0));
  let at = 0;
  for (const x of parts) { out.set(x, at); at += x.length; }
  return out;
}

export async function fetchFurPlayer(): Promise<FurPlayer> {
  const base = import.meta.env.BASE_URL;
  const [bin, meta] = await Promise.all([
    fetch(`${base}zx/furplayer.bin`).then((r) => r.arrayBuffer()),
    fetch(`${base}zx/furplayer.json`).then((r) => r.json() as Promise<Omit<FurPlayer, 'bytes'>>),
  ]);
  return { ...meta, bytes: new Uint8Array(bin) };
}

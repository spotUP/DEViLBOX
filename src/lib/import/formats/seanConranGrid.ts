/**
 * seanConranGrid.ts - Sean Conran (SCR.*) command streams as an editable tick grid.
 *
 * The Rob Hubbard recipe (docs/FORMAT_COMMAND_STREAM_GRID.md):
 *  - each stream (a track list entry's commands up to the command that reads the next entry, or a call target up to
 *    its return) decodes to one carrier cell per command on `blockRows`: cutoff = length, period/pan/resonance/
 *    envMod/flag1 = bytes 0..4. Concatenating the carriers gives the stream back byte for byte.
 *  - the display grid is carrier-less: one row per player tick. buildScrGrid runs the four voices tick by tick with the
 *    player's own state (run_voice / run_command / next_stream), so holds, releases, calls and list jumps fall where the
 *    player makes them (proof: __tests__/seanConranTickExactNuade.test.ts).
 *
 * The command grammar mirrors third-party/nuade/players/seanconran/seanconran.c (run_command): the command byte is a
 * slot times 4, and the build's command table (sc_code.c, picked by the code hash through nw_scr_layout) names the
 * command of each slot. The build is never guessed here.
 */
import type { TrackerCell } from '@/types';
import type { ScrLayout } from '@/engine/nuade/nuadeScrLayout';
import { SCR_COMMAND_SLOT_NEXT } from '@/engine/nuade/nuadeScrLayout';
import { periodToGridNote } from '@/lib/amiga/periodNotes';
import { NOTE_OFF_VALUE } from '@/lib/tracker/noteValue';

/** Bytes of each command, the opcode included (seanconran.c run_command). Next-stream commands and '-' take 1. */
const COMMAND_BYTES: Record<string, number> = {
  N: 3, O: 3, T: 2, E: 2, X: 2, V: 2, S: 2, M: 2, P: 3, Q: 3, C: 3, L: 3, A: 5, B: 5, R: 1,
};
const NEXT_COMMANDS = 'JKHGFDZ';
const MAX_BLOCK_COMMANDS = 4096;
const MAX_COMMANDS_PER_TICK = 4096;
const MAX_MARKER_JUMPS = 256;
export const SCR_ROWS_PER_PATTERN = 64;
/** shortcut: a song whose voices have not come round together by this tick is cut here; raise it if a real song is cut. */
const MAX_TICKS = SCR_ROWS_PER_PATTERN * 512;

const blank = (): TrackerCell => ({ note: 0, instrument: 0, volume: 0, effTyp: 0, eff: 0, effTyp2: 0, eff2: 0 });

function s16(buf: Uint8Array, at: number): number {
  if (at < 0 || at + 1 >= buf.length) return -1;
  return ((buf[at] << 8) | buf[at + 1]) << 16 >> 16;
}

/** The command letter of a byte for a voice: '' when the byte is no command (the replayer halts the voice). */
export function scrCommandLetter(layout: ScrLayout, voice: number, byte: number): string {
  if (byte % 4 !== 0 || byte / 4 >= 15) return '';
  return layout.commands[voice][byte / 4] ?? '';
}

export function scrCommandBytes(letter: string): number {
  return COMMAND_BYTES[letter] ?? 1;
}

export interface ScrShift { count: number; left: boolean }

/** The grid note of a pitch bias under a pitch shift: the period the player's table and shift give, before the pitch sequence. */
export function scrBiasToNote(buf: Uint8Array, layout: ScrLayout, bias: number, shift: ScrShift): number {
  const at = layout.pitchIndexBytes ? bias : 2 * bias;
  const period = (buf[at] << 8) | buf[at + 1];
  const note = periodToGridNote(shift.left ? (period << shift.count) & 0xffff : period >> shift.count);
  return note >= 1 && note <= 96 ? note : 0;
}

/** Bias units of a grid note, for the difference between two notes (a semitone is the same step under every shift). */
export function scrNoteToBias(layout: ScrLayout, note: number): number {
  return note * layout.biasPerSemitone;
}

/** One stream as carrier cells, from `start` to and including its ending command. */
export function decodeScrBlock(
  buf: Uint8Array, layout: ScrLayout, voice: number, start: number, subroutine: boolean,
): { rows: TrackerCell[]; size: number; calls: number[] } {
  const rows: TrackerCell[] = [];
  const calls: number[] = [];
  let at = start;
  for (let i = 0; i < MAX_BLOCK_COMMANDS && at < buf.length; i++) {
    const letter = scrCommandLetter(layout, voice, buf[at]);
    const len = Math.min(letter ? scrCommandBytes(letter) : 1, buf.length - at);
    const cell = blank();
    cell.cutoff = len;
    cell.period = buf[at];
    if (len >= 2) cell.pan = buf[at + 1];
    if (len >= 3) cell.resonance = buf[at + 2];
    if (len >= 4) cell.envMod = buf[at + 3];
    if (len >= 5) cell.flag1 = buf[at + 4];
    rows.push(cell);
    if (letter === 'C') {
      const target = s16(buf, at + 1);
      if (target >= 0) calls.push(target);
    }
    at += len;
    if (!letter || letter === '-' || NEXT_COMMANDS.includes(letter) || (subroutine && letter === 'R')) break;
  }
  return { rows, size: at - start, calls };
}

export interface ScrGrid {
  filePatternAddrs: number[];
  filePatternSizes: number[];
  blockRows: TrackerCell[][];
  /** timeline[voice][tick]: the shown cell. */
  timeline: TrackerCell[][];
  /** biasAt[voice][tick]: the file offset of the pitch bias byte the note starting on that tick plays, or -1. */
  biasAt: number[][];
  ticks: number;
  /** The tick the song goes back to at its end, a multiple of SCR_ROWS_PER_PATTERN. */
  loopTick: number;
  instrumentCount: number;
}

interface ScrVoice {
  trackAt: number;
  pc: number;
  length: number;
  legato: boolean;
  /** Where the armed call returns to, or -1. */
  callReturn: number;
  bias: number;
  biasAt: number;
  shift: ScrShift;
  instrument: number;
  dma: boolean;
  halted: boolean;
}

type ScrFlow = 'go' | 'done' | 'stop';

/** Decode every stream of one subsong and play the four voices onto one tick timeline, until the song repeats or stops. */
export function buildScrGrid(buf: Uint8Array, layout: ScrLayout, subsong: number): ScrGrid {
  const filePatternAddrs: number[] = [];
  const filePatternSizes: number[] = [];
  const blockRows: TrackerCell[][] = [];
  const known = new Set<string>();
  const block = (voice: number, addr: number, subroutine: boolean): void => {
    const key = `${voice}:${addr}`;
    if (known.has(key)) return;
    known.add(key);
    const d = decodeScrBlock(buf, layout, voice, addr, subroutine);
    filePatternAddrs.push(addr);
    filePatternSizes.push(d.size);
    blockRows.push(d.rows);
    for (const target of d.calls) block(voice, target, true);
  };

  // samples are numbered in the order the commands first set them (select_sample)
  const samples = new Map<number, number>();
  const instrumentOf = (start: number): number => {
    const even = start & ~1;
    const n = samples.get(even) ?? samples.size + 1;
    samples.set(even, n);
    return n;
  };

  /** next_stream: the next track list entry; a byte with the sign bit is a marker, the byte behind it how far to jump back. */
  const nextStream = (v: ScrVoice, voice: number, kind: string): ScrFlow => {
    let at = v.trackAt;
    let entry = buf[at++];
    for (let jumps = 0; entry >= 0x80 && kind !== 'F'; jumps++) {
      const back = buf[at];
      const stops = kind === 'G' || (kind === 'K' && back >= 0x80) || ((kind === 'H' || kind === 'D') && back === 0xff);
      const hangs = kind === 'D' || kind === 'Z' || jumps >= MAX_MARKER_JUMPS;
      if (stops || hangs) return 'stop'; // a hang holds every voice for ever: the song goes no further either
      at -= back;
      entry = buf[at++];
      if (!layout.markerRechecked) break;
    }
    v.trackAt = at;
    v.pc = s16(buf, layout.trackTables[voice] + (layout.entriesDoubled ? 2 : 1) * entry);
    if (v.pc < 0) { v.halted = true; return 'done'; }
    block(voice, v.pc, false);
    return 'go';
  };

  /** peek_legato: a note or rest behind this one (pitch shifts are looked through) keeps the voice sounding. */
  const peekLegato = (v: ScrVoice): void => {
    let at = v.pc;
    while (buf[at] === 12) at += 2;
    v.legato = buf[at] < 8 || buf[at] >= 0x80;
  };

  const lists = layout.trackLists[subsong] ?? layout.trackLists[0];
  const timeline: TrackerCell[][] = [[], [], [], []];
  const biasAt: number[][] = [[], [], [], []];
  let stopped = false;
  const voices = lists.map((trackAt, voice): ScrVoice => {
    const v: ScrVoice = {
      trackAt, pc: -1, length: layout.lengthEndsAtZero ? 1 : 0, legato: true, callReturn: -1,
      bias: layout.startPitchBias, biasAt: -1, shift: { count: layout.pitchShiftsAscend ? 5 + voice : 8 - voice, left: false },
      instrument: 0, dma: false, halted: false,
    };
    const kind = layout.markerRechecked ? layout.commands[voice][SCR_COMMAND_SLOT_NEXT] : 'F';
    if (nextStream(v, voice, kind) === 'stop') stopped = true;
    return v;
  });

  /** run_command, for what the grid shows: the note, its sample, and when the voice's DMA goes on. */
  const runCommand = (v: ScrVoice, voice: number, cell: TrackerCell, tick: number): ScrFlow => {
    const letter = v.pc < buf.length ? scrCommandLetter(layout, voice, buf[v.pc]) : '';
    if (!letter || letter === '-') { v.halted = true; return 'done'; }
    const at = v.pc;
    v.pc += scrCommandBytes(letter);
    if (NEXT_COMMANDS.includes(letter)) return nextStream(v, voice, letter);
    switch (letter) {
      case 'N': case 'O': case 'E':
        if (letter !== 'N') v.dma = true;
        if (letter !== 'E') { v.bias = buf[at + 1]; v.biasAt = at + 1; }
        v.length = buf[v.pc - 1];
        peekLegato(v);
        cell.note = scrBiasToNote(buf, layout, v.bias, v.shift);
        cell.instrument = cell.note ? v.instrument : 0;
        biasAt[voice][tick] = v.biasAt;
        return 'done';
      case 'T':
        v.length = buf[at + 1];
        peekLegato(v);
        return 'done';
      case 'X':
        v.length = buf[at + 1];
        return 'done';
      case 'S':
        v.shift = { count: ((buf[at + 1] >> 1) & 7) || 8, left: (buf[at + 1] & 1) !== 0 };
        return 'go';
      case 'A': case 'B':
        v.instrument = instrumentOf((buf[at + 2] << 16) | (buf[at + 3] << 8) | buf[at + 4]);
        return 'go';
      case 'L': {
        const record = s16(buf, at + 1);
        v.instrument = instrumentOf(((buf[record] << 24) | (buf[record + 1] << 16) | (buf[record + 2] << 8) | buf[record + 3]) >>> 0);
        v.dma = true;
        return 'go';
      }
      case 'C':
        v.callReturn = v.pc;
        v.pc = s16(buf, at + 1);
        if (v.pc < 0) { v.halted = true; return 'done'; }
        return 'go';
      case 'R':
        if (v.callReturn >= 0) { v.pc = v.callReturn; v.callReturn = -1; }
        return 'go';
      default:
        return 'go';
    }
  };

  /** run_voice: one tick of a voice. */
  const runVoice = (v: ScrVoice, voice: number, tick: number): void => {
    const cell = blank();
    timeline[voice][tick] = cell;
    biasAt[voice][tick] = -1;
    if (v.halted) return;
    v.length = (v.length - 1) & 0xff;
    if (layout.lengthEndsAtZero ? v.length === 0 : v.length >= 0x80) {
      let flow: ScrFlow = 'go';
      for (let i = 0; flow === 'go' && i < MAX_COMMANDS_PER_TICK; i++) flow = runCommand(v, voice, cell, tick);
      if (flow === 'stop') stopped = true;
      if (flow === 'go') v.halted = true;
    } else if (v.length === (layout.lengthEndsAtZero ? 1 : 0) && !v.legato) {
      if (v.dma) cell.note = NOTE_OFF_VALUE;
      v.dma = false;
    }
  };

  // The song repeats from the first tick whose state it reaches again; the repeat starts on a pattern, so the ticks before
  // it are played on to the next pattern border.
  const seen = new Map<string, number>();
  let end = MAX_TICKS;
  let loopTick = 0;
  let looped = false;
  let tick = 0;
  for (; tick < end && !stopped; tick++) {
    if (!looped) {
      const state = JSON.stringify(voices);
      const first = seen.get(state);
      if (first !== undefined) {
        looped = true;
        loopTick = Math.ceil(first / SCR_ROWS_PER_PATTERN) * SCR_ROWS_PER_PATTERN;
        end = loopTick + tick - first;
        if (tick >= end) break;
      }
      seen.set(state, tick);
    }
    for (let voice = 0; voice < voices.length && !stopped; voice++) runVoice(voices[voice], voice, tick);
    if (stopped) break; // the player goes silent on this tick
  }
  const ticks = Math.max(1, tick);
  for (let voice = 0; voice < 4; voice++) {
    timeline[voice] = Array.from({ length: ticks }, (_, t) => timeline[voice][t] ?? blank());
    biasAt[voice] = Array.from({ length: ticks }, (_, t) => biasAt[voice][t] ?? -1);
  }
  return {
    filePatternAddrs, filePatternSizes, blockRows, timeline, biasAt, ticks, loopTick,
    instrumentCount: Math.max(1, samples.size),
  };
}

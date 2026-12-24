/**
 * MDXParser.ts — Sharp X68000 MDX music format parser
 *
 * MDX files contain MML-like command sequences for the YM2151 (OPM) FM synth
 * chip + optional OKI ADPCM. Unlike register-dump formats (VGM, S98), MDX has
 * NATIVE pattern/note data with proper timing, making it the richest source
 * of musical information for tracker conversion.
 *
 * Header: Shift-JIS title + PDX filename + channel offset table
 * Data: Per-channel command streams with notes (0x80-0xDF), rests, tempo,
 *       voice changes, volume, pan, LFO, repeats, and OPM register writes.
 */

import type { TrackerSong, TrackerFormat } from '@/engine/TrackerReplayer';
import type { Pattern, TrackerCell, ChannelData } from '@/types';
import type { InstrumentConfig, FurnaceConfig } from '@/types/instrument';
import { DEFAULT_FURNACE, DEFAULT_DRUMKIT } from '@/types/instrument';
import { encodeWav } from '@lib/import/WavEncoder';
import { fmDetuneFromRegister } from '@lib/furnace/fmOperatorModel';
import { mdxPdxNameFromHead } from './MDXPdxName';
import type { UADEPatternLayout } from '@/engine/uade/UADEPatternEncoder';

// ── Helpers ───────────────────────────────────────────────────────────────────

function emptyCell(): TrackerCell {
  return { note: 0, instrument: 0, volume: 0, effTyp: 0, eff: 0, effTyp2: 0, eff2: 0 };
}

function emptyPattern(id: string, name: string, numCh: number, rows: number): Pattern {
  return {
    id, name, length: rows,
    channels: Array.from({ length: numCh }, (_, i): ChannelData => ({
      id: `ch${i}`, name: i < 8 ? `FM ${String.fromCharCode(65 + i)}` : 'ADPCM',
      muted: false, solo: false, collapsed: false, volume: 100, pan: 0,
      instrumentId: null, color: null,
      rows: Array.from({ length: rows }, emptyCell),
      channelMeta: {
        importedFromMOD: false,
        originalIndex: i,
        channelType: 'synth',
        furnaceType: i < 8 ? 33 : undefined, // OPM chip type
        hardwareName: i < 8 ? 'YM2151' : 'OKI ADPCM',
        shortName: i < 8 ? String.fromCharCode(65 + i) : 'P',
      },
    })),
  };
}

/** Approximate Shift-JIS to ASCII (strips high bytes, keeps printable ASCII). */
function readShiftJISString(buf: Uint8Array, offset: number): { text: string; nextOff: number } {
  let text = '';
  let i = offset;
  while (i < buf.length) {
    const b = buf[i];
    if (b === 0x00) { i++; break; }
    // Single-byte ASCII printable range
    if (b >= 0x20 && b <= 0x7E) {
      text += String.fromCharCode(b);
      i++;
    } else if (b >= 0x81 && b <= 0x9F || b >= 0xE0 && b <= 0xEF) {
      // Double-byte Shift-JIS: skip both bytes, emit placeholder
      text += '?';
      i += 2;
    } else {
      i++;
    }
  }
  return { text: text.trim(), nextOff: i };
}

// ── YM2151 OPM Voice Data ─────────────────────────────────────────────────────

// OPM operator order: M1(0), C1(1), M2(2), C2(3) — register stride is 8

interface OPMVoice {
  algorithm: number;  // CON 0-7
  feedback: number;   // FL 0-7
  pms: number;        // PMS 0-7
  ams: number;        // AMS 0-3
  slotMask?: number;  // key-on mask, bits M1 C1 M2 C2 (written as 0x08 bits 3-6)
  operators: Array<{
    dt1: number;   // DT1 0-7
    mul: number;   // MUL 0-15
    tl: number;    // TL 0-127
    ks: number;    // KS 0-3
    ar: number;    // AR 0-31
    amsEn: number; // AMS-EN 0-1
    d1r: number;   // D1R 0-31
    dt2: number;   // DT2 0-3
    d2r: number;   // D2R 0-31
    d1l: number;   // D1L 0-15
    rr: number;    // RR 0-15
  }>;
}

function emptyOPMVoice(): OPMVoice {
  return {
    algorithm: 0, feedback: 0, pms: 0, ams: 0,
    operators: Array.from({ length: 4 }, () => ({
      dt1: 0, mul: 1, tl: 127, ks: 0, ar: 31, amsEn: 0,
      d1r: 0, dt2: 0, d2r: 0, d1l: 0, rr: 15,
    })),
  };
}

/** Extract OPM voice from a sequence of 0xFE register writes. */
function applyRegisterWrite(voice: OPMVoice, reg: number, data: number, ch: number): void {
  const chSlot = reg & 0x07;
  if (chSlot !== (ch & 0x07)) return; // Not for this channel

  const baseReg = reg & 0xF8;
  // Operator index from register range: 0x40/0x60/0x80/0xA0/0xC0/0xE0
  // Each operator is offset by 8: op0=+0, op1=+8, op2=+16, op3=+24
  // But within a base register, channel selects which of 8 channels
  const opFromReg = (reg: number): number => {
    // Registers 0x40-0x5F: stride 8 per operator for given channel
    // op = (reg - base - ch) / 8 is not right; MDX sends ch-specific regs
    // reg = base + op*8 + ch  =>  op = floor((reg & 0x18) >> 3)
    return (reg >> 3) & 3;
  };

  if (baseReg === 0x20 || (reg >= 0x20 && reg < 0x28)) {
    // RL/FB/CON
    voice.feedback = (data >> 3) & 0x07;
    voice.algorithm = data & 0x07;
  } else if (reg >= 0x38 && reg < 0x40) {
    // PMS/AMS
    voice.pms = (data >> 4) & 0x07;
    voice.ams = data & 0x03;
  } else if (reg >= 0x40 && reg < 0x60) {
    const op = opFromReg(reg);
    voice.operators[op].dt1 = (data >> 4) & 0x07;
    voice.operators[op].mul = data & 0x0F;
  } else if (reg >= 0x60 && reg < 0x80) {
    const op = opFromReg(reg);
    voice.operators[op].tl = data & 0x7F;
  } else if (reg >= 0x80 && reg < 0xA0) {
    const op = opFromReg(reg);
    voice.operators[op].ks = (data >> 6) & 0x03;
    voice.operators[op].ar = data & 0x1F;
  } else if (reg >= 0xA0 && reg < 0xC0) {
    const op = opFromReg(reg);
    voice.operators[op].amsEn = (data >> 7) & 0x01;
    voice.operators[op].d1r = data & 0x1F;
  } else if (reg >= 0xC0 && reg < 0xE0) {
    const op = opFromReg(reg);
    voice.operators[op].dt2 = (data >> 6) & 0x03;
    voice.operators[op].d2r = data & 0x1F;
  } else if (reg >= 0xE0) {
    const op = opFromReg(reg);
    voice.operators[op].d1l = (data >> 4) & 0x0F;
    voice.operators[op].rr = data & 0x0F;
  }
}

// ── MDX Channel Event Types ───────────────────────────────────────────────────

interface MDXNoteEvent {
  type: 'note';
  tick: number;
  note: number;     // MIDI note 1-96 (0 = rest)
  duration: number; // in ticks
  voice: number;    // current voice/tone number
  volume: number;   // current volume 0-15
  offset: number;   // file offset of the 0x80-0xDF note byte (the byte a pitch edit rewrites); -1 = above the grid
  pos: number;      // file offset of the note byte (always, also above the grid)
  tieCmd: number;   // index in cmds of the F7 before this note (its key-off is skipped, it ties on); -1 = none
  ties: number[];   // ticks where merged F7-tied note bytes start (the source split, kept on re-emit)
}

interface MDXTempoEvent {
  type: 'tempo';
  tick: number;
  tempo: number;    // raw MDX tempo value
}

type MDXEvent = MDXNoteEvent | MDXTempoEvent;

// ── Channel Command Parser ────────────────────────────────────────────────────

interface ChannelParseResult {
  events: MDXEvent[];
  totalTicks: number;
  voiceRegisters: Map<number, OPMVoice>; // voice number → extracted OPM voice
  loopTick: number; // tick where loop-back occurs (-1 if none)
  /** Non-note commands in execution order (repeats F6/F5/F4 and the F1 end left out): what a re-emit keeps at its tick. */
  cmds: { tick: number; pos: number; len: number }[];
  endPos: number;  // file offset of the F1 data-end command; -1 when the track stops on an unknown command
  loopPos: number; // F1 loop target file offset; -1 = no loop
}

// Command layout per MDXmini mdxmml_ym2151.c (vendored, wasm/chip-players/mdxmini-wasm/src): 0x00-0x7F rest (n+1
// ticks), 0x80-0xDF note (0x80 = o0 d+) + 1 duration byte, 0xE7-0xFF control commands with big-endian 16-bit operands.
function parseChannel(buf: Uint8Array, startOffset: number, channelIdx: number): ChannelParseResult {
  const events: MDXEvent[] = [];
  const voiceRegisters = new Map<number, OPMVoice>();
  let pos = startOffset;
  let tick = 0;
  let currentVoice = 0;
  let currentVolume = 8;
  let loopTick = -1;
  const cmds: ChannelParseResult['cmds'] = [];
  // Tick each command offset was first reached at, so the F1 loop target maps to a tick.
  const tickAt = new Map<number, number>();

  // For OPM register write tracking
  let currentRegVoice = emptyOPMVoice();
  let lastVoiceFromRegs = -1; // track when register writes define a voice

  // MXDRV repeat counters, one per nesting level (F6 sets, F5 decrements, F4 leaves on the last pass).
  const loopCounters: number[] = [];
  // F7 then a note skips that note's key-off (MDXmini do_quantize: gate = count + 2); a same-pitch note right after it
  // is the same sustained note (MML c4&c4), so it extends the event and its F7 is no command of its own.
  let tieCmd = -1;
  let lastNote: MDXNoteEvent | null = null;
  const consumed = new Set<number>();
  const keep = (): ChannelParseResult['cmds'] => cmds.filter((_, i) => !consumed.has(i));

  const at = (i: number): number => (i < buf.length ? buf[i] : 0);
  const s16 = (i: number): number => { const v = (at(i) << 8) | at(i + 1); return v >= 0x8000 ? v - 0x10000 : v; };

  let safety = 0;
  const MAX_COMMANDS = 500000;

  while (pos < buf.length && safety++ < MAX_COMMANDS) {
    if (!tickAt.has(pos)) tickAt.set(pos, tick);
    const cmd = buf[pos];

    if (cmd <= 0x7F) { tick += cmd + 1; pos += 1; tieCmd = -1; continue; } // rest (its note_off clears the F7 flag)

    if (cmd <= 0xDF) { // note
      const dur = at(pos + 1) + 1;
      const midiNote = cmd - 0x80 + MDX_NOTE_BASE;
      const prev = lastNote as MDXNoteEvent | null; // cast: TS loses the loop reassignment and narrows to null
      if (prev && channelIdx < 8 && prev.tieCmd >= 0 && prev.tick + prev.duration === tick && buf[prev.pos] === cmd) {
        consumed.add(prev.tieCmd);
        prev.ties.push(tick);
        prev.duration += dur;
        prev.offset = -1; // spans several note bytes: edits go through rebuildMDXChannels
        prev.tieCmd = tieCmd;
        tieCmd = -1;
        tick += dur;
        pos += 2;
        continue;
      }
      lastNote = { type: 'note', tick, note: Math.min(96, midiNote), duration: dur, voice: currentVoice, volume: currentVolume,
        offset: midiNote <= 96 ? pos : -1, pos, tieCmd, ties: [] };
      events.push(lastNote);
      tieCmd = -1;
      tick += dur;
      pos += 2;
      continue;
    }

    let follower: number;
    switch (cmd) {
      case 0xFF: events.push({ type: 'tempo', tick, tempo: at(pos + 1) }); follower = 1; break;
      case 0xFE: { // OPM register write
        const reg = at(pos + 1);
        applyRegisterWrite(currentRegVoice, reg, at(pos + 2), channelIdx & 0x07);
        if (reg >= 0xE0) {
          lastVoiceFromRegs++;
          voiceRegisters.set(lastVoiceFromRegs, { ...currentRegVoice, operators: currentRegVoice.operators.map(op => ({ ...op })) });
        }
        follower = 2;
        break;
      }
      case 0xFD:
        currentVoice = at(pos + 1);
        if (!voiceRegisters.has(currentVoice)) voiceRegisters.set(currentVoice, emptyOPMVoice());
        currentRegVoice = emptyOPMVoice();
        follower = 1;
        break;
      case 0xFB: { const v = at(pos + 1); if (v < 0x80) currentVolume = v & 0x0F; follower = 1; break; }
      case 0xFA: if (currentVolume > 0) currentVolume--; follower = 0; break;
      case 0xF9: if (currentVolume < 15) currentVolume++; follower = 0; break;
      case 0xF6: loopCounters.push(at(pos + 1)); follower = 2; break;
      case 0xF5: { // repeat end: jump back by the signed offset until the counter runs out
        const top = loopCounters.length - 1;
        if (top >= 0 && --loopCounters[top] > 0) { pos = pos + 3 + s16(pos + 1); continue; }
        loopCounters.pop();
        follower = 2;
        break;
      }
      case 0xF4: { // repeat break: leave on the last pass, past the matching F5
        const top = loopCounters.length - 1;
        if (top >= 0 && loopCounters[top] === 1) { loopCounters.pop(); pos = pos + 5 + s16(pos + 1); continue; }
        follower = 2;
        break;
      }
      case 0xF1: { // data end: 00 = stop; otherwise a loop back to the signed offset
        const loopPos = at(pos + 1) !== 0x00 ? pos + 3 + s16(pos + 1) : -1;
        if (loopPos >= 0) loopTick = tickAt.get(loopPos) ?? tick;
        return { events, totalTicks: tick, voiceRegisters, loopTick, cmds: keep(), endPos: pos, loopPos };
      }
      case 0xFC: case 0xF8: case 0xF0: case 0xEF: case 0xED: case 0xE9: follower = 1; break;
      case 0xF7: tieCmd = cmds.length; follower = 0; break;
      case 0xEE: case 0xE8: follower = 0; break;
      case 0xF3: case 0xF2: follower = 2; break;
      case 0xEC: case 0xEB: case 0xEA: follower = at(pos + 1) === 0x80 || at(pos + 1) === 0x81 ? 1 : 5; break;
      case 0xE7: follower = at(pos + 1) === 0x00 ? 1 : 2; break;
      default: return { events, totalTicks: tick, voiceRegisters, loopTick, cmds: keep(), endPos: -1, loopPos: -1 }; // MDXmini stops the track
    }
    if (cmd < 0xF4 || cmd > 0xF6) cmds.push({ tick, pos, len: 1 + follower });
    pos += 1 + follower;
  }

  return { events, totalTicks: tick, voiceRegisters, loopTick, cmds: keep(), endPos: -1, loopPos: -1 };
}

/**
 * Voice block at voiceDataOffset, as MDXmini mdx_get_voice_parameter (mdxfile.c) reads it: 27 bytes per voice:
 * number, FL/CON, slot mask, then 4 bytes each of DT1/MUL, TL, KS/AR, AME/D1R, DT2/D2R, D1L/RR in register slot
 * order (slot i at 0x40 + ch + i*8). Voice numbers are what @n (0xFD) selects.
 */
function parseVoiceBlock(buf: Uint8Array, offset: number): Map<number, OPMVoice> {
  const voices = new Map<number, OPMVoice>();
  for (let p = offset; buf.length - p >= 27; p += 27) {
    const v = emptyOPMVoice();
    v.feedback = (buf[p + 1] >> 3) & 7;
    v.algorithm = buf[p + 1] & 7;
    v.slotMask = buf[p + 2];
    v.operators.forEach((op, i) => {
      const b = (k: number): number => buf[p + 3 + k * 4 + i];
      op.dt1 = (b(0) >> 4) & 7; op.mul = b(0) & 0x0F;
      op.tl = b(1) & 0x7F;
      op.ks = (b(2) >> 6) & 3; op.ar = b(2) & 0x1F;
      op.amsEn = (b(3) >> 7) & 1; op.d1r = b(3) & 0x1F;
      op.dt2 = (b(4) >> 6) & 3; op.d2r = b(4) & 0x1F;
      op.d1l = (b(5) >> 4) & 0x0F; op.rr = b(5) & 0x0F;
    });
    voices.set(buf[p], v);
  }
  return voices;
}

// ── Voice → Instrument Conversion ─────────────────────────────────────────────

function opmVoiceToInstrument(voice: OPMVoice, id: number, name: string): InstrumentConfig {
  const ops = voice.operators.map((op, i) => ({
    ...DEFAULT_FURNACE.operators[i],
    // operators[i] is register slot i (M1 M2 C1 C2); the key-on mask orders them M1 C1 M2 C2.
    enabled: ((voice.slotMask ?? 0x0F) >> [0, 2, 1, 3][i] & 1) === 1,
    mult: op.mul,
    tl: op.tl,
    ar: op.ar,
    dr: op.d1r,
    d2r: op.d2r,
    sl: op.d1l,
    rr: op.rr,
    dt: fmDetuneFromRegister(op.dt1),
    dt2: op.dt2,
    rs: op.ks,
    am: op.amsEn === 1,
  }));

  const furnace: FurnaceConfig = {
    ...DEFAULT_FURNACE,
    chipType: 33, // OPM
    algorithm: voice.algorithm,
    feedback: voice.feedback,
    fms: voice.pms,
    ams: voice.ams,
    ops: 4,
    operators: ops,
  };

  return {
    id, name, type: 'synth', synthType: 'FurnaceOPM',
    furnace, effects: [], volume: 0, pan: 0,
  };
}

// ── MDX Tempo → BPM ──────────────────────────────────────────────────────────

/** MDX tempo value to BPM, at `ticksPerBeat` ticks to the beat. MDX uses OPM Timer-B. */
function mdxTempoToBPM(tempoVal: number, ticksPerBeat: number): number {
  // Timer-B period = (256 - tempoVal) * 1024 / 4MHz = (256 - tempoVal) * 256µs
  // Tick rate = 4000000 / (1024 * (256 - tempoVal))
  // BPM = tickRate / ticksPerBeat * 60
  const divisor = 256 - (tempoVal & 0xFF);
  if (divisor <= 0) return 120;
  const tickRate = 4000000 / (1024 * divisor);
  return Math.round(tickRate / ticksPerBeat * 60);
}

// ── Timeline → Rows ───────────────────────────────────────────────────────────

// Ticks per grid row: the coarsest of these that gives every note of a track its own row (a second note sharing a row
// had no cell to edit). 12 = 4 rows per 48-tick beat at tracker speed 6; speed = ticks per row / 2 keeps the row time.
// shortcut: notes under 2 ticks apart still share a row (first one shown); upgrade to 1 tick per row with BPM x2 if seen.
const TICKS_PER_ROW_CHOICES = [12, 6, 4, 2];
const LONGEST_STEP = 48;
const MAX_PATTERN_ROWS = 64;
const MAX_PATTERNS = 256;

/**
 * The song's own step (owner 2026-12-23): the longest tick count that every note of every track starts on a multiple of,
 * as the player counts ticks. Null when 12-tick rows already hold every note on a row, or when the step is shorter than
 * such a row or longer than a beat: those songs keep the choices above.
 */
function ownStep(noteLists: readonly MDXNoteEvent[][]): number | null {
  let step = 0;
  for (const notes of noteLists) for (const n of notes) for (let rest = n.tick; rest > 0;) [step, rest] = [rest, step % rest];
  return step > 12 && step <= LONGEST_STEP && step % 12 !== 0 ? step : null;
}

function eventsToPatterns(
  channelResults: ChannelParseResult[],
  numChannels: number,
): { patterns: Pattern[]; bpm: number; noteOffsets: Map<string, number>; voiceToInst: Map<number, number>; bankToInst: Map<number, number>; speed: number; ticksPerRow: number } {
  // `${pattern}:${row}:${channel}` -> file offset of the note byte shown in that cell (the MDX layout's cell address).
  const noteOffsets = new Map<string, number>();
  const noteLists = channelResults.map((c) => c.events.filter((e): e is MDXNoteEvent => e.type === 'note'));
  const own = ownStep(noteLists);
  const TICKS_PER_ROW = own ?? TICKS_PER_ROW_CHOICES.find((t) =>
    noteLists.every((ns) => new Set(ns.map((n) => Math.floor(n.tick / t))).size === ns.length)) ?? 2;
  // Four rows of the song's own step are its beat, at speed 6; the other rows keep the 48-tick beat. Both last their ticks.
  const speed = own ? 6 : TICKS_PER_ROW / 2;
  const ticksPerBeat = own ? own * 4 : 48;

  // Find first tempo event for initial BPM
  let bpm = 120;
  for (const ch of channelResults) {
    for (const ev of ch.events) {
      if (ev.type === 'tempo') {
        bpm = mdxTempoToBPM(ev.tempo, ticksPerBeat);
        break;
      }
    }
    if (bpm !== 120) break;
  }

  // A note byte reached more than once (inside an F6/F5 repeat) sounds on several rows: an in-place pitch edit would
  // change every pass, so those cells get no address and their edits re-emit the track unrolled (rebuildMDXChannels).
  const posCount = noteLists.map((ns) => ns.reduce((m, n) => m.set(n.pos, (m.get(n.pos) ?? 0) + 1), new Map<number, number>()));

  // Find total ticks across all channels
  const maxTicks = Math.max(1, ...channelResults.map(c => c.totalTicks));
  const totalRows = Math.min(
    MAX_PATTERN_ROWS * MAX_PATTERNS,
    Math.ceil(maxTicks / TICKS_PER_ROW),
  );

  // Build instrument assignment: each FM voice @n maps to an instrument index. On tracks past 8 (ADPCM / PCM8) @n is
  // a PDX bank, not a voice (MDXmini set_voice; the note picks the tone in that bank), so banks get their own
  // instruments, numbered after the FM ones (the default OPM instrument takes id 1 when no voice is used).
  const usedVoices = new Set<number>();
  const usedBanks = new Set<number>();
  channelResults.forEach((ch, chIdx) => {
    for (const ev of ch.events) if (ev.type === 'note') (chIdx < 8 ? usedVoices : usedBanks).add(ev.voice);
  });
  const voiceToInst = new Map([...usedVoices].sort((a, b) => a - b).map((v, i) => [v, i + 1]));
  const firstBankInst = Math.max(1, voiceToInst.size) + 1;
  const bankToInst = new Map([...usedBanks].sort((a, b) => a - b).map((v, i) => [v, firstBankInst + i]));

  // Split into 64-row patterns
  const numPatterns = Math.max(1, Math.ceil(totalRows / MAX_PATTERN_ROWS));
  const patterns: Pattern[] = [];

  for (let p = 0; p < numPatterns && p < MAX_PATTERNS; p++) {
    const patRows = Math.min(MAX_PATTERN_ROWS, totalRows - p * MAX_PATTERN_ROWS);
    const pat = emptyPattern(`p${p}`, `Pattern ${p}`, numChannels, patRows);

    for (let chIdx = 0; chIdx < numChannels && chIdx < channelResults.length; chIdx++) {
      const chResult = channelResults[chIdx];
      const chNotes = noteLists[chIdx];
      // Notes first, then note-offs only where a rest follows: a note-off placed first hid the next note whenever a
      // note ended on the row the next one starts on.
      for (const ev of chNotes) {
        const row = Math.floor(ev.tick / TICKS_PER_ROW);
        const patIdx = Math.floor(row / MAX_PATTERN_ROWS);
        if (patIdx !== p) continue;
        const localRow = row - p * MAX_PATTERN_ROWS;
        if (localRow < 0 || localRow >= patRows) continue;

        const cell = pat.channels[chIdx].rows[localRow];
        if (cell.note === 0 && ev.note > 0) {
          cell.note = ev.note;
          if (ev.offset >= 0 && posCount[chIdx].get(ev.pos) === 1) noteOffsets.set(`${p}:${localRow}:${chIdx}`, ev.offset);
          cell.instrument = (chIdx < 8 ? voiceToInst.get(ev.voice) : bankToInst.get(ev.voice)) ?? 1;
          // Volume: MDX 0-15 → tracker 0x10-0x50 (volume column)
          if (ev.volume < 15) {
            cell.volume = 0x10 + Math.round(ev.volume * (0x40 / 15));
          }
        }
      }
      chNotes.forEach((ev, i) => {
        if (ev.tick + ev.duration >= (chNotes[i + 1]?.tick ?? Infinity)) return;
        const localRow = Math.floor(ev.tick / TICKS_PER_ROW) - p * MAX_PATTERN_ROWS;
        // A rest follows: note-off on the row the note stops (also across a pattern boundary).
        const offRow = Math.floor((ev.tick + ev.duration) / TICKS_PER_ROW);
        const offPatIdx = Math.floor(offRow / MAX_PATTERN_ROWS);
        if (offPatIdx === p) {
          const offLocalRow = offRow - p * MAX_PATTERN_ROWS;
          if (offLocalRow > localRow && offLocalRow < patRows) {
            const offCell = pat.channels[chIdx].rows[offLocalRow];
            if (offCell.note === 0) {
              offCell.note = 97; // note off
            }
          }
        }
      });

      // Place tempo changes as Fxx effects
      for (const ev of chResult.events) {
        if (ev.type !== 'tempo') continue;
        const row = Math.floor(ev.tick / TICKS_PER_ROW);
        const patIdx = Math.floor(row / MAX_PATTERN_ROWS);
        if (patIdx !== p) continue;
        const localRow = row - p * MAX_PATTERN_ROWS;
        if (localRow < 0 || localRow >= patRows) continue;
        // Only place tempo on channel 0
        if (chIdx === 0) {
          const cell = pat.channels[0].rows[localRow];
          const newBpm = Math.min(255, mdxTempoToBPM(ev.tempo, ticksPerBeat));
          if (cell.effTyp === 0) {
            cell.effTyp = 0x0F; // Fxx = set speed/BPM
            cell.eff = newBpm;
          }
        }
      }
    }

    patterns.push(pat);
  }

  if (patterns.length === 0) {
    patterns.push(emptyPattern('p0', 'Pattern 0', numChannels, 64));
  }

  return { patterns, bpm, noteOffsets, voiceToInst, bankToInst, speed, ticksPerRow: TICKS_PER_ROW };
}

// grid note = MML note number + 4: 0x80 is o0 d+ (D#-0 = grid 4), so MML o4c lands on C-4 (typed-note rule; no tracker
// editor, so no transpose is folded in). o8 c..d (0xDD-0xDF) sit above grid B-7 and get no cell address.
const MDX_NOTE_BASE = 4;

/**
 * MDX cell address: one byte, the 0x80-0xDF note command that sounded on the row. A pitch edit rewrites that byte in
 * place (duration and every other byte kept), so unedited export is the source file and an edit is byte-exact elsewhere.
 * Rows without a note byte (new note on an empty row, delete, note-off/duration) go through rebuildMDXChannels, which
 * re-emits that track's stream (the 'mdx' export route runs it after the in-place pass).
 */
function mdxLayout(noteOffsets: Map<string, number>, numChannels: number, numPatterns: number, moduleSize: number): UADEPatternLayout {
  return {
    formatId: 'mdx',
    patternDataFileOffset: 0,
    bytesPerCell: 1,
    rowsPerPattern: MAX_PATTERN_ROWS,
    numChannels,
    numPatterns,
    moduleSize,
    encodeOverStored: true,
    encodeCell: (cell, stored) => {
      const v = (cell.note ?? 0) - MDX_NOTE_BASE;
      return v >= 0 && v <= 0x5F ? new Uint8Array([0x80 + v]) : (stored ?? new Uint8Array(1));
    },
    decodeCell: (bytes) => ({ ...emptyCell(), note: bytes[0] >= 0x80 && bytes[0] <= 0xDF ? Math.min(96, bytes[0] - 0x80 + MDX_NOTE_BASE) : 0 }),
    getCellFileOffset: (pattern, row, channel) => noteOffsets.get(`${pattern}:${row}:${channel}`) ?? -1,
  };
}

// ── Header Parsing ────────────────────────────────────────────────────────────

interface MDXHeader {
  title: string;
  pdxFilename: string;
  voiceDataOffset: number; // absolute file offset of the voice block
  channelStarts: number[]; // absolute file offset of each track's command stream
  numChannels: number;
  tableBase: number; // file offset of the offset table (the voice offset, then one per track), all relative to it
}

/**
 * Header as MDXmini mdxfile.c reads it: title up to 0D 0A 1A, PDX name up to 00, then (base = next byte) a big-endian
 * voice-block offset and one big-endian offset per track, all relative to base. 9 tracks (8 FM + ADPCM), or 16 when
 * track A starts with E8 (PCM8 mode). Returns null when the file does not have that shape.
 */
function parseHeader(buf: Uint8Array): MDXHeader | null {
  let titleEnd = -1;
  for (let i = 0; i + 2 < buf.length; i++) {
    if (buf[i] === 0x0D && buf[i + 1] === 0x0A && buf[i + 2] === 0x1A) { titleEnd = i; break; }
  }
  if (titleEnd < 0) return null;
  let pos = titleEnd + 3;
  let pdxFilename = '';
  while (pos < buf.length && buf[pos] !== 0x00) pdxFilename += String.fromCharCode(buf[pos++]);
  const base = pos + 1;
  const be16 = (i: number): number => (buf[i] << 8) | buf[i + 1];
  if (base + 4 > buf.length) return null;
  const voiceDataOffset = base + be16(base);
  const first = base + be16(base + 2);
  if (voiceDataOffset > buf.length || first >= buf.length) return null;
  const numChannels = buf[first] === 0xE8 ? 16 : 9;
  if (base + 2 + numChannels * 2 > buf.length) return null;
  const channelStarts: number[] = [];
  for (let i = 0; i < numChannels; i++) {
    const off = base + be16(base + 2 + i * 2);
    if (off > buf.length) return null;
    channelStarts.push(off);
  }
  return { title: readShiftJISString(buf.subarray(0, titleEnd), 0).text, pdxFilename: pdxFilename.trim(), voiceDataOffset, channelStarts, numChannels, tableBase: base };
}

// ── Public API ────────────────────────────────────────────────────────────────

/** Check if a buffer looks like an MDX file (no magic number: the header shape MDXmini accepts). */
export function isMDXFormat(buffer: ArrayBuffer): boolean {
  return parseHeader(new Uint8Array(buffer)) !== null;
}

/** Parse an MDX file into a TrackerSong with native note data. */
/** PDX tone index (bank * 96 + note, as MDXmini note_on) -> 16-bit PCM, from decodePdxTones (MDXPdxWasm.ts). */
export type PdxTones = ReadonlyMap<number, Int16Array>;

const PDX_TONES_PER_BANK = 96;
// shortcut: PCM8's default ADPCM rate (frequency 4); a track that changes rate with 0xED plays its tones at that rate instead.
const PDX_SAMPLE_RATE = 15625;

/** The bank's PDX tones as a drum kit: tone t sits on the grid note MDXmini plays it for (t + MDX_NOTE_BASE). */
function pdxBankDrumKit(tones: PdxTones, bank: number): InstrumentConfig['drumKit'] | null {
  const keymap: NonNullable<InstrumentConfig['drumKit']>['keymap'] = [];
  for (let t = 0; t < PDX_TONES_PER_BANK; t++) {
    const pcm = tones.get(bank * PDX_TONES_PER_BANK + t);
    if (!pcm || pcm.length === 0) continue;
    const midi = t + MDX_NOTE_BASE + 11; // DrumKitSynth: grid note n plays MIDI n + 11
    const sampleUrl = encodeWav({ name: '', sampleRate: PDX_SAMPLE_RATE, channels: 1, bitDepth: 16, pcmData: Float32Array.from(pcm, (v) => v / 32768) });
    keymap.push({ id: `pdx-${bank}-${t}`, noteStart: midi, noteEnd: midi, sampleId: `pdx-${bank}-${t}`, sampleUrl,
      pitchOffset: 0, fineTune: 0, volumeOffset: 0, panOffset: 0 });
  }
  return keymap.length > 0 ? { ...DEFAULT_DRUMKIT, keymap } : null;
}

/** The PDX file the MDX header names ('' when the song uses none), '.pdx' added when the name has no extension. */
export function mdxPdxFilename(buffer: ArrayBuffer): string {
  return mdxPdxNameFromHead(new Uint8Array(buffer));
}

/** The grid's clock in MDXmini ticks: the length of a row, and where the longest track (the grid's length) ends and loops to (-1 = no loop). */
export function mdxGridClock(buffer: ArrayBuffer): { ticksPerRow: number; endTick: number; loopTick: number } | null {
  const buf = new Uint8Array(buffer);
  const header = parseHeader(buf);
  if (!header) return null;
  const tracks = header.channelStarts.map((start, ch) => parseChannel(buf, start, ch));
  const longest = tracks.reduce((a, b) => (b.totalTicks > a.totalTicks ? b : a));
  return { ticksPerRow: eventsToPatterns(tracks, header.numChannels).ticksPerRow, endTick: longest.totalTicks, loopTick: longest.loopTick };
}

/** `pdxData`: the PDX file's bytes, kept with the song so mdxmini plays the ADPCM tracks (and save/reload keeps them). */
export function parseMDXFile(buffer: ArrayBuffer, pdxTones?: PdxTones, pdxData?: ArrayBuffer): TrackerSong {
  const buf = new Uint8Array(buffer);
  const header = parseHeader(buf);
  if (!header) throw new Error('Not an MDX file (no 0D 0A 1A title end or bad track offsets)');
  const { title, channelStarts, numChannels } = header;

  // Parse each channel's command stream
  const channelResults: ChannelParseResult[] = channelStarts.map((start, ch) => parseChannel(buf, start, ch));

  // Convert timeline events to tracker patterns
  const { patterns, bpm, noteOffsets, voiceToInst, bankToInst, speed, ticksPerRow } = eventsToPatterns(channelResults, numChannels);

  // Instruments stay nameless: the file stores no names.
  // One instrument per voice the song selects, patch from the voice block (what MDXmini plays).
  const voiceBlock = parseVoiceBlock(buf, header.voiceDataOffset);
  const instruments: InstrumentConfig[] = [...voiceToInst].map(([voiceNum, instId]) =>
    opmVoiceToInstrument(voiceBlock.get(voiceNum) ?? emptyOPMVoice(), instId, ''));

  // If no voices were extracted, create a default OPM instrument
  if (instruments.length === 0) {
    instruments.push({
      id: 1, name: '', type: 'synth', synthType: 'FurnaceOPM',
      furnace: { ...DEFAULT_FURNACE, chipType: 33, ops: 4 } as FurnaceConfig,
      effects: [], volume: 0, pan: 0,
    });
  }

  // ADPCM instruments, one per PDX bank the PCM tracks select (ids from bankToInst, so cells and list agree).
  if (numChannels > 8) {
    const banks = bankToInst.size > 0 ? [...bankToInst] : [[0, instruments.length + 1]];
    for (const [bank, id] of banks) {
      // With the PDX the bank's tones play from the keyboard; without it the FM placeholder stays.
      const drumKit = pdxTones ? pdxBankDrumKit(pdxTones, bank) : null;
      if (drumKit) {
        instruments.push({ id, name: '', type: 'sample', synthType: 'DrumKit', drumKit, effects: [], volume: 0, pan: 0 });
        continue;
      }
      instruments.push({
        id,
        name: '',
        type: 'synth',
        synthType: 'FurnaceOPM', // closest available
        furnace: { ...DEFAULT_FURNACE, chipType: 33, ops: 4 } as FurnaceConfig,
        effects: [], volume: 0, pan: 0,
      });
    }
  }

  // Detect loop point
  const loopTick = Math.max(...channelResults.map(c => c.loopTick));
  let restartPosition = 0;
  if (loopTick > 0) {
    const loopRow = Math.floor(loopTick / ticksPerRow);
    restartPosition = Math.min(
      patterns.length - 1,
      Math.floor(loopRow / MAX_PATTERN_ROWS),
    );
  }

  const songPositions = patterns.map((_, i) => i);

  return {
    name: title || 'Untitled MDX',
    format: 'MDX' as TrackerFormat,
    patterns,
    instruments,
    songPositions,
    songLength: patterns.length,
    restartPosition,
    numChannels,
    initialSpeed: speed,
    initialBPM: bpm,
    mdxminiFileData: buffer.slice(0),
    mdxPdxData: pdxData?.slice(0),
    uadePatternLayout: mdxLayout(noteOffsets, numChannels, patterns.length, buf.length),
  };
}

// ── Structural edits: re-emit an edited track's command stream ────────────────

export interface MDXRebuildResult {
  bytes: Uint8Array;
  rebuilt: number[]; // channels whose stream was re-emitted
  refused: { channel: number; reason: string }[];
  /** Note-offs with no sounding note before them: MDX has no stand-alone key-off, so they are not written. */
  droppedOffs: { channel: number; row: number }[];
}

const isNote = (n: number): boolean => n > 0 && n <= 96;

/**
 * Re-emit each track whose grid has a structural edit (a note on a row with no note byte, a deleted note, a moved or
 * added note-off) from the source parse plus the grid: non-note commands stay at their ticks, untouched notes keep
 * their bytes and step length, rests are regenerated, the F1 loop offset and the header offset table are recomputed.
 * Repeats (F6/F5/F4) in a rebuilt track are unrolled (same playback, longer stream). Tracks with only pitch edits on
 * note bytes are left alone: patchModuleByLayout writes those in place. `target` is the in-place-patched module.
 */
export function rebuildMDXChannels(source: Uint8Array, target: Uint8Array, patterns: readonly Pattern[]): MDXRebuildResult {
  const header = parseHeader(source);
  if (!header) return { bytes: target, rebuilt: [], refused: [], droppedOffs: [] };
  const results = header.channelStarts.map((start, ch) => parseChannel(source, start, ch));
  const { patterns: base, ticksPerRow: TICKS_PER_ROW, noteOffsets } = eventsToPatterns(results, header.numChannels);
  const flat = (pats: readonly Pattern[], ch: number): number[] =>
    pats.flatMap((p) => (p.channels[ch]?.rows ?? []).map((r) => r.note ?? 0));
  const songTicks = Math.max(0, ...results.map((r) => r.totalTicks));
  const refused: MDXRebuildResult['refused'] = [];
  const droppedOffs: MDXRebuildResult['droppedOffs'] = [];
  const rebuilt: number[] = [];
  let bytes = target;
  const { tableBase } = header;

  // Highest stream first, so a splice never moves a range still to be rebuilt.
  const order = header.channelStarts.map((s, ch) => ({ s, ch })).sort((a, b) => b.s - a.s).map((o) => o.ch);
  for (const ch of order) {
    const cur = flat(patterns, ch);
    const old = flat(base, ch);
    // A pitch change is patched in place only where its cell has a note byte; others (repeat passes, F7-tied notes) re-emit.
    const hasByte = (r: number): boolean => noteOffsets.has(`${Math.floor(r / MAX_PATTERN_ROWS)}:${r % MAX_PATTERN_ROWS}:${ch}`);
    const structural = cur.some((n, r) => n !== (old[r] ?? 0) && !(isNote(n) && isNote(old[r] ?? 0) && hasByte(r)));
    if (!structural) continue;
    const res = results[ch];
    const start = header.channelStarts[ch];
    if (res.endPos < 0) { refused.push({ channel: ch, reason: 'track ends without an F1 data-end command' }); continue; }
    const end = res.endPos + 3;
    const shared = header.channelStarts.some((s, o) => o !== ch && s >= start && s < end) || (header.voiceDataOffset >= start && header.voiceDataOffset < end);
    if (shared) { refused.push({ channel: ch, reason: 'track stream shared with another track' }); continue; }

    // Note list from the source, then the grid's changes.
    type N = { start: number; end: number | null; byte: number; row: number; ties: number[] };
    const firstInRow = new Set<number>();
    const notes: N[] = [];
    for (const ev of res.events) {
      if (ev.type !== 'note') continue;
      const row = Math.floor(ev.tick / TICKS_PER_ROW);
      const visible = !firstInRow.has(row);
      firstInRow.add(row);
      const n: N = { start: ev.tick, end: ev.tick + ev.duration, byte: source[ev.pos], row, ties: ev.ties };
      if (visible && row < cur.length && cur[row] !== old[row]) {
        if (!isNote(cur[row])) continue; // deleted (or overwritten by a note-off)
        n.byte = 0x80 + Math.max(0, cur[row] - MDX_NOTE_BASE);
      }
      notes.push(n);
    }
    cur.forEach((n, row) => {
      if (isNote(n) && !isNote(old[row] ?? 0)) notes.push({ start: row * TICKS_PER_ROW, end: null, byte: 0x80 + Math.max(0, n - MDX_NOTE_BASE), row, ties: [] });
    });
    notes.sort((a, b) => a.start - b.start);
    const nextGrid = (g: number[], row: number): string => { for (let r = row + 1; r < g.length; r++) if (g[r]) return `${r}:${g[r] === 97 ? 'off' : 'note'}`; return 'none'; };
    const nextOff = (row: number): number => { for (let r = row + 1; r < cur.length; r++) { if (cur[r] === 97) return r * TICKS_PER_ROW; if (cur[r]) return Infinity; } return Infinity; };
    const fallback = Math.max(res.totalTicks, songTicks);
    notes.forEach((n, i) => {
      const nextStart = notes[i + 1]?.start ?? fallback;
      const lastInRow = notes[i + 1]?.row !== n.row;
      const touched = n.end === null || (lastInRow && nextGrid(cur, n.row) !== nextGrid(old, n.row));
      const e = touched ? Math.min(nextStart, nextOff(n.row)) : Math.min(n.end!, nextStart);
      n.end = Math.max(n.start + 1, e);
    });
    // An OFF whose previous filled cell is an OFF (or nothing) has no note to stop: it cannot be written.
    let sounding = false;
    cur.forEach((n, row) => {
      if (isNote(n)) sounding = true;
      else if (n === 97) { if (!sounding) droppedOffs.push({ channel: ch, row }); sounding = false; }
    });

    // Emit: commands at a tick go before a note at that tick; the loop target is a zero-length marker.
    const out: number[] = [];
    let cursor = 0;
    const restTo = (t: number): void => { while (cursor < t) { const step = Math.min(128, t - cursor); out.push(step - 1); cursor += step; } };
    const items = res.cmds.map((c) => ({ ...c, loop: false }));
    if (res.loopPos >= 0) {
      const at = items.findIndex((c) => c.tick > res.loopTick || (c.tick === res.loopTick && c.pos >= res.loopPos));
      items.splice(at < 0 ? items.length : at, 0, { tick: res.loopTick, pos: res.loopPos, len: 0, loop: true });
    }
    // A note crossing a command, the loop point or 256 ticks (one length byte) is split into pieces of the same pitch;
    // F7 before every piece but the last skips that piece's key-off, so it sounds as one note (parseChannel merges them).
    const cuts = items.map((c) => c.tick);
    const pieces: { start: number; end: number; byte: number; tie: boolean }[] = [];
    for (const n of notes) {
      let t = n.start;
      while (t < n.end!) {
        const cut = Math.min(n.end!, t + 256, ...[...cuts, ...n.ties].filter((c) => c > t && c < n.end!));
        pieces.push({ start: t, end: cut, byte: n.byte, tie: cut < n.end! });
        t = cut;
      }
    }
    const emit = (n: (typeof pieces)[number]): void => {
      restTo(n.start);
      if (n.tie) out.push(0xF7);
      out.push(n.byte, n.end - n.start - 1);
      cursor = n.end;
    };
    let loopAt = -1;
    let ni = 0;
    for (const c of items) {
      while (ni < pieces.length && pieces[ni].start < c.tick) emit(pieces[ni++]);
      restTo(c.tick);
      if (c.loop) loopAt = out.length;
      else for (let k = 0; k < c.len; k++) out.push(source[c.pos + k]);
    }
    for (; ni < pieces.length; ni++) emit(pieces[ni]);
    restTo(res.totalTicks);
    if (loopAt >= 0) { const off = loopAt - (out.length + 3); out.push(0xF1, (off >> 8) & 0xFF, off & 0xFF); }
    else out.push(source[res.endPos], source[res.endPos + 1], source[res.endPos + 2]);

    // Splice and move every header offset that points past this stream's start.
    const delta = out.length - (end - start);
    const next = new Uint8Array(bytes.length + delta);
    next.set(bytes.subarray(0, start));
    next.set(out, start);
    next.set(bytes.subarray(end), start + out.length);
    let overflow = false;
    for (let i = 0; i <= header.numChannels; i++) {
      const at = tableBase + i * 2;
      const abs = tableBase + ((next[at] << 8) | next[at + 1]);
      if (abs <= start) continue;
      const rel = abs + delta - tableBase;
      if (rel > 0xFFFF) { overflow = true; break; }
      next[at] = rel >> 8; next[at + 1] = rel & 0xFF;
    }
    if (overflow) { refused.push({ channel: ch, reason: 'module grows past the 64 KiB offset range' }); continue; }
    bytes = next;
    rebuilt.push(ch);
  }
  return { bytes, rebuilt, refused, droppedOffs };
}

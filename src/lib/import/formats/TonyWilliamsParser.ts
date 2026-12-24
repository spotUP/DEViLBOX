/**
 * TonyWilliamsParser.ts - Tony Williams (Sound Images, .tw) native import: tick grid + byte-exact
 * block carriers (docs/FORMAT_COMMAND_STREAM_GRID.md). UADE stays the player.
 */
import type { TrackerSong, TrackerFormat } from '@/engine/TrackerReplayer';
import type { InstrumentConfig } from '@/types';
import type { UADEVariablePatternLayout } from '@/engine/uade/UADEPatternEncoder';
import type { TrackerCell } from '@/types';
import { tonyWilliamsEncoder } from '@/engine/uade/encoders/TonyWilliamsEncoder';
import { walkTonyWilliams, twSongInfo, readTwBlock, twInstrLo, TW_GEN2_INSTR_ENTRY, type TwWalk } from './tonyWilliamsWalk';
import { buildTwGrid, TW_ROWS_PER_PATTERN } from './tonyWilliamsGrid';
import { createSamplerInstrument } from './AmigaUtils';

const TW_INSTR_ENTRY = 12;
/** Rate of the grid's C-2 at period 428, as every sibling sampler parser uses. */
const TW_SAMPLE_RATE = 8287;
const TW_C2_PERIOD = 428;

/**
 * One sample instrument per table entry a D0-DF command selects (id = entry + 1, the id the grid shows).
 * Entry: long sample ptr + word length (words), long loop ptr + word loop length (words); pointers are offsets from
 * the player's a5 (`base`). The sample plays once, then its loop: a loop that starts inside or right behind the sample
 * is kept and the instrument reaches to the loop's end. Any other loop (the shared silent-loop stub) means no loop.
 * Generation 2 entries are 16 bytes with the same first 12, and its driver plays the grid's C-2 at its own period.
 * The file carries no names, so none are invented.
 */
function buildTwSampleInstruments(bytes: Uint8Array, walk: TwWalk): InstrumentConfig[] {
  const { instrumentTable: table, pointerBase: base, cmds, dialect, periodAtC2 } = walk.info;
  const lo = twInstrLo(dialect);
  const entry = dialect === 2 ? TW_GEN2_INSTR_ENTRY : TW_INSTR_ENTRY;
  // The driver's own period goes in the detune (as Mark Cooksey's): a key plays the grid note's table period and takes no
  // pitch from the WAV rate, and a rate below 8000 Hz makes pcm8ToWAV resample, so the export wrote other PCM bytes.
  const detune = 1200 * Math.log2(TW_C2_PERIOD / (periodAtC2 || TW_C2_PERIOD));
  if (table < 0) return [];
  const used = new Set<number>();
  // from what the voices run, not from walk.blocks: a voice on its loop can select one there (narc-ingame1 song 1)
  for (const { cmd: { op, args } } of walk.events) {
    if (cmds?.get(op)?.instr) used.add(args[0] ?? 0);
    else if (op >= lo && op <= 0xdf && !cmds?.get(op)) used.add(op - lo);
  }
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const out: InstrumentConfig[] = [];
  for (const idx of [...used].sort((a, b) => a - b)) {
    const o = table + idx * entry;
    if (o + entry > bytes.length) continue;
    const ptr = base + view.getUint32(o);
    let len = view.getUint16(o + 4) * 2;
    const loopPtr = base + view.getUint32(o + 6);
    const loopLen = view.getUint16(o + 10) * 2;
    let loopStart = 0;
    let loopEnd = 0;
    if (len > 0 && loopLen > 2 && loopPtr >= ptr && loopPtr - ptr <= len) {
      loopStart = loopPtr - ptr;
      loopEnd = loopStart + loopLen;
      len = Math.max(len, loopEnd);
    }
    if (len === 0 || ptr + len > bytes.length) continue;
    const inst = createSamplerInstrument(idx + 1, '', bytes.slice(ptr, ptr + len), 64, TW_SAMPLE_RATE, loopStart, loopEnd);
    inst.sample!.detune = detune;
    // The generic chip-RAM sample path (chipRamSamplePatch.ts): PCM at `ptr` (len bytes allocated), and the table
    // entry's length / loop fields. The module base is UADE's to say at play time; file offsets are what the patch needs.
    inst.uadeChipRam = {
      moduleBase: 0, moduleSize: bytes.length, instrBase: ptr, instrSize: len,
      sections: { sampleOffset: ptr, lengthField: o + 4, loopPtrField: o + 6, loopLenField: o + 10, pointerBase: base },
    };
    out.push(inst);
  }
  return out;
}

export function isTonyWilliamsFormat(input: ArrayBuffer | Uint8Array): boolean {
  const b = input instanceof Uint8Array ? input : new Uint8Array(input);
  return twSongInfo(b, 0) !== null;
}

/** One carrier cell per stream command: cutoff = length, period/pan/resonance/eff/eff2 = bytes 0..4. */
function carrier(op: number, args: number[], len: number): TrackerCell {
  return {
    note: 0, instrument: 0, volume: 0, effTyp: 0, eff: args[2] ?? 0, effTyp2: 0, eff2: args[3] ?? 0,
    cutoff: len, period: op, pan: args[0] ?? 0, resonance: args[1] ?? 0,
  } as TrackerCell;
}

export async function parseTonyWilliamsFile(buffer: ArrayBuffer, filename: string, subsong = 0): Promise<TrackerSong> {
  const bytes = new Uint8Array(buffer);
  const walk = walkTonyWilliams(bytes, subsong);
  if (!walk) throw new Error('Not a Tony Williams module the walker understands');
  const grid = buildTwGrid(walk);
  const addrs = walk.blocks;
  const blockRows: TrackerCell[][] = [];
  const blockRawBytes: Uint8Array[] = [];
  const sizes: number[] = [];
  for (const a of addrs) {
    const cmds = readTwBlock(bytes, a, walk.info.dialect) ?? [];
    blockRows.push(cmds.map((c) => carrier(c.op, c.args, c.length)));
    const last = cmds[cmds.length - 1];
    const end = last ? last.offset + last.length : a;
    blockRawBytes.push(bytes.slice(a, end));
    sizes.push(end - a);
  }
  const instruments = buildTwSampleInstruments(bytes, walk);
  const baseName = filename.replace(/^.*\//, '').replace(/\.[^.]+$/, '');
  // Rows differ in length in two drivers: one sleeps through every fourth call (int ice hockey-2), so its tick n comes at call
  // n + floor(n / 3); Generation 2 adds 137 to an accumulator per call, from 249, and steps the voices at 250.
  const gen2 = walk.info.dialect === 2;
  const unevenRows = gen2 || walk.info.liveCalls === 3;
  const callOfStep = (step: number): number => {
    if (gen2) return Math.ceil((250 * step + 1) / 137) - 1;
    const tick = step * walk.info.speed;
    return walk.info.liveCalls === 3 ? tick + Math.floor(tick / 3) : tick;
  };
  const rowStart = (pattern: number, row: number): number => callOfStep(pattern * TW_ROWS_PER_PATTERN + row);
  const result: TrackerSong = {
    // Cells play by ProTracker periods (byte 0 = 856 = C-1, the player's table at 0x634): an Amiga-period format, as
    // the sibling command-stream parsers name it, so typing octave, key periods and replayer mode follow the periods.
    name: baseName, format: 'MOD' as TrackerFormat,
    patterns: grid.patterns, instruments, songPositions: grid.songPositions, songLength: grid.songPositions.length,
    restartPosition: 0, numChannels: walk.channels, initialSpeed: walk.info.speed, initialBPM: walk.info.bpm,
    // The player steps on its 50 Hz vertical-blank interrupt, not CIA-A Timer A (which stays 0 for TW), so the
    // playhead must follow UADE's player-interrupt count; without this the cursor never got an engine row.
    uadePlayerTickGrid: true,
    // The player's song restart spends one init frame before row 0 plays again: one pass is rows*speed+1 ticks,
    // so without the wrap every onset after a loop lands a tick late (a row late where it sits on the row's last frame).
    uadePassTicks: (gen2 ? callOfStep(walk.ticks) : walk.ticks * walk.info.speed) + 1,
    uadeEditableFileData: buffer.slice(0), uadeEditableFileName: filename,
  };
  const layout: UADEVariablePatternLayout = {
    rowTicks: unevenRows ? grid.patterns.map((p, pi) => p.channels[0]!.rows.map((_, r) => rowStart(pi, r + 1) - rowStart(pi, r))) : undefined,
    formatId: 'tonyWilliams', numChannels: walk.channels, numFilePatterns: addrs.length,
    rowsPerPattern: grid.patterns.map((p) => p.length), moduleSize: buffer.byteLength,
    encoder: tonyWilliamsEncoder, filePatternAddrs: addrs, filePatternSizes: sizes,
    trackMap: grid.blockAtStart.map((row) => row.map((a) => addrs.indexOf(a))),
    blockRows, blockRawBytes,
    playTranspose: (pattern, row, channel) => grid.transposeAt[channel]?.[pattern * TW_ROWS_PER_PATTERN + row] ?? 0,
  };
  (result as unknown as { uadeVariableLayout: UADEVariablePatternLayout }).uadeVariableLayout = layout;
  return result;
}

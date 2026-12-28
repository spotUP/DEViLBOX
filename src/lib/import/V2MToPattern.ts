/**
 * V2M to DEViLBOX Pattern Converter
 * 
 * Converts V2M note events to DEViLBOX tracker patterns.
 * Maps 16 V2M MIDI channels to DEViLBOX channels with V2 synths.
 */

import type { Pattern, ChannelData, TrackerCell } from '../../types/tracker';
import { getColumnField, setColumnField } from '../tracker/noteColumns';
import type { InstrumentConfig } from '../../types/instrument';
import { parseV2M, patchBytesToConfig, globalBytesToEffects, getV2MActiveChannels, getV2MDuration, programAt, v2mSpans } from './V2MParser';
import type { V2MFile } from './V2MParser';

/**
 * Options for V2M import
 */
export interface V2MImportOptions {
  /** Target rows per pattern (default: 64) */
  rowsPerPattern?: number;
  /** BPM to use instead of the file's own first tempo */
  bpm?: number;
  /** Speed/ticks per row (default: 6) */
  speed?: number;
  /** Whether to create instruments for each V2M patch */
  createInstruments?: boolean;
}

/**
 * Result of V2M import
 */
export interface V2MImportResult {
  patterns: Pattern[];
  instruments: InstrumentConfig[];
  globalEffects: ReturnType<typeof globalBytesToEffects>;
  bpm: number;
  speed: number;
  /** Original V2M data for reference */
  v2m: V2MFile;
}

/** Note byte minus grid note: byte 60 sounds at 130.8 Hz, which is C-3 (37). */
export const V2_NOTE_OFFSET = 23;
export const V2_ROWS_PER_BEAT = 4;
const NOTE_OFF = 97;

function setNote(cell: TrackerCell, col: number, note: number, instrument: number, volume: number): void {
  setColumnField(cell, col, 'note', note);
  setColumnField(cell, col, 'instrument', instrument);
  setColumnField(cell, col, 'volume', volume);
}

/** Bytes outside C-0 to B-7 show the nearest end of the grid; the exporter keeps the byte unless the cell is changed. */
function byteToNoteValue(byte: number): number {
  return Math.max(1, Math.min(96, byte - V2_NOTE_OFFSET));
}

/**
 * Create an empty tracker cell
 */
function emptyCell(): TrackerCell {
  return {
    note: 0,
    instrument: 0,
    volume: 0,
    effTyp: 0,
    eff: 0,
    effTyp2: 0,
    eff2: 0,
  };
}

/**
 * Create an empty channel
 */
function createChannel(id: string, name: string, numRows: number): ChannelData {
  const rows: TrackerCell[] = [];
  for (let r = 0; r < numRows; r++) {
    rows.push(emptyCell());
  }
  return {
    id,
    name,
    rows,
    muted: false,
    solo: false,
    collapsed: false,
    volume: 100,
    pan: 0,
    instrumentId: null,
    color: null,
    channelMeta: {
      importedFromMOD: false,
      channelType: 'synth',
    },
  };
}

/**
 * Create an empty pattern
 */
function createPattern(id: string, numRows: number, numChannels: number): Pattern {
  const channels: ChannelData[] = [];
  for (let c = 0; c < numChannels; c++) {
    channels.push(createChannel(`ch${c}`, `V2 Ch ${c + 1}`, numRows));
  }
  return {
    id,
    name: `Pattern ${id}`,
    length: numRows,
    channels,
  };
}

/**
 * Import V2M file into DEViLBOX format
 */
export function importV2M(data: ArrayBuffer, options: V2MImportOptions = {}): V2MImportResult {
  const {
    rowsPerPattern = 64,
    speed = 6,
    createInstruments = true,
  } = options;

  // Parse the V2M file
  const v2m = parseV2M(data);
  const startTempo = v2m.tempos.filter((t) => t.time === 0).pop();
  const bpm = options.bpm ?? 60e6 / (startTempo?.usecPerBeat ?? 500000);
  
  // Get active channels
  const activeChannels = getV2MActiveChannels(v2m);
  const numChannels = Math.max(activeChannels.length, 1);
  
  // Calculate timing
  // V2M timediv is ticks per beat
  const ticksPerRow = v2m.timediv / V2_ROWS_PER_BEAT * (speed / 6); // Adjusted for speed
  
  // Calculate total rows needed
  const totalTicks = v2m.maxTime;
  const totalRows = Math.floor(totalTicks / ticksPerRow) + 1;
  const numPatterns = Math.ceil(totalRows / rowsPerPattern);
  
  // Create channel mapping (V2M channel -> DEViLBOX channel)
  const channelMap = new Map<number, number>();
  activeChannels.forEach((v2mCh, idx) => {
    channelMap.set(v2mCh, idx);
  });
  
  // Create patterns
  const patterns: Pattern[] = [];
  for (let p = 0; p < numPatterns; p++) {
    patterns.push(createPattern(String(p), rowsPerPattern, numChannels));
  }
  
  // Process each active channel
  for (const v2mChannel of activeChannels) {
    const dbChannel = channelMap.get(v2mChannel)!;
    const channel = v2m.channels[v2mChannel];
    
    const cellAt = (row: number) => patterns[Math.floor(row / rowsPerPattern)]?.channels[dbChannel].rows[row % rowsPerPattern];
    const spans = v2mSpans(channel, ticksPerRow);

    for (const { on, row, col } of spans) {
      const cell = cellAt(row);
      if (!cell) continue;
      // Velocity to the volume column (0x10-0x50); empty = full
      const volume = on.velocity < 127 ? 0x10 + Math.round((on.velocity / 127) * 0x40) : 0;
      setNote(cell, col, byteToNoteValue(on.note), programAt(channel, on.time) + 1, volume);
    }
    // A note off shows in its note's column, unless another note starts there
    for (const { off, row, col } of spans) {
      const offRow = off ? Math.floor(off.time / ticksPerRow) : row;
      const cell = offRow > row ? cellAt(offRow) : undefined;
      if (cell && !getColumnField(cell, col, 'note')) setNote(cell, col, NOTE_OFF, 0, 0);
    }
    const noteCols = 1 + Math.max(0, ...spans.map((s) => s.col));
    if (noteCols > 1) for (const p of patterns) p.channels[dbChannel].channelMeta!.noteCols = noteCols;
  }

  // Tempo changes after the start
  for (const t of v2m.tempos) {
    const row = Math.floor(t.time / ticksPerRow);
    const cell = t.time > 0 ? patterns[Math.floor(row / rowsPerPattern)]?.channels[0].rows[row % rowsPerPattern] : undefined;
    if (cell) { cell.effTyp = 0x0f; cell.eff = Math.max(0x20, Math.min(0xff, Math.round(60e6 / t.usecPerBeat))); }
  }
  
  // Create instruments from patches
  const instruments: InstrumentConfig[] = [];
  
  if (createInstruments) {
    for (let i = 0; i < v2m.patches.length; i++) {
      const patchData = v2m.patches[i];
      const v2config = patchBytesToConfig(patchData);
      
      instruments.push({
        id: i + 1, // 1-indexed
        name: `V2 Patch ${i}`,
        type: 'synth',
        synthType: 'V2',
        // V2InstrumentConfig is more detailed than V2Config, cast for compatibility
        v2: v2config as unknown as InstrumentConfig['v2'],
        effects: [],
        volume: 0,
        pan: 0,
      });
    }
  }
  
  // Parse global effects
  const globalEffects = globalBytesToEffects(v2m.globals);
  
  return {
    patterns,
    instruments,
    globalEffects,
    bpm,
    speed,
    v2m,
  };
}

/**
 * Quick summary of V2M file contents
 */
export function getV2MSummary(data: ArrayBuffer): {
  duration: number;
  activeChannels: number[];
  patchCount: number;
  noteCount: number;
  maxTime: number;
  timediv: number;
} {
  const v2m = parseV2M(data);
  const activeChannels = getV2MActiveChannels(v2m);
  
  let noteCount = 0;
  for (const ch of activeChannels) {
    noteCount += v2m.channels[ch].notes.filter((n) => n.velocity > 0).length;
  }
  
  return {
    duration: getV2MDuration(v2m),
    activeChannels,
    patchCount: v2m.patches.length,
    noteCount,
    maxTime: v2m.maxTime,
    timediv: v2m.timediv,
  };
}

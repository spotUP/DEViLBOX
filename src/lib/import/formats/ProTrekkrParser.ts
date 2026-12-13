/**
 * ProTrekkrParser.ts - ProTrekkr (.ptk) and NoiseTrekker (.ntk) song import.
 *
 * Playback is ProTrekkr's own replayer in WASM (suppressNotes = true). The song is read by that
 * replayer's loader too (protrekkr-wasm); this file copies its patterns, order and instrument names
 * into the tracker's data model.
 */

import { songNameFromFilename } from '../songNameFromFilename';
import type { TrackerSong, TrackerFormat } from '@/engine/TrackerReplayer';
import type { InstrumentConfig, TrackerCell } from '@/types';
import { NOTE_OFF_VALUE, pitchToNoteValue } from '@/lib/tracker/noteValue';
import { setColumnField } from '@/lib/tracker/noteColumns';

/**
 * Grid pitch = raw note - 11. Raw 60 (C-5 in ProTrekkr) then sits where a C-tuned instrument's key sits
 * (MIDI 60 = grid pitch 49), and the song's noteDisplayOffset of 12 shows it under ProTrekkr's own name, C-5.
 */
export const PROTREKKR_PITCH_OFFSET = 11;

const RAW_NOTE_OFF = 120;
/** Highest raw note a ProTrekkr pattern holds (B-9). */
const RAW_NOTE_MAX = 119;
const NONE = 255;
const NOTE_PAIRS = 16;
const VOLUME_BYTE = NOTE_PAIRS * 2;
const EFFECT_BYTES = VOLUME_BYTE + 2;

/** Both file families start with a text signature and a version character. */
export function isProTrekkrFormat(data: ArrayBuffer): boolean {
  if (data.byteLength < 8) return false;
  const magic = String.fromCharCode(...new Uint8Array(data, 0, 7));
  return magic === 'PROTREK' || magic === 'TWNNSNG';
}

/**
 * The tracker's note value of a raw ProTrekkr note byte (0 = empty).
 * shortcut: raw 108..119 (C-9..B-9) play in ProTrekkr (replay.cpp plays every raw note < 120, NOTE_MAX 119) but sit
 * above the grid's top note (B-7 stored, B-8 shown), so they read as empty, never as a note off or another command
 * (noteValue.ts: out-of-range notes drop). The exporter's merge encode keeps their bytes, the engine plays the file.
 * Upgrade when the tracker's note range grows past B-7.
 */
export function protrekkrNoteToCell(raw: number): number {
  if (raw === RAW_NOTE_OFF) return NOTE_OFF_VALUE;
  if (raw > RAW_NOTE_MAX) return 0;
  return pitchToNoteValue(raw - PROTREKKR_PITCH_OFFSET);
}

/**
 * Volume column byte (XM form): the cell's volume 0..64, else its panning.
 * The full panning byte (0..128, every cell) is also kept in `cell.pan`, which the exporter writes back.
 * shortcut: the grid has no pan column, so panning under a set volume is not visible; show it when the
 * tracker grid grows a pan column.
 */
export function volumeColumn(volume: number, panning: number): number {
  if (volume <= 64) return 0x10 + volume;
  if (panning <= 128) return 0xc0 | Math.min(15, panning >> 3);
  return 0;
}

export async function parseProTrekkrFile(buffer: ArrayBuffer, filename: string): Promise<TrackerSong> {
  const { openProTrekkrSong, readProTrekkrParams } = await import('@/engine/protrekkr/protrekkrGridWasm');
  let m: Awaited<ReturnType<typeof openProTrekkrSong>>;
  try {
    m = await openProTrekkrSong(new Uint8Array(buffer));
  } catch (e) {
    throw new Error(`${filename} cannot be opened: ${e instanceof Error ? e.message : String(e)}.`);
  }

  const numChannels = m._ptk_tracks();
  const songPositions = Array.from({ length: m._ptk_song_length() }, (_, i) => m._ptk_sequence(i));
  const noteCols = Array.from({ length: numChannels }, (_, t) => Math.max(1, m._ptk_note_columns(t)));
  const effectCols = Array.from({ length: numChannels }, (_, t) => Math.max(1, m._ptk_effect_columns(t)));
  let lastInstrument = 0;

  const readCell = (pattern: number, row: number, track: number): TrackerCell => {
    const at = m._ptk_cell(pattern, row, track);
    const b = m.HEAPU8.subarray(at, at + EFFECT_BYTES + 8);
    const instrumentAt = (col: number) => {
      const n = b[col * 2 + 1] === NONE ? 0 : b[col * 2 + 1] + 1;
      if (n > lastInstrument) lastInstrument = n;
      return n;
    };
    const cell: TrackerCell = {
      note: protrekkrNoteToCell(b[0]),
      instrument: instrumentAt(0),
      volume: volumeColumn(b[VOLUME_BYTE], b[VOLUME_BYTE + 1]),
      ...(b[VOLUME_BYTE + 1] <= 128 ? { pan: b[VOLUME_BYTE + 1] } : {}),
      effTyp: b[EFFECT_BYTES], eff: b[EFFECT_BYTES + 1],
      effTyp2: effectCols[track] > 1 ? b[EFFECT_BYTES + 2] : 0, eff2: effectCols[track] > 1 ? b[EFFECT_BYTES + 3] : 0,
    };
    for (let col = 1; col < noteCols[track]; col++) {
      const note = protrekkrNoteToCell(b[col * 2]);
      const instrument = instrumentAt(col);
      if (note) setColumnField(cell, col, 'note', note);
      if (instrument) setColumnField(cell, col, 'instrument', instrument);
    }
    if (effectCols[track] > 2) {
      cell.effTyp3 = b[EFFECT_BYTES + 4]; cell.eff3 = b[EFFECT_BYTES + 5];
      cell.effTyp4 = b[EFFECT_BYTES + 6]; cell.eff4 = b[EFFECT_BYTES + 7];
    }
    return cell;
  };

  const patterns = Array.from({ length: Math.max(0, ...songPositions) + 1 }, (_, p) => {
    const length = Math.max(1, m._ptk_pattern_rows(p));
    return {
      id: `pattern-${p}`,
      name: `Pattern ${p}`,
      length,
      channels: Array.from({ length: numChannels }, (_, ch) => ({
        id: `channel-${ch}`,
        name: `Channel ${ch + 1}`,
        muted: false,
        solo: false,
        collapsed: false,
        volume: 100,
        pan: 0,
        instrumentId: null,
        color: null,
        rows: Array.from({ length }, (_, row) => readCell(p, row, ch)),
        channelMeta: {
          importedFromMOD: false,
          noteCols: noteCols[ch],
          effectCols: effectCols[ch],
          // ProTrekkr writes an effect as two hex digits and its value as two more, with its own numbers.
          effectNotation: 'furnace' as const,
        },
      })),
      importMetadata: {
        sourceFormat: 'ProTrekkr' as const,
        sourceFile: filename,
        importedAt: new Date().toISOString(),
        originalChannelCount: numChannels,
        originalPatternCount: 0,
        originalInstrumentCount: 0,
      },
    };
  });

  // Every slot up to the last one that holds a sound or a name, or that a cell uses (the cells carry slot numbers).
  const slots = Array.from({ length: 128 }, (_, i) => ({
    name: m.UTF8ToString(m._ptk_instrument_name(i)).trim(),
    kind: m._ptk_instrument_kind(i),
  }));
  slots.forEach((s, i) => {
    if (s.kind !== 0 || (s.name !== '' && !s.name.startsWith('Untitled'))) lastInstrument = Math.max(lastInstrument, i + 1);
  });
  const instruments: InstrumentConfig[] = slots.slice(0, Math.max(1, lastInstrument)).map((s, i) => ({
    id: i + 1, name: s.name || `Instrument ${i + 1}`, type: 'synth' as const,
    synthType: 'ProTrekkrSynth' as const, effects: [], volume: 0, pan: 0,
    parameters: readProTrekkrParams(m, i),
  } as InstrumentConfig));
  for (const p of patterns) {
    p.importMetadata.originalPatternCount = patterns.length;
    p.importMetadata.originalInstrumentCount = instruments.length;
  }

  // A ProTrekkr row lasts 60 / (BPM x ticks per beat) s, a tracker row 2.5 x speed / BPM s.
  const bpm = m._ptk_bpm();
  const ticksPerBeat = m._ptk_tpb();
  const whole = Number.isInteger(24 / ticksPerBeat);

  return {
    name: m.UTF8ToString(m._ptk_title()).trim() || songNameFromFilename(filename),
    format: 'MOD' as TrackerFormat,
    patterns,
    instruments,
    songPositions,
    // Patterns are shared between positions, but the sequencer switches tracks off per position (Chan_Active_State).
    // Read-only here; the exporter writes over the loaded bytes, so the state round-trips untouched.
    positionTable: {
      followsSongPosition: true,
      title: 'TRACK STATE',
      voices: Array.from({ length: numChannels }, (_, t) => ({
        label: `Channel ${t + 1}`,
        columns: ['State'],
        rows: songPositions.map((_, pos) => [m._ptk_active(pos, t) ? 'On' : 'Off']),
      })),
    },
    songLength: songPositions.length,
    restartPosition: 0,
    numChannels,
    initialSpeed: whole ? 24 / ticksPerBeat : 6,
    initialBPM: whole ? bpm : (bpm * ticksPerBeat) / 4,
    linearPeriods: false,
    noteDisplayOffset: 12,
    protrekkrFileData: buffer.slice(0),
  };
}

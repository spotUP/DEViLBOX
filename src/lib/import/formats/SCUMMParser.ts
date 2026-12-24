/**
 * SCUMMParser.ts - LucasArts SCUMM Amiga music (scumm.* / .scumm), a 68k executable: replay code, then its song.
 * Playback is the nuade port (third-party/nuade/players/scumm); the notes are read by SCUMMGrid.ts, one row per tick.
 * A driver version without a grid proven against the player opens without notes and says so.
 */

import type { TrackerSong, TrackerFormat } from '@/engine/TrackerReplayer';
import type { InstrumentConfig, Pattern } from '@/types';
import { emptyCell } from './SeanConnollyGrid';
import { SCUMM_ROWS_PER_PATTERN, buildScummGrid, scummTables, type ScummPlacement } from './SCUMMGrid';
import { AMIGA_RATE_AT_C2, createSamplerInstrument } from './AmigaUtils';
import { noteToPeriod } from '@/lib/amiga/periodNotes';

const NUM_CHANNELS = 4;
/** The driver's entry point; the word at 2 is the samples' distance from it. */
const ENTRY = 4;
const RECORD_BYTES = 32;

/**
 * How far the song's periods for this instrument lie from the grid's: the middle one of its notes. Each event holds its
 * own period and the songs tune their samples with it, so a key without this would be up to half a semitone off.
 */
function tuningOf(placements: ScummPlacement[]): number {
  const ratios = placements.filter((p) => p.note > 0).map((p) => noteToPeriod(p.note) / p.period).sort((a, c) => a - c);
  return ratios[ratios.length >> 1] ?? 1;
}

/** scumm_instrument_pcm: the sample of instrument `id` (1-based); null when the record names none inside the file. */
function readInstrument(buf: Uint8Array, records: number, id: number, placements: ScummPlacement[]): InstrumentConfig | null {
  const u16 = (o: number) => (buf[o] << 8) | buf[o + 1];
  const s16 = (o: number) => (u16(o) << 16) >> 16;
  const at = records + (id - 1) * RECORD_BYTES;
  if (at < 0 || at + RECORD_BYTES > buf.length) return null;
  const samples = ENTRY + s16(2);
  const start = (samples + s16(at + 0x14)) & ~1;
  const bytes = u16(at + 0x18) & ~1;
  if (bytes === 0 || start < 0 || start + bytes > buf.length) return null;
  // The sample plays once, then the loop sample repeats: part of the same data when it lies in or right behind the first.
  const loopStart = ((samples + s16(at + 0x16)) & ~1) - start;
  const loopBytes = u16(at + 0x10) & ~1;
  const loops = loopBytes > 2 && loopStart >= 0 && loopStart <= bytes && start + loopStart + loopBytes <= buf.length;
  const loopEnd = loops ? loopStart + loopBytes : 0;
  const tuning = tuningOf(placements);
  const config = createSamplerInstrument(id, '', buf.slice(start, start + Math.max(bytes, loopEnd)), 64,
    Math.round(AMIGA_RATE_AT_C2 * tuning), loops ? loopStart : 0, loopEnd);
  // A period-played Sampler takes its pitch from periodMultiplier; the sample rate alone does not move it.
  const modPlayback = config.metadata?.modPlayback;
  if (modPlayback) modPlayback.periodMultiplier *= tuning;
  return config;
}

export function isSCUMMFormat(buffer: ArrayBuffer | Uint8Array): boolean {
  const data = buffer instanceof Uint8Array ? buffer : new Uint8Array(buffer);
  if (data.length < 16) return false;
  // the sweep drivers and one music driver start with a branch, the other music drivers with their code
  return data[4] === 0x60 || scummTables(data) !== null;
}

const emptyPattern = (): Pattern => ({
  id: 'pattern-0', name: 'Pattern 0', length: SCUMM_ROWS_PER_PATTERN,
  channels: Array.from({ length: NUM_CHANNELS }, (_, ch) => ({
    id: `channel-${ch}`, name: `Channel ${ch + 1}`, muted: false, solo: false, collapsed: false, volume: 100,
    pan: ch === 0 || ch === 3 ? -50 : 50, instrumentId: null, color: null,
    rows: Array.from({ length: SCUMM_ROWS_PER_PATTERN }, emptyCell),
  })),
});

export function parseSCUMMFile(buffer: ArrayBuffer, filename: string): TrackerSong {
  const buf = new Uint8Array(buffer);
  const name = filename.split('/').pop()!.replace(/\.[^.]+$/, '').replace(/^[^.]+\./, '');
  const grid = buildScummGrid(buf);
  const patterns = grid?.patterns ?? [emptyPattern()];
  const placements = grid?.placements ?? [];
  const used = new Set(placements.map((p) => p.event.instrument + 1));
  const tables = scummTables(buf);
  const version = grid ? null : tables?.version;
  return {
    name: `${name} [SCUMM]`,
    format: 'MOD' as TrackerFormat,
    patterns,
    instruments: [...used].sort((a, c) => a - c).map((id) => (tables && readInstrument(buf, tables.records, id, placements.filter((p) => p.event.instrument + 1 === id))) ?? ({
      id, name: '', type: 'synth' as const, synthType: 'Synth' as const, effects: [], volume: 0, pan: 0,
    } as InstrumentConfig)),
    songPositions: patterns.map((_, i) => i),
    songLength: patterns.length,
    restartPosition: 0,
    numChannels: NUM_CHANNELS,
    initialSpeed: 1,
    initialBPM: 125,
    linearPeriods: false,
    ...(grid ? { uadePlayerTickGrid: true, uadeVariableLayout: grid.layout } : {
      gridUnmatchedReason: version ? `the notes of the "${version}" driver are not decoded yet` : 'the driver in this file is not one of the known versions',
    }),
    uadeEditableFileData: buffer.slice(0) as ArrayBuffer,
    uadeEditableFileName: filename,
  } as TrackerSong;
}

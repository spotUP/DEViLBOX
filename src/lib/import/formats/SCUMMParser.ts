/**
 * SCUMMParser.ts - LucasArts SCUMM Amiga music (scumm.* / .scumm), a 68k executable: replay code, then its song.
 * Playback is the nuade port (third-party/nuade/players/scumm); the notes are read by SCUMMGrid.ts, one row per tick.
 * A driver version without a grid proven against the player opens without notes and says so.
 */

import type { TrackerSong, TrackerFormat } from '@/engine/TrackerReplayer';
import type { InstrumentConfig, Pattern } from '@/types';
import { emptyCell } from './SeanConnollyGrid';
import { SCUMM_ROWS_PER_PATTERN, buildScummGrid, scummTables } from './SCUMMGrid';

const NUM_CHANNELS = 4;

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
  const used = new Set((grid?.placements ?? []).map((p) => p.event.instrument + 1));
  const version = grid ? null : scummTables(buf)?.version;
  return {
    name: `${name} [SCUMM]`,
    format: 'MOD' as TrackerFormat,
    patterns,
    instruments: [...used].sort((a, c) => a - c).map((id) => ({
      id, name: `Record ${id - 1}`, type: 'synth' as const, synthType: 'Synth' as const, effects: [], volume: 0, pan: 0,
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

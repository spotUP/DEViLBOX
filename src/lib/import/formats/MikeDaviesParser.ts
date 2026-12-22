/**
 * MikeDaviesParser.ts - Mike Davies Amiga game music (md.*), a memory image of the game's driver plus its song data.
 * The word-track drivers that do not interpolate (Strider, Strider II, Dynasty Wars, Die Hard II, Indiana Jones) open with
 * the grid the player plays (MikeDaviesGrid.ts) and the samples of their instrument records. Any other driver is not
 * recognised here; nuade or UADE plays it.
 */

import { fileSubsongsField, type FileSubsongs } from '../fileSubsongs';
import type { TrackerSong, TrackerFormat } from '@/engine/TrackerReplayer';
import type { InstrumentConfig } from '@/types';
import { AMIGA_RATE_AT_C2, createSamplerInstrument } from './AmigaUtils';
import { buildMikeDaviesGrid, mikeDaviesSamples, mikeDaviesTables, MIKE_DAVIES_ROWS_PER_PATTERN } from './MikeDaviesGrid';
import { emptyCell } from './SeanConnollyGrid';

export function isMikeDaviesFormat(buffer: ArrayBuffer | Uint8Array): boolean {
  return mikeDaviesTables(buffer instanceof Uint8Array ? buffer : new Uint8Array(buffer)) !== null;
}

/** Parse a Mike Davies module. `tunes` (its subsong list) picks the subsong; without it the first one is read. */
export function parseMikeDaviesFile(buffer: ArrayBuffer, filename: string, tunes?: FileSubsongs): TrackerSong {
  const buf = new Uint8Array(buffer);
  const common = {
    name: `${filename.split('/').pop()!.replace(/\.[^.]+$/, '').replace(/^[^.]+\./, '')} [Mike Davies]`,
    format: 'MOD' as TrackerFormat, numChannels: 4, initialBPM: 125, linearPeriods: false,
    uadeEditableFileData: buffer.slice(0) as ArrayBuffer, uadeEditableFileName: filename,
  };
  const tables = mikeDaviesTables(buf);
  const grid = buildMikeDaviesGrid(buf, filename, tunes?.current ?? 0);
  if (tables && grid) {
    const samples = mikeDaviesSamples(buf, tables);
    const ids = new Set([...grid.placements.map((pl) => pl.instrument).filter(Boolean), ...samples.keys()]);
    const instruments = [...ids].sort((a, c) => a - c).map((id): InstrumentConfig => {
      const s = samples.get(id); // the format stores no names
      return s
        ? createSamplerInstrument(id, '', s.pcm, s.volume, AMIGA_RATE_AT_C2, s.loopStart, s.loopEnd)
        : { id, name: '', type: 'synth', synthType: 'Synth', effects: [], volume: 0, pan: 0 };
    });
    return {
      ...common,
      patterns: grid.patterns, instruments,
      songPositions: grid.patterns.map((_, i) => i), songLength: grid.patterns.length,
      restartPosition: grid.loopTick / grid.rowTicks / MIKE_DAVIES_ROWS_PER_PATTERN,
      initialSpeed: grid.rowTicks,
      uadePlayerTickGrid: true,
      ...(tunes ? fileSubsongsField(tunes) : {}),
      uadeVariableLayout: grid.layout,
    };
  }
  return {
    ...common,
    patterns: [{
      id: 'pattern-0', name: 'Pattern 0', length: 64,
      channels: Array.from({ length: 4 }, (_, ch) => ({
        id: `channel-${ch}`, name: `Voice ${ch + 1}`, muted: false, solo: false, collapsed: false,
        volume: 100, pan: ch === 0 || ch === 3 ? -50 : 50, instrumentId: null, color: null,
        rows: Array.from({ length: 64 }, emptyCell),
      })),
    }],
    instruments: [], songPositions: [0], songLength: 1, restartPosition: 0, initialSpeed: 6,
    gridUnmatchedReason: tables ? 'this Mike Davies tune has no notes' : 'the notes of this Mike Davies player version are not decoded',
  };
}

/**
 * SeanConnollyParser.ts - Sean Connolly songs (.scn): the four voices of the module's own 68k player.
 * The v2 sampler builds open with the grid the player plays (SeanConnollyGrid.ts) and the samples of its instrument
 * records. Any other build opens read-only with a notice; nuade or UADE plays it.
 *
 * Detection: byte 0 = 0x60, byte 1 = 0 (bra.w), the start of the player's entry table.
 */

import { songNameFromFilename } from '../songNameFromFilename';
import { fileSubsongsField, type FileSubsongs } from '../fileSubsongs';
import type { TrackerFormat, TrackerSong } from '@engine/TrackerReplayer';
import type { Pattern, InstrumentConfig } from '@/types';
import { createSamplerInstrument } from './AmigaUtils';
import {
  buildSeanConnollyGrid, emptyCell, seanConnollyInstrumentCount, seanConnollySample, seanConnollySubsongCount, seanConnollyV2Tables,
  SEAN_CONNOLLY_ROWS_PER_PATTERN,
} from './SeanConnollyGrid';

export function isSeanConnollyFormat(buffer: ArrayBuffer | Uint8Array): boolean {
  const data = buffer instanceof Uint8Array ? buffer : new Uint8Array(buffer);
  return data.length >= 16 && data[0] === 0x60 && data[1] === 0x00;
}

/** Parse a Sean Connolly module. `tunes` (its subsong list) picks the subsong; without it the first one is read. */
export function parseSeanConnollyFile(buffer: ArrayBuffer, filename: string, tunes?: FileSubsongs): TrackerSong {
  const buf = new Uint8Array(buffer);
  const name = `${songNameFromFilename(filename).replace(/^[^.]+\./, '')} [Sean Connolly EMS]`;
  const common = {
    format: 'MOD' as TrackerFormat, numChannels: 4, initialBPM: 125, linearPeriods: false,
    uadeEditableFileData: buffer.slice(0) as ArrayBuffer, uadeEditableFileName: filename,
  };

  const tables = seanConnollyV2Tables(buf);
  const grid = buildSeanConnollyGrid(buf, filename, tunes?.current ?? 0);
  if (tables && grid) {
    const count = Math.max(seanConnollyInstrumentCount(buf, tables), ...grid.placements.map((pl) => pl.instrument));
    const instruments = Array.from({ length: count }, (_, i): InstrumentConfig => {
      const sample = seanConnollySample(buf, tables, i);
      // a swept or sequenced wave is made by the player: no sample to hold
      if (!sample) return { id: i + 1, name: '', type: 'synth', synthType: 'Synth', effects: [], volume: 0, pan: 0 };
      const record = tables.instruments + i * 16; // +1 start volume, +2 the volume the attack reaches
      const volume = Math.min(64, Math.max(buf[record + 1], buf[record + 2]));
      return createSamplerInstrument(i + 1, '', sample.pcm, volume, 8287, sample.loopStart, sample.loopLength ? sample.loopStart + sample.loopLength : 0);
    });
    const subsongs = seanConnollySubsongCount(buf);
    return {
      ...common,
      name: subsongs > 1 ? `${name} (${subsongs} subsongs)` : name,
      patterns: grid.patterns, instruments,
      songPositions: grid.patterns.map((_, i) => i), songLength: grid.patterns.length,
      restartPosition: grid.loopTick / SEAN_CONNOLLY_ROWS_PER_PATTERN,
      initialSpeed: 1,
      uadePlayerTickGrid: true,
      ...(tunes ? fileSubsongsField(tunes) : {}),
      uadeVariableLayout: grid.layout,
    };
  }

  const pattern: Pattern = {
    id: 'pattern-0', name: 'Pattern 0', length: 64,
    channels: Array.from({ length: 4 }, (_, ch) => ({
      id: `channel-${ch}`, name: `Voice ${ch + 1}`, muted: false, solo: false, collapsed: false,
      volume: 100, pan: ch === 0 || ch === 3 ? -50 : 50, instrumentId: null, color: null,
      rows: Array.from({ length: 64 }, emptyCell),
    })),
    importMetadata: {
      sourceFormat: 'MOD' as const, sourceFile: filename, importedAt: new Date().toISOString(),
      originalChannelCount: 4, originalPatternCount: 1, originalInstrumentCount: 0,
    },
  };
  return {
    ...common, name, patterns: [pattern], instruments: [], songPositions: [0], songLength: 1, restartPosition: 0, initialSpeed: 6,
    gridUnmatchedReason: tables ? 'this Sean Connolly tune has no notes' : 'the notes of this Sean Connolly player version are not decoded',
  };
}

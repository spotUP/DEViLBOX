/**
 * PaulSummersParser.ts - Paul Summers (SNK.*) module: the per-voice command streams as an editable tick grid.
 *
 * A module is the player's own code and data image. paulSummersGrid.ts finds the song table and walks the voices of the
 * chosen tune into one row per player tick; the streams ride along byte-exact as carrier blocks, and an edit moves stored
 * bytes in place (PaulSummersExporter). nuade's paulsummers player or UADE plays the module.
 */
import type { TrackerSong, TrackerFormat } from '@/engine/TrackerReplayer';
import type { InstrumentConfig } from '@/types';
import type { UADEVariablePatternLayout } from '@/engine/uade/UADEPatternEncoder';
import { paulSummersEncoder } from '@/engine/uade/encoders/PaulSummersEncoder';
import { chooseFileSubsong, fileSubsongFormatByKey, fileSubsongsField, type FileSubsongs } from '../fileSubsongs';
import { buildPaulSummersGrid, detectPaulSummers, PAUL_SUMMERS_FIRST_TUNE, PAUL_SUMMERS_ROWS_PER_PATTERN } from './paulSummersGrid';
import { EFFECT_SLOTS } from './paulRobothamGrid';

export function isPaulSummersFormat(buffer: ArrayBuffer | Uint8Array): boolean {
  return detectPaulSummers(buffer instanceof Uint8Array ? buffer : new Uint8Array(buffer)) !== null;
}

/** Parse a Paul Summers module; `subsong` = the 0-based tune the user picked, else the first that sounds is shown. */
export async function parsePaulSummersFile(buffer: ArrayBuffer, filename: string, subsong?: number): Promise<TrackerSong> {
  const buf = new Uint8Array(buffer);
  if (!isPaulSummersFormat(buf)) throw new Error('Not a Paul Summers module');

  const baseName = filename.split('/').pop() ?? filename;
  const moduleName = baseName.replace(/^snk\./i, '').replace(/\.snk$/i, '') || baseName;

  const tunes: FileSubsongs = {
    ...(await chooseFileSubsong(fileSubsongFormatByKey('paulSummers')!, buffer, filename, subsong)
      .catch((): FileSubsongs => ({ count: 1, current: 0, fileName: filename }))),
    engineFirst: PAUL_SUMMERS_FIRST_TUNE,
  };
  const grid = buildPaulSummersGrid(buf, filename, tunes.current);
  if (!grid) throw new Error('[PaulSummersParser] the voice streams of this module could not be read');
  const R = PAUL_SUMMERS_ROWS_PER_PATTERN;

  // The samples are the player's instrument ranges; the grid's instrument numbers index them.
  const rangeCount = grid.rangeTables.reduce((n, t) => n + t.count, 0);
  const instruments: InstrumentConfig[] = Array.from({ length: Math.max(1, rangeCount) }, (_, i) => ({
    id: i + 1, name: '', type: 'synth' as const, synthType: 'Synth' as const, effects: [], volume: 0, pan: 0,
  } as InstrumentConfig));

  return {
    name: `${moduleName} [Paul Summers]`, format: 'MOD' as TrackerFormat,
    patterns: grid.patterns, instruments, songPositions: grid.patterns.map((_, i) => i),
    songLength: grid.patterns.length, restartPosition: Math.max(0, grid.loopTick) / R, numChannels: 4,
    initialSpeed: 1, initialBPM: Math.round((2.5 * 709379) / grid.timer), linearPeriods: false,
    uadeEditableFileData: buffer.slice(0) as ArrayBuffer,
    uadeEditableFileName: filename,
    ...fileSubsongsField(tunes),
    uadePlayerTickGrid: true,
    uadeVariableLayout: {
      formatId: 'paulSummers',
      numChannels: grid.voices,
      numFilePatterns: grid.blockRows.length,
      rowsPerPattern: R,
      moduleSize: buffer.byteLength,
      encoder: paulSummersEncoder,
      filePatternAddrs: grid.filePatternAddrs,
      filePatternSizes: grid.filePatternSizes,
      trackMap: grid.trackMap,
      blockRows: grid.blockRows,
      propagateSharedCells: true,
      noteBytes: grid.placements.map(pl => ({
        pattern: Math.floor(pl.tick / R), channel: pl.voice, row: pl.tick % R,
        offset: pl.offset, note: pl.note,
        // a silent byte has no scale of its own: its plays go together under one range table
        base: pl.instrument ? pl.delta : -pl.table,
      })),
      columnBytes: [
        ...grid.placements.filter(pl => pl.instrument).map(pl => ({
          pattern: Math.floor(pl.tick / R), channel: pl.voice, row: pl.tick % R, offset: pl.offset, fields: ['instrument' as const],
        })),
        ...grid.effects.map(fx => ({
          pattern: Math.floor(fx.tick / R), channel: fx.voice, row: fx.tick % R, offset: fx.offset, fields: [EFFECT_SLOTS[fx.slot][1]],
        })),
      ],
    } as UADEVariablePatternLayout,
  };
}

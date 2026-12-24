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
import { AMIGA_RATE_AT_C2, createSamplerInstrument } from './AmigaUtils';

export function isPaulSummersFormat(buffer: ArrayBuffer | Uint8Array): boolean {
  return detectPaulSummers(buffer instanceof Uint8Array ? buffer : new Uint8Array(buffer)) !== null;
}

const RANGE_BYTES = 14;

/** ps_instrument_pcm: the one-shot sample of the range at `at` (s32 distance from the range, u16 words at 6), cut at the file's end. */
function readInstrument(buf: Uint8Array, at: number, id: number): InstrumentConfig | null {
  if (at + RANGE_BYTES > buf.length) return null;
  const view = new DataView(buf.buffer, buf.byteOffset, buf.byteLength);
  const start = (at + view.getInt32(at)) & ~1; // Paula ignores bit 0 of the address
  const bytes = view.getUint16(at + 6) * 2;
  if (bytes === 0 || start < 0 || start >= buf.length) return null;
  return createSamplerInstrument(id, '', buf.slice(start, start + bytes), 64, AMIGA_RATE_AT_C2, 0, 0);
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
  const ranges = grid.rangeTables.flatMap((t) => Array.from({ length: t.count }, (_, i) => t.at + 2 + i * RANGE_BYTES));
  const instruments: InstrumentConfig[] = Array.from({ length: Math.max(1, ranges.length) }, (_, i) => (i < ranges.length ? readInstrument(buf, ranges[i], i + 1) : null) ?? ({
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

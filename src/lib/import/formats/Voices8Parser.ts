/**
 * Voices8Parser.ts - 8 Voices (Shining 1989, Amiga) song shell.
 *
 * Playback is the WASM replayer transcribed from the editor's own 68k code (voices8-wasm,
 * Voices8Engine). The cells are read by the same C++ loader in the Voices8Edit build
 * (voices8Grid); this file only lays them out: one 64-row, 8-channel pattern per pattern
 * number, so the playhead (songPos = order position, row) lands and songPositions is the
 * file's order list as is. The commands D, F, R, S, U have their own effect ids (voices8EffectGlyphs).
 */
import { songNameFromFilename } from '../songNameFromFilename';
import type { TrackerSong } from '@/engine/TrackerReplayer';
import type { Pattern } from '@/types';
import { createSamplerInstrument } from './AmigaUtils';
import { voices8Grid, VOICES8_CHANNELS, VOICES8_ROWS, type CreateVoices8Edit } from '@/engine/voices8/voices8Wasm';

export { isVoices8Format } from './Voices8Detect';

export async function parseVoices8File(buffer: ArrayBuffer | Uint8Array, filename: string, create?: CreateVoices8Edit): Promise<TrackerSong> {
  const bytes = buffer instanceof Uint8Array ? buffer : new Uint8Array(buffer);
  const grid = await voices8Grid(bytes, create);
  const order = grid.order.length > 0 ? grid.order : [0];
  const count = grid.patterns.length;
  const patterns: Pattern[] = grid.patterns.map((cells, p) => ({
    id: `pattern-${p}`,
    name: `Pattern ${p}`,
    length: VOICES8_ROWS,
    channels: Array.from({ length: VOICES8_CHANNELS }, (_, c) => ({
      id: `channel-${c}`, name: `Voice ${c + 1}`, muted: false, solo: false, collapsed: false,
      volume: 100, pan: c % 4 === 0 || c % 4 === 3 ? -100 : 100, instrumentId: null, color: null,
      rows: cells.map((row) => ({ ...row[c] })),
    })),
    importMetadata: {
      sourceFormat: '8 Voices', sourceFile: filename, importedAt: new Date().toISOString(),
      originalChannelCount: VOICES8_CHANNELS, originalPatternCount: count,
      originalInstrumentCount: grid.samples.filter((s) => s.length > 0).length,
    },
  }));
  return {
    name: songNameFromFilename(filename),
    format: '8 Voices',
    patterns,
    // The file's own slots (name, length, sample): id = slot + 1, as the cells' instrument numbers.
    // No loop or volume: the format stores none (one-shot samples, played at full level).
    instruments: grid.samples.flatMap((s, i) => (s.length > 0 || s.name
      ? [createSamplerInstrument(i + 1, s.name, new Uint8Array(s.pcm.buffer, s.pcm.byteOffset, s.pcm.length), 64, 8287, 0, 0)]
      : [])),
    songPositions: order,
    songLength: order.length,
    restartPosition: 0,
    numChannels: VOICES8_CHANNELS,
    initialSpeed: grid.speed || 6,
    initialBPM: 125,
    linearPeriods: false,
    voices8FileData: bytes.slice().buffer as ArrayBuffer,
  };
}

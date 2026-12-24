/**
 * ManiacsOfNoiseParser.ts — Maniacs of Noise format detection and parser
 *
 * Detection (from eagleplayer.conf: ManiacsOfNoise  prefixes=mon):
 *   Prefix-based detection: mon.songname
 *   Must NOT match mon_old.* — those belong to JeroenTelParser.
 *
 * UADE eagleplayer: ManiacsOfNoise.library
 */

import type { TrackerSong, TrackerFormat } from '@/engine/TrackerReplayer';
import type { InstrumentConfig } from '@/types';
import type { UADEVariablePatternLayout } from '@/engine/uade/UADEPatternEncoder';
import { maniacsOfNoiseEncoder } from '@/engine/uade/encoders/ManiacsOfNoiseEncoder';
import { fileSubsongsField, type FileSubsongs } from '../fileSubsongs';
import { AMIGA_RATE_AT_C2, createSamplerInstrument } from './AmigaUtils';
import { buildManiacsOfNoiseGrid, maniacsOfNoiseSample, maniacsOfNoiseWaveShift, MANIACS_OF_NOISE_ROWS_PER_PATTERN } from './maniacsOfNoiseGrid';

/**
 * Detect Maniacs of Noise format by filename prefix or extension.
 * Prefix format (UADE): mon.songname
 * Extension format (common rips): songname.mon
 * Rejects: mon_old.* (JeroenTel / Jeroen Tel format)
 */
export function isManiacsOfNoiseFormat(
  _buffer: ArrayBuffer | Uint8Array,
  filename?: string,
): boolean {
  if (!filename) return false;
  const base = (filename.split('/').pop() ?? filename).split('\\').pop()!.toLowerCase();
  // mon_old.* belongs to JeroenTel
  if (base.startsWith('mon_old.')) return false;
  // Prefix-based (UADE canonical)
  if (base.startsWith('mon.')) return true;
  // Extension-based (common rip naming)
  if (base.endsWith('.mon')) return true;
  return false;
}

export function parseManiacsOfNoiseFile(buffer: ArrayBuffer, filename: string, tunes?: FileSubsongs, waveNames = true): TrackerSong {
  if (!isManiacsOfNoiseFormat(buffer, filename)) throw new Error('Not a Maniacs of Noise module');
  const buf = new Uint8Array(buffer);

  const baseName = filename.split('/').pop() ?? filename;
  const moduleName = baseName.replace(/^mon\./i, '').replace(/\.mon$/i, '') || baseName;

  // A recognised module (maniacsOfNoiseGrid.ts) opens as an editable tick grid; anything else keeps the empty grid below.
  const grid = buildManiacsOfNoiseGrid(buf, filename, tunes?.current ?? 0, waveNames);
  if (grid) {
    const R = MANIACS_OF_NOISE_ROWS_PER_PATTERN;
    const played = new Map(grid.placements.map(pl => [pl.tick * 4 + pl.voice, pl.playTranspose]));
    return {
      name: `${moduleName} [Maniacs of Noise]`, format: 'MOD' as TrackerFormat,
      patterns: grid.patterns,
      instruments: Array.from({ length: Math.max(1, grid.instrumentCount) }, (_, i) => {
        const sample = maniacsOfNoiseSample(buf, grid.module, i);
        // The grid note is the tuned period's pitch, so the sample sounds at its own rate on period 428; a short wave is
        // named waveShift above its period, so its key goes down by as much.
        if (sample) {
          const sampler = createSamplerInstrument(i + 1, '', sample.pcm, 64, AMIGA_RATE_AT_C2, sample.loopStart, sample.loopEnd);
          const shift = waveNames ? maniacsOfNoiseWaveShift(buf, grid.module, i) : 0;
          if (shift && sampler.metadata?.modPlayback) sampler.metadata.modPlayback.relativeNote = -shift;
          return sampler;
        }
        return {
          id: i + 1, name: '', type: 'synth' as const, synthType: 'Synth' as const, effects: [], volume: 0, pan: 0,
        } as InstrumentConfig;
      }),
      songPositions: grid.patterns.map((_, i) => i), songLength: grid.patterns.length, restartPosition: Math.max(0, grid.loopTick / R),
      numChannels: 4, initialSpeed: 1, initialBPM: 125, linearPeriods: false,
      uadeEditableFileData: buffer.slice(0) as ArrayBuffer,
      uadeEditableFileName: filename,
      uadePlayerTickGrid: true,
      ...(tunes ? fileSubsongsField(tunes) : {}),
      uadeVariableLayout: {
        formatId: 'maniacsOfNoise',
        numChannels: grid.voices,
        numFilePatterns: grid.blockRows.length,
        rowsPerPattern: R,
        moduleSize: buffer.byteLength,
        encoder: maniacsOfNoiseEncoder,
        filePatternAddrs: grid.filePatternAddrs,
        filePatternSizes: grid.filePatternSizes,
        trackMap: grid.trackMap,
        blockRows: grid.blockRows,
        propagateSharedCells: true,
        playTranspose: (p: number, r: number, ch: number) => played.get((p * R + r) * 4 + ch) ?? 0,
        holds: grid.holds.map(h => ({
          pattern: Math.floor(h.tick / R), channel: h.voice, row: h.tick % R, span: h.dur - 1, at: h.offset,
          standalone: h.rest, transpose: h.transpose, soundTranspose: h.tuning + h.waveShift * 0x10000, instrument: h.instrument,
        })),
        noteBytes: grid.placements.map(pl => ({
          pattern: Math.floor(pl.tick / R), channel: pl.voice, row: pl.tick % R,
          offset: pl.offset, note: pl.note, base: pl.delta - pl.waveShift, transpose: pl.waveShift,
        })),
        columnBytes: grid.placements.flatMap(pl => {
          const at = { pattern: Math.floor(pl.tick / R), channel: pl.voice, row: pl.tick % R };
          return [
            ...(pl.instrumentAt >= 0 ? [{ ...at, offset: pl.instrumentAt, fields: ['instrument' as const] }] : []),
            ...(pl.volumeAt >= 0 ? [{ ...at, offset: pl.volumeAt, fields: ['volume' as const] }] : []),
            ...(pl.slideNoteAt >= 0 ? [{ ...at, offset: pl.slideNoteAt, fields: ['effTyp' as const, 'eff' as const] }] : []),
            ...(pl.slideLengthAt >= 0 ? [{ ...at, offset: pl.slideLengthAt, fields: ['effTyp2' as const, 'eff2' as const] }] : []),
          ];
        }),
      } as UADEVariablePatternLayout,
    };
  }

  // Not a known version of the replayer: its code and data cannot be read, so the grid stays empty and read-only.
  const NUM_CHANNELS = 4;
  const emptyRows = Array.from({ length: 64 }, () => ({
    note: 0, instrument: 0, volume: 0, effTyp: 0, eff: 0, effTyp2: 0, eff2: 0,
  }));

  const pattern = {
    id: 'pattern-0', name: 'Pattern 0', length: 64,
    channels: Array.from({ length: NUM_CHANNELS }, (_, ch) => ({
      id: `channel-${ch}`, name: `Channel ${ch + 1}`, muted: false,
      solo: false, collapsed: false, volume: 100,
      pan: ch === 0 || ch === 3 ? -50 : 50,
      instrumentId: null, color: null, rows: emptyRows,
    })),
    importMetadata: {
      sourceFormat: 'MOD' as const, sourceFile: filename,
      importedAt: new Date().toISOString(),
      originalChannelCount: NUM_CHANNELS, originalPatternCount: 1,
      originalInstrumentCount: 0,
    },
  };

  return {
    name: `${moduleName} [Maniacs of Noise]`, format: 'MOD' as TrackerFormat,
    patterns: [pattern], instruments: [], songPositions: [0],
    songLength: 1, restartPosition: 0, numChannels: NUM_CHANNELS,
    initialSpeed: 6, initialBPM: 125, linearPeriods: false,
    uadeEditableFileData: buffer.slice(0) as ArrayBuffer,
    uadeEditableFileName: filename,
  };
}

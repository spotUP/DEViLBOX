/**
 * JasonBrookeParser.ts — Jason Brooke format detection and stub parser
 *
 * Detection (from eagleplayer.conf: JasonBrooke  prefixes=jcbo,jcb,jb):
 *   Pure prefix-based detection (no magic bytes).
 *   Prefixes (checked longest-first to avoid jcb matching jcbo):
 *     jcbo.songname, jcb.songname, jb.songname
 *
 * UADE eagleplayer: JasonBrooke.library
 */

import type { TrackerSong, TrackerFormat } from '@/engine/TrackerReplayer';
import type { InstrumentConfig } from '@/types';
import type { UADEPatternLayout } from '@/engine/uade/UADEPatternEncoder';
import { encodeMODCell, decodeMODCell } from '@/engine/uade/encoders/MODEncoder';

/**
 * Detect Jason Brooke format by filename prefix or extension.
 * Prefix format (UADE): jcbo.songname, jcb.songname, jb.songname
 * Extension format (common rips): songname.jcbo, songname.jcb, songname.jb
 * Checks jcbo. before jcb. to avoid false matches.
 */
import { buildJasonBrookeGrid, jasonBrookeSamples } from './JasonBrookeGrid';
import { fileSubsongsField, type FileSubsongs } from '../fileSubsongs';
import { AMIGA_RATE_AT_C2, createSamplerInstrument } from './AmigaUtils';

export function isJasonBrookeFormat(
  _buffer: ArrayBuffer | Uint8Array,
  filename?: string,
): boolean {
  if (!filename) return false;
  const base = (filename.split('/').pop() ?? filename).split('\\').pop()!.toLowerCase();
  // Prefix-based (UADE canonical)
  if (base.startsWith('jcbo.') || base.startsWith('jcb.') || base.startsWith('jb.')) return true;
  // Extension-based (common rip naming)
  if (base.endsWith('.jcbo') || base.endsWith('.jcb') || base.endsWith('.jb')) return true;
  return false;
}

export function parseJasonBrookeFile(buffer: ArrayBuffer, filename: string, tunes?: FileSubsongs): TrackerSong {
  if (!isJasonBrookeFormat(buffer, filename)) throw new Error('Not a Jason Brooke module');

  const baseName = filename.split('/').pop() ?? filename;
  // Strip any recognised prefix
  const moduleName = baseName.replace(/^(jcbo|jcb|jb)\./i, '') || baseName;

  // A number whose record holds no sample keeps an empty slot.
  const found = jasonBrookeSamples(new Uint8Array(buffer));
  const instruments: InstrumentConfig[] = Array.from({ length: Math.max(1, found.length) }, (_, i) => {
    const s = found[i];
    if (s) return createSamplerInstrument(i + 1, '', s.pcm, 64, AMIGA_RATE_AT_C2, s.loopStart, s.loopEnd);
    return { id: i + 1, name: '', type: 'synth', synthType: 'Synth', effects: [], volume: 0, pan: 0 } as InstrumentConfig;
  });

  const emptyRows = Array.from({ length: 64 }, () => ({
    note: 0, instrument: 0, volume: 0, effTyp: 0, eff: 0, effTyp2: 0, eff2: 0,
  }));

  const pattern = {
    id: 'pattern-0', name: 'Pattern 0', length: 64,
    channels: Array.from({ length: 4 }, (_, ch) => ({
      id: `channel-${ch}`, name: `Channel ${ch + 1}`, muted: false,
      solo: false, collapsed: false, volume: 100,
      pan: ch === 0 || ch === 3 ? -50 : 50,
      instrumentId: null, color: null, rows: emptyRows,
    })),
    importMetadata: {
      sourceFormat: 'MOD' as const, sourceFile: filename,
      importedAt: new Date().toISOString(),
      originalChannelCount: 4, originalPatternCount: 1, originalInstrumentCount: 0,
    },
  };

  const grid = buildJasonBrookeGrid(new Uint8Array(buffer), tunes?.current ?? 0);
  if (grid) {
    return {
      name: `${moduleName} [Jason Brooke]`, format: 'MOD' as TrackerFormat,
      patterns: grid.patterns, instruments, songPositions: grid.patterns.map((_, i) => i),
      songLength: grid.patterns.length, restartPosition: 0, numChannels: 4,
      initialSpeed: grid.rowTicks, initialBPM: 125, linearPeriods: false,
      uadePlayerTickGrid: true, uadeVariableLayout: grid.layout,
      uadeEditableFileData: buffer.slice(0) as ArrayBuffer,
      uadeEditableFileName: filename,
      ...(tunes ? fileSubsongsField(tunes) : {}),
    };
  }

  return {
    name: `${moduleName} [Jason Brooke]`, format: 'MOD' as TrackerFormat,
    patterns: [pattern], instruments, songPositions: [0],
    songLength: 1, restartPosition: 0, numChannels: 4,
    initialSpeed: 6, initialBPM: 125, linearPeriods: false,
    uadeEditableFileData: buffer.slice(0) as ArrayBuffer,
    uadeEditableFileName: filename,
    uadePatternLayout: {
      formatId: 'jasonBrooke',
      patternDataFileOffset: 0,
      bytesPerCell: 4,
      rowsPerPattern: 64,
      numChannels: 4,
      numPatterns: 1,
      moduleSize: buffer.byteLength,
      encodeCell: encodeMODCell,
      decodeCell: decodeMODCell,
    } as UADEPatternLayout,
  };
}

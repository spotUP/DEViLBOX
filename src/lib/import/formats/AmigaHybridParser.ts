/**
 * AmigaHybridParser.ts - Amiga Hybrid songs (.hyb, magic HYB1): our own synth player for the 68020
 * (amiga-hybrid/core/hy_core.s; format: thoughts/shared/plans/2026-12-23-amiga-hybrid-synth-format.md).
 *
 * One grid pattern is one pattern of the file, and the song positions are its order list. The wasm that plays the
 * file also reads and writes its cells (amigaHybridWasm.ts).
 */
import type { TrackerFormat, TrackerSong } from '@/engine/TrackerReplayer';
import type { InstrumentConfig } from '@/types/instrument';
import type { Pattern, TrackerCell } from '@/types';
import type { UADEPatternLayout } from '@/engine/uade/UADEPatternEncoder';
import type { HybridKind } from '@/engine/amigahybrid/amigaHybridParams';
import { decodeHybridCells, describeAmigaHybrid, encodeHybridCell, getAmigaHybridWasm, HYBRID_CELL, readHybridBlock } from './amigaHybridWasm';

const TITLE = 32, NAME = 24;
const PAULA_HZ = 3546895;

export function isAmigaHybridFormat(bytes: Uint8Array): boolean {
  return bytes.length >= 4 && bytes[0] === 0x48 && bytes[1] === 0x59 && bytes[2] === 0x42 && bytes[3] === 0x31; // HYB1
}

function gridCell(g: Uint8Array, at = 0): TrackerCell {
  return { note: g[at], instrument: g[at + 1], volume: g[at + 2], effTyp: g[at + 3], eff: g[at + 4], effTyp2: 0, eff2: g[at + 5] };
}

export async function parseAmigaHybridFile(buffer: ArrayBuffer | Uint8Array, filename: string): Promise<TrackerSong> {
  const file = new Uint8Array(buffer).slice();
  const m = await getAmigaHybridWasm();
  const h = describeAmigaHybrid(m, file);
  const text = (at: number, length: number): string =>
    h.textOffset ? new TextDecoder('latin1').decode(file.subarray(h.textOffset + at, h.textOffset + at + length)).replace(/\0.*$/s, '').trim() : '';

  const patterns = h.patterns.map(({ offset, rows }, p): Pattern => {
    const cells = decodeHybridCells(m, file.subarray(offset, offset + rows * h.tracks * HYBRID_CELL));
    return {
      id: `pattern-${p}`,
      name: `Pattern ${p}`,
      length: rows,
      channels: Array.from({ length: h.tracks }, (_, c) => ({
        id: `p${p}-ch${c}`,
        name: `Track ${c + 1}`,
        muted: false, solo: false, collapsed: false, volume: 100, pan: 0, instrumentId: null, color: null,
        channelMeta: { importedFromMOD: false, originalIndex: c, channelType: 'synth' as const, effectNotation: 'furnace' as const },
        rows: Array.from({ length: rows }, (_, r) => gridCell(cells, (r * h.tracks + c) * HYBRID_CELL)),
      })),
    };
  });

  const instruments = Array.from({ length: h.instruments }, (_, i) => ({
    id: i + 1,
    name: text(TITLE + i * NAME, NAME),
    type: 'synth' as const,
    synthType: 'AmigaHybridSynth' as const,
    effects: [], volume: 0, pan: 0,
    amigaHybrid: { kind: h.patches[i].kind as HybridKind, patch: h.patches[i].offset, period: h.period, params: [...readHybridBlock(m, file, i + 1)] },
  } as InstrumentConfig));

  const layout: UADEPatternLayout = {
    formatId: 'amigaHybrid',
    patternDataFileOffset: h.patterns[0]?.offset ?? 0,
    bytesPerCell: HYBRID_CELL,
    rowsPerPattern: Math.max(...h.patterns.map((p) => p.rows)),
    numChannels: h.tracks,
    numPatterns: h.patterns.length,
    moduleSize: file.length,
    getCellFileOffset: (pattern, row, channel) => {
      const p = h.patterns[pattern];
      return p && row < p.rows && channel < h.tracks ? p.offset + (row * h.tracks + channel) * HYBRID_CELL : -1;
    },
    // A command typed halfway is no cell of the player yet: the stored one stays until it is (AmigaHybridExporter names those left).
    encodeOverStored: true,
    encodeCell: (cell, stored) => {
      const grid = Uint8Array.of(cell.note, cell.instrument, cell.volume, cell.effTyp, cell.eff, cell.eff2 ?? 0);
      const bytes = cell.effTyp2 ? null : encodeHybridCell(m, grid, h.instruments, h.orders.length);
      return bytes ?? stored ?? new Uint8Array(HYBRID_CELL);
    },
    decodeCell: (bytes) => gridCell(decodeHybridCells(m, bytes)),
  };

  return {
    name: text(0, TITLE) || (filename.split('/').pop() ?? filename).replace(/\.hyb$/i, ''),
    format: 'AmigaHybrid' as TrackerFormat,
    patterns,
    instruments,
    songPositions: h.orders,
    songLength: h.orders.length,
    restartPosition: h.restart,
    numChannels: h.tracks,
    initialSpeed: h.speed,
    // A tick is `tempo` mixed samples; a tick at 125 BPM is 20 ms.
    initialBPM: Math.round((PAULA_HZ / h.period / h.tempo) * 2.5),
    amigaHybridFileData: file.slice().buffer,
    uadeEditableFileData: file.slice().buffer,
    uadeEditableFileName: filename,
    uadePatternLayout: layout,
  };
}

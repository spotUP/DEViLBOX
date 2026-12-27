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
import type { AmigaHybridConfig, HybridKind } from '@/engine/amigahybrid/amigaHybridParams';
import { HYBRID_EXTRA_FIELDS, hybridAcidOfBytes, hybridColumnsOfCell, hybridCommandsOfCell } from '@/engine/amigahybrid/amigaHybridCommands';
import { TD3_FLAG_ACCENT, TD3_FLAG_SLIDE } from '@/engine/td3Step';
import { decodeHybridCells, describeAmigaHybrid, encodeHybridCell, getAmigaHybridWasm, HYBRID_FREEZE, hybridCellSize, readHybridBlock, readHybridNames } from './amigaHybridWasm';

const PAULA_HZ = 3546895;

export function isAmigaHybridFormat(bytes: Uint8Array): boolean {
  return bytes.length >= 4 && bytes[0] === 0x48 && bytes[1] === 0x59 && bytes[2] === 0x42 && bytes[3] === 0x31; // HYB1
}

/** The title of a song whose file has none. */
export const hybridFileTitle = (filename: string): string => (filename.split('/').pop() ?? filename).replace(/\.hyb$/i, '');

function gridCell(g: Uint8Array, extras: number, at = 0): TrackerCell {
  // An acid note with accent or slide is the two marks of the flag columns, as on a DB303 track; every other command is the effect cell.
  const first = hybridAcidOfBytes(g[at + 3], g[at + 4], g[at + 5]);
  const cell: TrackerCell = { note: g[at], instrument: g[at + 1], volume: g[at + 2], effTyp: first ? 0 : g[at + 3], eff: g[at + 4], effTyp2: 0, eff2: first ? 0 : g[at + 5] };
  let acid = first;
  HYBRID_EXTRA_FIELDS.slice(0, extras).forEach(([command, p1, p2], i) => {
    const from = at + hybridCellSize(i), marks = hybridAcidOfBytes(g[from], g[from + 2], g[from + 3]);
    acid |= marks;
    cell[command] = marks ? 0 : g[from];
    cell[p1] = g[from + 2];
    cell[p2] = marks ? 0 : g[from + 3];
  });
  cell.flag1 = acid & 1 ? TD3_FLAG_ACCENT : 0;
  cell.flag2 = acid & 2 ? TD3_FLAG_SLIDE : 0;
  return cell;
}

export async function parseAmigaHybridFile(buffer: ArrayBuffer | Uint8Array, filename: string): Promise<TrackerSong> {
  const file = new Uint8Array(buffer).slice();
  const m = await getAmigaHybridWasm();
  const h = describeAmigaHybrid(m, file);
  const names = readHybridNames(m, file);
  const extras = h.extraCommands, cellSize = hybridCellSize(extras);

  const patterns = h.patterns.map(({ offset, rows }, p): Pattern => {
    const cells = decodeHybridCells(m, file.subarray(offset, offset + rows * h.tracks * cellSize), extras);
    return {
      id: `pattern-${p}`,
      name: `Pattern ${p}`,
      length: rows,
      channels: Array.from({ length: h.tracks }, (_, c) => ({
        id: `p${p}-ch${c}`,
        name: `Track ${c + 1}`,
        muted: false, solo: false, collapsed: false, volume: 100, pan: 0, instrumentId: null, color: null,
        channelMeta: { importedFromMOD: false, originalIndex: c, channelType: 'synth' as const, effectCols: 1, effectNotation: 'named' as const },
        rows: Array.from({ length: rows }, (_, r) => gridCell(cells, extras, (r * h.tracks + c) * cellSize)),
      })),
    };
  });

  // A track shows the effect columns its cells use, the same in every pattern: a song without extra commands has one.
  for (let c = 0; c < h.tracks; c++) {
    const columns = patterns.reduce((most, p) => p.channels[c].rows.reduce((m, cell) => Math.max(m, hybridColumnsOfCell(cell)), most), 1);
    for (const p of patterns) p.channels[c].channelMeta = { ...p.channels[c].channelMeta!, effectCols: columns };
  }

  const frozen = (i: number): Pick<AmigaHybridConfig, 'frozen'> => {
    if (h.patches[i].kind !== 3) return {};
    const [, length, lowest, highest] = readHybridBlock(m, file, HYBRID_FREEZE + i + 1);
    return { frozen: { length, lowest, highest } };
  };
  const instruments = Array.from({ length: h.instruments }, (_, i) => ({
    id: i + 1,
    name: names?.[i + 1] ?? '',
    type: 'synth' as const,
    synthType: 'AmigaHybridSynth' as const,
    effects: [], volume: 0, pan: 0,
    amigaHybrid: { kind: h.patches[i].kind as HybridKind, patch: h.patches[i].offset, period: h.period, ...frozen(i), params: [...readHybridBlock(m, file, i + 1)] },
  } as InstrumentConfig));

  const layout: UADEPatternLayout = {
    formatId: 'amigaHybrid',
    patternDataFileOffset: h.patterns[0]?.offset ?? 0,
    bytesPerCell: cellSize,
    rowsPerPattern: Math.max(...h.patterns.map((p) => p.rows)),
    numChannels: h.tracks,
    numPatterns: h.patterns.length,
    moduleSize: file.length,
    getCellFileOffset: (pattern, row, channel) => {
      const p = h.patterns[pattern];
      return p && row < p.rows && channel < h.tracks ? p.offset + (row * h.tracks + channel) * cellSize : -1;
    },
    // A command typed halfway is no cell of the player yet: the stored one stays until it is (AmigaHybridExporter names those left).
    encodeOverStored: true,
    encodeCell: (cell, stored) => {
      // More commands than a cell of this file has: the stored cell stays, as for a command typed halfway.
      const commands = hybridCommandsOfCell(cell, extras);
      const bytes = commands && encodeHybridCell(m, Uint8Array.of(cell.note, cell.instrument, cell.volume, ...commands), h.instruments, h.orders.length);
      return bytes ?? stored ?? new Uint8Array(cellSize);
    },
    decodeCell: (bytes) => gridCell(decodeHybridCells(m, bytes, extras), extras),
  };

  return {
    name: names?.[0] || hybridFileTitle(filename),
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

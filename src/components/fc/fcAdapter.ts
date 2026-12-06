/**
 * FC adapter — the FC editor's step table (one row per freq-macro step) and its
 * cell edits, read from and written into the imported freq macro bytes.
 */

import type { ColumnDef, FormatCell, OnCellChange } from '@/components/shared/format-editor-types';
import type { FCConfig } from '@/types/instrument';
import { decodeFCFreqMacro, fcFreqMacroLayout, patchFCFreqMacro } from '@/engine/uade/chipRamEncoders';

/** The imported entry freq macro bytes, when the instrument has them (the single source the replayer plays). */
function importedFreqMacro(config: FCConfig): number[] | undefined {
  return config.freqMacros?.[config.freqMacroIndex ?? 0];
}

/** Synth and arpeggio tables as the editor shows them: read from the imported freq macro, else the config tables. */
export function fcEditTables(config: FCConfig): Pick<FCConfig, 'synthTable' | 'arpTable'> {
  const bytes = importedFreqMacro(config);
  return bytes ? decodeFCFreqMacro(bytes) : { synthTable: config.synthTable, arpTable: config.arpTable };
}

/** Config change for an edited cell of an imported macro: patched bytes plus the tables re-read from them. */
function patchedMacroUpdate(config: FCConfig, patched: number[]): Partial<FCConfig> {
  return {
    freqMacros: { ...config.freqMacros, [config.freqMacroIndex ?? 0]: patched },
    ...decodeFCFreqMacro(patched),
  };
}

/**
 * Create an OnCellChange callback for the synth macro table.
 */
export function makeSynthMacroCellChange(
  config: FCConfig,
  onChange: (updates: Partial<FCConfig>) => void,
): OnCellChange {
  return (_channelIdx: number, rowIdx: number, columnKey: string, value: number) => {
    const table = [...fcEditTables(config).synthTable];
    const step = { ...table[rowIdx] };

    switch (columnKey) {
      case 'waveNum':
        step.waveNum = Math.min(79, value & 0xFF); // FC has 80 wavetables (futurecomposer.c samp_info[90] = 10 samples + 80 waves)
        break;
      case 'transposition': {
        // Convert unsigned hex back to signed (-64..63)
        const signed = value > 127 ? value - 256 : value;
        step.transposition = Math.max(-64, Math.min(63, signed));
        break;
      }
      case 'effect':
        step.effect = value & 0xFF;
        break;
    }

    table[rowIdx] = step;
    const bytes = importedFreqMacro(config);
    if (!bytes) { onChange({ synthTable: table }); return; }
    const patched = patchFCFreqMacro(bytes, { table: 'synth', row: rowIdx, step });
    if (patched) onChange(patchedMacroUpdate(config, patched));
  };
}

/**
 * Create an OnCellChange callback for the arpeggio table.
 */
export function makeArpeggioCellChange(
  config: FCConfig,
  onChange: (updates: Partial<FCConfig>) => void,
): OnCellChange {
  return (_channelIdx: number, rowIdx: number, _columnKey: string, value: number) => {
    // Convert unsigned hex back to signed (-64..63)
    const signed = value > 127 ? value - 256 : value;
    const semitone = Math.max(-64, Math.min(63, signed));
    const bytes = importedFreqMacro(config);
    if (bytes) {
      const patched = patchFCFreqMacro(bytes, { table: 'arp', row: rowIdx, value: semitone });
      if (patched) onChange(patchedMacroUpdate(config, patched));
      return;
    }
    const arr = [...config.arpTable];
    arr[rowIdx] = semitone;
    onChange({ arpTable: arr });
  };
}

// ═══════════════════════════════════════════════════════════════════════════════
// Step table (one screen: Step | Wave | Arp | Vol)
// ═══════════════════════════════════════════════════════════════════════════════

export interface FCStep {
  kind: 'step';
  step: number;
  /** Wave index 0..79 set on this step, and its synth-table row. */
  wave?: number;
  synthRow?: number;
  /** Signed transpose played on this step, its arp-table row, and whether it is the wave step's own transposition. */
  arp?: number;
  arpRow?: number;
  ownTranspose?: boolean;
  /** Volume 0..64 and its index in the 59-byte vol stream (vol macro bytes 5..63). */
  vol?: number;
  volPos?: number;
}
export type FCStepRow = FCStep | { kind: 'loop'; target: number } | { kind: 'jump'; target: number } | { kind: 'end' };

/** Vol stream opcode lengths (E0 loop and E1 end stop the walk). */
const FC_VOL_OP_LEN: Record<number, number> = { 0xE8: 2, 0xEA: 3 };

/** Positions of the plain volume bytes in a vol stream, in play order up to its loop/end. */
function fcVolPositions(vol: ArrayLike<number>): number[] {
  const out: number[] = [];
  for (let i = 0; i < vol.length && vol[i] !== 0xE0 && vol[i] !== 0xE1;) {
    const len = FC_VOL_OP_LEN[vol[i]];
    if (len === undefined) { out.push(i); i++; } else i += len;
  }
  return out;
}

const s8 = (v: number): number => (v << 24) >> 24;

/**
 * Rows of the step table: one per freq-macro step (a wave opcode and/or the tick's transpose byte), the
 * macro's loop/jump/end as a marker row, then any vol steps past the freq macro's end. Vol step i sits on row i.
 */
export function fcStepRows(freq: ArrayLike<number>, vol: ArrayLike<number>): FCStepRow[] {
  const { waves, transposes, end } = fcFreqMacroLayout(freq);
  const steps: FCStep[] = [];
  const starts: number[] = [];
  const positions = [...waves, ...transposes].sort((a, b) => a - b);
  for (const p of positions) {
    const last = steps[steps.length - 1];
    const w = waves.indexOf(p);
    if (w >= 0) {
      starts.push(p);
      steps.push({ kind: 'step', step: steps.length, wave: freq[p + 1] - 10, synthRow: w });
      continue;
    }
    const arpRow = transposes.indexOf(p);
    const own = last?.synthRow !== undefined && waves[last.synthRow] + 2 === p;
    if (last && last.arp === undefined && last.wave !== undefined && starts[starts.length - 1] < p) {
      Object.assign(last, { arp: s8(freq[p]), arpRow, ownTranspose: own });
    } else {
      starts.push(p);
      steps.push({ kind: 'step', step: steps.length, arp: s8(freq[p]), arpRow });
    }
  }
  const volPos = fcVolPositions(vol);
  volPos.forEach((pos, i) => {
    steps[i] ??= { kind: 'step', step: i };
    Object.assign(steps[i], { vol: vol[pos], volPos: pos });
  });
  const freqCount = starts.length;
  const rows: FCStepRow[] = steps.slice(0, freqCount);
  const op = freq[end];
  if (end < 64 && op === 0xE0) {
    const target = freq[end + 1] & 0x3F;
    let step = 0;
    starts.forEach((s, i) => { if (s <= target) step = i; });
    rows.push({ kind: 'loop', target: step });
  } else if (end < 64 && op === 0xE7) rows.push({ kind: 'jump', target: freq[end + 1] });
  else rows.push({ kind: 'end' });
  return rows.concat(steps.slice(freqCount));
}

/** Edit a step's wave (clamped 0..79): patches the wave opcode in the macro bytes. */
export function fcEditStepWave(config: FCConfig, row: FCStep, wave: number, onChange: (u: Partial<FCConfig>) => void): void {
  if (row.synthRow === undefined) return;
  makeSynthMacroCellChange(config, onChange)(0, row.synthRow, 'waveNum', Math.max(0, Math.min(79, wave)));
}

/** The wave step playing on table row `row`: the last step with a wave at or before it, else the first one. */
export function fcStepWaveAt(rows: readonly FCStepRow[], row: number): FCStep | undefined {
  let found: FCStep | undefined;
  for (let i = 0; i < rows.length; i++) {
    const r = rows[i];
    if (r.kind !== 'step' || r.wave === undefined) continue;
    if (i > row && found) break;
    found = r;
    if (i >= row) break;
  }
  return found;
}

/** Edit a step's transpose (semitones): the macro byte when imported, else the synth/arp table entry it encodes. */
export function fcEditStepArp(config: FCConfig, row: FCStep, semitone: number, onChange: (u: Partial<FCConfig>) => void): void {
  if (row.arpRow === undefined) return;
  const v = semitone & 0xFF;
  if (importedFreqMacro(config)) { makeArpeggioCellChange(config, onChange)(0, row.arpRow, 'semitone', v); return; }
  // Encoded macros (encodeFCFreqMacro) hold every synth step, each with its own transposition, before the arp bytes.
  if (row.ownTranspose && row.synthRow !== undefined) { makeSynthMacroCellChange(config, onChange)(0, row.synthRow, 'transposition', v); return; }
  makeArpeggioCellChange(config, onChange)(0, row.arpRow - config.synthTable.length, 'semitone', v);
}

// ═══════════════════════════════════════════════════════════════════════════════
// Step table cells for InstrumentTableEditor (Step | Wave | Arp | Vol | Cmd)
// ═══════════════════════════════════════════════════════════════════════════════

/** Cell value for "nothing on this row in this column". */
const FC_NO_CELL = -1;
const hex2 = (v: number): string => (v & 0xFF).toString(16).toUpperCase().padStart(2, '0');
const col = (key: string, label: string, digits: number, color: string, readOnly = false): ColumnDef => ({
  key, label, charWidth: digits, type: 'hex', hexDigits: digits, readOnly,
  color, emptyColor: 'var(--color-border-light)', emptyValue: FC_NO_CELL,
  formatter: (v) => (digits === 4 ? hex2(v >> 8) + hex2(v) : hex2(v)),
});

/** Columns: Wave 00..4F, Arp as a signed byte, Vol 00..40; Step and the macro command (E0 loop / E7 jump / E1 end + target) are read-only. */
export const FC_STEP_COLUMNS: ColumnDef[] = [
  col('step', 'Step', 2, 'var(--color-text-muted)', true),
  col('wave', 'Wave', 2, 'var(--color-accent-highlight)'),
  col('arp', 'Arp', 2, 'var(--color-accent)'),
  col('vol', 'Vol', 2, 'var(--color-text)'),
  col('cmd', 'Cmd', 4, 'var(--color-text-secondary)', true),
];

const FC_MARKER_OP = { loop: 0xE0, jump: 0xE7, end: 0xE1 } as const;

/** One table row per fcStepRows row; marker rows carry only their command word. */
export function fcStepCells(rows: readonly FCStepRow[]): FormatCell[] {
  return rows.map((r) => {
    if (r.kind !== 'step') {
      const target = r.kind === 'end' ? 0 : r.target;
      return { step: FC_NO_CELL, wave: FC_NO_CELL, arp: FC_NO_CELL, vol: FC_NO_CELL, cmd: (FC_MARKER_OP[r.kind] << 8) | (target & 0xFF) };
    }
    return {
      step: r.step,
      wave: r.wave ?? FC_NO_CELL,
      arp: r.arp === undefined ? FC_NO_CELL : r.arp & 0xFF,
      vol: r.vol ?? FC_NO_CELL,
      cmd: FC_NO_CELL,
    };
  });
}

/** Table edits back through the FC step edit paths: wave and arp into the freq macro, vol into the vol stream. */
export function fcStepCellChange(
  rows: readonly FCStepRow[],
  config: FCConfig,
  onMacroEdit: (u: Partial<FCConfig>) => void,
  onVolByte: (volPos: number, vol: number) => void,
): OnCellChange {
  return (_ch, rowIdx, key, value) => {
    const row = rows[rowIdx];
    // Delete/Backspace send the empty value; on a macro step that would write wave 0 / volume 0 and silence it.
    if (!row || row.kind !== 'step' || value === FC_NO_CELL) return;
    if (key === 'wave') fcEditStepWave(config, row, value, onMacroEdit);
    else if (key === 'arp') fcEditStepArp(config, row, s8(value), onMacroEdit);
    else if (key === 'vol' && row.volPos !== undefined) onVolByte(row.volPos, Math.max(0, Math.min(64, value)));
  };
}

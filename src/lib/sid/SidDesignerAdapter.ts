/**
 * Engine adapter for the SID Sound Designer.
 *
 * The designer draws instrument programs (wave, pulse, filter, speed tables) and edits
 * the instrument envelope. Each SID engine (GoatTracker, SID Factory II, CheeseCutter,
 * SID-Wizard, ...) stores these differently; an adapter maps the designer's calls onto
 * one engine. Only the GoatTracker adapter exists so far (gtDesignerAdapter.ts).
 */

export type SidTableKind = 'wave' | 'pulse' | 'filter' | 'speed';

export interface SidDesignerInstrument {
  ad: number;
  sr: number;
  firstwave: number;
  gatetimer: number;
  vibdelay: number;
  name: string;
  /** 1-based table pointers, 0 = no program */
  ptr: Record<SidTableKind, number>;
}

export type SidInstrumentPatch = Partial<Pick<SidDesignerInstrument, 'ad' | 'sr' | 'firstwave' | 'gatetimer' | 'vibdelay'>>;

export interface SidTableBytes {
  left: Uint8Array;
  right: Uint8Array;
}

export interface SidDesignerAdapter {
  /** Instrument number the designer edits (engine numbering) */
  currentInstrument(): number;
  readInstrument(): SidDesignerInstrument | null;
  writeInstrument(patch: SidInstrumentPatch): void;
  readTable(kind: SidTableKind): SidTableBytes;
  /**
   * Store a program (rows include its end row) for the current instrument. Picks rows
   * that no other instrument uses, frees the old rows, and sets the instrument pointer.
   * `encode` gets the 1-based pointer the program will live at (for loop targets).
   * Returns the pointer, or 0 when the table is full.
   */
  writeProgram(kind: SidTableKind, rowCount: number, encode: (ptr: number) => { left: number[]; right: number[] }): number;
  /** Raw byte edit for the bytes view (0-based row) */
  writeTableByte(kind: SidTableKind, side: 'left' | 'right', row: number, value: number): void;
  setTablePointer(kind: SidTableKind, ptr: number): void;
  noteOn(note: number): void;
  noteOff(): void;
}

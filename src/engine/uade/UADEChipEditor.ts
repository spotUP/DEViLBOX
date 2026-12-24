/**
 * UADEChipEditor — read/write helpers for Amiga chip RAM via UADEEngine.
 *
 * Used by instrument parameter editors to live-edit synthesis parameters.
 * All changes take effect on the next UADE note trigger (no restart needed
 * for parameter edits; song-level structural changes require reload).
 */

import { UADEEngine } from './UADEEngine';
import type { UADEPatternLayout } from './UADEPatternEncoder';
import { getCellFileOffset, encodeStoredCell } from './UADEPatternEncoder';
import type { TrackerCell } from '@/types';

/** Layout read again from the module bytes an engine loaded; the engine makes new bytes on every load. */
const layoutsInRam = new WeakMap<Uint8Array, UADEPatternLayout>();

/**
 * The layout with the offsets of the module an engine plays. The song's own layout has the opened file's offsets; an
 * edit that put a command in moved the ones behind it in the module of the next play.
 */
export function layoutOfModule(layout: UADEPatternLayout, module: Uint8Array | null | undefined): UADEPatternLayout {
  if (!module || !layout.relayout) return layout;
  let relaid = layoutsInRam.get(module);
  if (!relaid) layoutsInRam.set(module, relaid = layout.relayout(module) ?? layout);
  return relaid;
}

export class UADEChipEditor {
  private readonly engine: UADEEngine;
  constructor(engine: UADEEngine) { this.engine = engine; }

  /** Check if UADE engine is active and safe for chip RAM operations. */
  private get isActive(): boolean {
    return UADEEngine.hasInstance();
  }

  /** Read `length` raw bytes from chip RAM at `addr`. */
  readBytes(addr: number, length: number): Promise<Uint8Array> {
    if (!this.isActive) return Promise.resolve(new Uint8Array(length));
    return this.engine.readMemory(addr, length).catch(() => new Uint8Array(length));
  }

  /** Write raw bytes to chip RAM at `addr`; `fileOffset` when the caller knows where they are in the module file. */
  writeBytes(addr: number, data: Uint8Array, fileOffset?: number): Promise<void> {
    if (!this.isActive) return Promise.resolve();
    return this.engine.writeMemory(addr, data, fileOffset).catch(() => {});
  }

  /** Read a big-endian unsigned 16-bit value. */
  async readU16(addr: number): Promise<number> {
    const b = await this.readBytes(addr, 2);
    return (b[0] << 8) | b[1];
  }

  /** Read a big-endian unsigned 32-bit value. */
  async readU32(addr: number): Promise<number> {
    const b = await this.readBytes(addr, 4);
    return ((b[0] << 24) | (b[1] << 16) | (b[2] << 8) | b[3]) >>> 0;
  }

  /** Write a big-endian unsigned 8-bit value. */
  writeU8(addr: number, value: number): Promise<void> {
    return this.writeBytes(addr, new Uint8Array([value & 0xFF]));
  }

  /** Write a big-endian unsigned 16-bit value. */
  writeU16(addr: number, value: number): Promise<void> {
    return this.writeBytes(addr, new Uint8Array([(value >> 8) & 0xFF, value & 0xFF]));
  }

  /** Write a big-endian unsigned 32-bit value. */
  writeU32(addr: number, value: number): Promise<void> {
    return this.writeBytes(addr, new Uint8Array([
      (value >>> 24) & 0xFF, (value >>> 16) & 0xFF,
      (value >>> 8) & 0xFF, value & 0xFF,
    ]));
  }

  /** Write a signed 8-bit value (stored as two's-complement). */
  writeS8(addr: number, value: number): Promise<void> {
    return this.writeU8(addr, value < 0 ? value + 256 : value);
  }

  /** Write a block of bytes at addr, reading the new values from `bytes`. */
  writeBlock(addr: number, bytes: number[]): Promise<void> {
    return this.writeBytes(addr, new Uint8Array(bytes));
  }

  /**
   * Read the entire module binary back from chip RAM.
   * The returned buffer is byte-identical to the original format file
   * (with any chip RAM edits applied), ready for download.
   */
  readModule(moduleBase: number, moduleSize: number): Promise<Uint8Array> {
    return this.engine.readMemory(moduleBase, moduleSize);
  }

  // ── UADE Module Base Address ──────────────────────────────────────────────

  /** Cached module base address (chip RAM address where module binary starts) */
  private _moduleBase: number | null = null;

  /**
   * Read the module base address from chip RAM.
   * UADE stores modaddr as a big-endian u32 at address 0x100 (SCORE_MODULE_ADDR).
   * Cached after first read since it doesn't change during playback.
   */
  async getModuleBase(): Promise<number> {
    if (this._moduleBase !== null) return this._moduleBase;
    this._moduleBase = await this.readU32(0x100);
    return this._moduleBase;
  }

  /** Clear the cached module base (call on new module load) */
  clearModuleBaseCache(): void {
    this._moduleBase = null;
  }

  // ── Pattern Cell Patching ──────────────────────────────────────────────────

  /** The layout with the offsets of the module now in chip RAM. */
  layoutInRam(layout: UADEPatternLayout): UADEPatternLayout {
    return layoutOfModule(layout, this.engine.loadedModule);
  }

  /**
   * Write a single edited pattern cell back to chip RAM.
   * The 68k replayer reads pattern data from chip RAM on the fly,
   * so this edit takes effect on the next tick that reads this cell.
   */
  async patchPatternCell(
    openedLayout: UADEPatternLayout,
    pattern: number,
    row: number,
    channel: number,
    cell: TrackerCell,
  ): Promise<void> {
    const layout = this.layoutInRam(openedLayout);
    const moduleBase = await this.getModuleBase();
    if (layout.writeCell) {
      for (const run of layout.writeCell(pattern, row, channel, cell)) await this.writeBytes(moduleBase + run.offset, run.bytes, run.offset);
      return;
    }
    const fx = layout.effectPatches?.(pattern, row, channel, cell);
    if (fx) for (const [at, val] of fx.patches) await this.writeBytes(moduleBase + at, new Uint8Array([val]), at);
    if (fx?.noteUnchanged) return;
    const fileOffset = getCellFileOffset(layout, pattern, row, channel);
    if (fileOffset < 0) return; // non-editable cell (e.g., wait row in variable-length format)
    const addr = moduleBase + fileOffset;
    const stored = layout.encodeOverStored ? await this.readBytes(addr, layout.bytesPerCell) : undefined;
    // The same encoder the export uses: a transposing layout (noteOffset / storeNote) stores the grid note minus its offset.
    const bytes = encodeStoredCell(layout, pattern, row, channel, cell, stored);
    if (bytes) await this.writeBytes(addr, bytes, fileOffset);
  }

  /**
   * Export the module with all chip RAM edits applied.
   * Since pattern edits were written to chip RAM in-place,
   * the exported file automatically includes all modifications.
   */
  async exportEditedModule(layout: UADEPatternLayout, filename: string): Promise<void> {
    const moduleBase = await this.getModuleBase();
    await this.exportModule(moduleBase, this.layoutInRam(layout).moduleSize, filename);
  }

  /**
   * Universal export: read the module back from chip RAM using the original
   * file size. Works for ANY UADE format — no encoder or pattern layout needed.
   * Any chip RAM edits (pattern cells, instrument params) are included.
   */
  async exportWithOriginalSize(originalFileSize: number, filename: string): Promise<void> {
    const moduleBase = await this.getModuleBase();
    if (moduleBase === 0 || originalFileSize <= 0) {
      throw new Error('Cannot export: module base or file size unknown');
    }
    await this.exportModule(moduleBase, originalFileSize, filename);
  }

  /**
   * Read the edited module bytes (for non-browser contexts or further processing).
   * Returns the raw bytes without triggering a download.
   */
  async readEditedModule(originalFileSize: number): Promise<Uint8Array> {
    const moduleBase = await this.getModuleBase();
    if (moduleBase === 0 || originalFileSize <= 0) {
      throw new Error('Cannot read module: module base or file size unknown');
    }
    return this.readModule(moduleBase, originalFileSize);
  }

  /**
   * Trigger a browser download of the module binary in its original format.
   * Call this after the user has finished editing parameters.
   */
  async exportModule(moduleBase: number, moduleSize: number, filename: string): Promise<void> {
    const bytes = await this.readModule(moduleBase, moduleSize);
    const blob = new Blob([bytes as unknown as Uint8Array<ArrayBuffer>], { type: 'application/octet-stream' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    a.click();
    URL.revokeObjectURL(url);
  }
}

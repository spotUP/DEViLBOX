/**
 * K-WASUB Bass instrument config. The parameter table (140 entries: names, ranges, defaults, value text) and the
 * 121 factory presets are read from KWasub.wasm at runtime (kwasubWasm.ts), so this file holds only what the host
 * stores: the loaded factory preset and the parameter vector.
 */

export interface KWasubConfig {
  /** Factory preset index (kwasub_load_preset); loaded first, then `params` on top */
  preset: number;
  /** Full engine vector by index; empty = the preset's own values (the editor fills it from the wasm table) */
  params: number[];
}

export const DEFAULT_KWASUB: KWasubConfig = { preset: 0, params: [] };

/**
 * LOAF BREAKER instrument config. The parameter table (names, ranges, defaults, value text) and the presets (one per
 * break in the bank) are read from LoafBreaker.wasm at runtime (loafbreakerWasm.ts); this file holds the stored
 * parameter vector and the key map the shim plays (loafbreaker-wasm/src/loafbreaker_shim.c).
 */

export interface LoafBreakerConfig {
  /** Engine vector by index; empty = engine defaults (the editor fills it from the wasm table) */
  params: number[];
}

export const DEFAULT_LOAFBREAKER: LoafBreakerConfig = { params: [] };

/** Held C-3 plays the loop; C-4 up to D#-5 key slices 1 to 16; C-2 up to A#-2 hold the eleven pads */
export const LOAFBREAKER_LOOP_NOTE = 48;
export const LOAFBREAKER_FIRST_SLICE_NOTE = 60;
export const LOAFBREAKER_FIRST_PAD_NOTE = 36;
export const LOAFBREAKER_PADS = [
  'Roll 8', 'Roll 16', 'Roll 32', 'Reverse', 'Freeze', 'Half', 'Vinyl Break', 'Gate', 'Random', 'Filter', 'Dub',
] as const;

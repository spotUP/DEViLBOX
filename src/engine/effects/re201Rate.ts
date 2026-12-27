/**
 * RE-201: Repeat rate (0-1, tape speed) against the time of head 1; heads 2 and 3 read at 2x and 3x it.
 * The law of calcBaseDelay in re201-wasm/RE201WASM.cpp: 700 ms at rate 0 down to 50 ms at rate 1.
 */
export const re201RateToMs = (rate: number): number => 700 - rate * 650;

/** The rate whose head 1 repeats after `ms`; a time outside 50-700 ms gives the nearest end. */
export const re201MsToRate = (ms: number): number => Math.max(0, Math.min(1, (700 - ms) / 650));

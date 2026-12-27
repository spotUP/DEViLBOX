/**
 * RE-Tape Echo: Repeat rate (0-1, tape speed) against the time of head 1, the first repeat.
 * The law of the original Pure Data patch ("pd tapespeed"), and of calcBaseDelaySamples in
 * re-tape-echo-wasm/RETapeEchoWASM.cpp: 155.1 ms at rate 0 down to 47 ms at rate 1.
 */
export const reTapeEchoRateToMs = (rate: number): number => ((1 - rate) * 2.3 + 1) * 47;

/** The rate whose first repeat is `ms`; a time outside 47-155.1 ms gives the nearest end. */
export const reTapeEchoMsToRate = (ms: number): number => Math.max(0, Math.min(1, 1 - (ms / 47 - 1) / 2.3));

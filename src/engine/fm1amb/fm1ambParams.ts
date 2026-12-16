/**
 * AMB-1 instrument config. The parameter table (28 entries: names, ranges, defaults, value text) and the 8 pieces
 * are read from Fm1Amb.wasm at runtime (fm1ambWasm.ts); this file holds only the stored vector and the panel layout.
 */

/** amb.h parameter indexes the host itself uses (checked against fm1amb_param_index in the wasm test) */
export const FM1AMB_P = { tempo: 18, root: 19, mode: 20 } as const;

/** Tempo range of P_TEMPO (amb.c param table); the song BPM is clamped into it */
export const FM1AMB_TEMPO_MIN = 30;
export const FM1AMB_TEMPO_MAX = 120;

export const fm1ambTempoFromBpm = (bpm: number): number =>
  Math.max(FM1AMB_TEMPO_MIN, Math.min(FM1AMB_TEMPO_MAX, Math.round(bpm || 72)));

export interface Fm1AmbConfig {
  /** Full engine vector by index; empty = engine defaults (the editor fills it from the wasm table) */
  params: number[];
  /** Tempo follows the song BPM at every note-on (clamped 30..120); off = the Tempo knob rules */
  followBpm: boolean;
}

export const DEFAULT_FM1AMB: Fm1AmbConfig = { params: [], followBpm: true };

/** The AMB-1 panel's sections: [first index, end index (exclusive), title] in amb.h enum order */
export const FM1AMB_SECTIONS: [number, number, string][] = [
  [0, 4, 'Layers'],
  [4, 8, 'Motion'],
  [8, 12, 'Space'],
  [12, 16, 'Tone'],
  [16, 23, 'Setup'],
  [23, 26, 'Bass'],
  [26, 28, 'Pulse'],
];

/** Transport actions the panel posts to the worklet (fm1amb_shim.c) */
export type Fm1AmbTransport = 'play' | 'next' | 'freeze' | 'seed' | 'regrow' | 'panic';

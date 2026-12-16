/**
 * DUB-1 instrument config. The parameter table itself (235 entries: names, ranges, defaults, value text) is read
 * from Fm1Dub.wasm at runtime (fm1dubWasm.ts), so this file holds only what the host adds: which engine voice the
 * instrument plays, the stored parameter vector and the chord pool.
 */

/** fm1dub_note_on voice numbers (fm1dub-wasm/src/fm1dub_shim.c) */
export const FM1DUB_VOICES = [
  'Chord', 'Ping 1', 'Ping 2', 'Ping 3', 'Ping 4', 'Bass',
  'Kick', 'Shaker', 'Open Hat', 'Rim', 'Clap', 'Drum Kit',
] as const;

export const FM1DUB_VOICE = {
  chord: 0, ping1: 1, bass: 5, kick: 6, shaker: 7, openHat: 8, rim: 9, clap: 10, kit: 11,
} as const;

/** Drum Kit voice: General MIDI keys the engine's own MIDI out uses (DRUM_GM in amb.c) */
export const FM1DUB_KIT_NOTES = [36, 42, 46, 37, 39] as const;

export interface Fm1DubConfig {
  voice: number;
  /** Full engine vector by index; empty = engine defaults (the editor fills it from the wasm table) */
  params: number[];
  /** Chord pool bit mask (en_pool); 0 = keep the engine's own */
  pool: number;
}

export const DEFAULT_FM1DUB: Fm1DubConfig = { voice: FM1DUB_VOICE.chord, params: [], pool: 0 };

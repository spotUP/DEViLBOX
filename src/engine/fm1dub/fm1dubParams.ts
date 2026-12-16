/**
 * DUB-1 instrument config. The parameter table itself (241 entries, 235 engine knobs and 6 Song knobs: names,
 * ranges, defaults, value text) is read
 * from Fm1Dub.wasm at runtime (fm1dubWasm.ts), so this file holds only what the host adds: which engine voice the
 * instrument plays, the stored parameter vector and the chord pool.
 */

/** fm1dub_note_on voice numbers (fm1dub-wasm/src/fm1dub_shim.c) */
export const FM1DUB_VOICES = [
  'Chord', 'Ping 1', 'Ping 2', 'Ping 3', 'Ping 4', 'Bass',
  'Kick', 'Shaker', 'Open Hat', 'Rim', 'Clap', 'Drum Kit', 'Noise',
] as const;

export const FM1DUB_VOICE = {
  chord: 0, ping1: 1, bass: 5, kick: 6, shaker: 7, openHat: 8, rim: 9, clap: 10, kit: 11, noise: 12,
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

/** The DUB-1 panel's sections: [first index, end index (exclusive), title] in amb.h enum order */
export const FM1DUB_SECTIONS: [number, number, string][] = [
  [0, 8, 'Layers and Motion'],
  [8, 16, 'Space, Stab Filter and Arrangement'],
  [16, 36, 'Setup, Voices, Bass and Drums'],
  [36, 52, 'Sound Pages'],
  [52, 64, 'Frequency Modulation Pages'],
  [64, 89, 'Chord Slots'],
  [89, 106, 'Drum Patterns'],
  [106, 133, 'Noise, Echo and Throws'],
  [133, 158, 'Layer Vary and Channel Strips'],
  [158, 171, 'Song Structure, Looseness and Drift'],
  [226, 235, 'Filter and Glides'],
  [235, 241, 'Song'],
];

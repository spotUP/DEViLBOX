/**
 * DUBPLATE instrument config. The parameter table (176 entries: names, ranges, defaults, value text) is read from
 * Dubplate.wasm at runtime (dubplateWasm.ts), so this file holds only what the host adds: which engine voice the
 * instrument plays, the stored parameter vector and the chord pool.
 */

/** dubplate_note_on voice numbers (dubplate-wasm/src/dubplate_shim.c) */
export const DUBPLATE_VOICES = ['Pad', 'Bass', 'Acid', 'Pluck', 'Arp', 'Drums'] as const;

export interface DubplateConfig {
  voice: number;
  /** Full engine vector by index; empty = engine defaults (the editor fills it from the wasm table) */
  params: number[];
  /** Chord pool bit mask (en_pool); 0 = keep the engine's own */
  pool: number;
}

export const DEFAULT_DUBPLATE: DubplateConfig = { voice: 0, params: [], pool: 0 };

/** The DUBPLATE panel's sections: [first index, end index (exclusive), title] in amb.h enum order */
export const DUBPLATE_SECTIONS: [number, number, string][] = [
  [0, 9, 'Layers and Tempo'],
  [9, 23, 'Pad and Vinyl'],
  [23, 34, 'Drone'],
  [34, 46, 'Acid'],
  [46, 67, 'Drums and Lanes'],
  [67, 77, 'Space and Global'],
  [77, 98, 'Links, Octaves, Kit, Chords and Drum Drift'],
  [98, 106, 'Pluck'],
  [106, 132, 'Mixer, Reverb and Master'],
  [132, 150, 'Lane Lengths, Density and Source'],
  [150, 176, 'Progression, Bass Line, Feel and Phrase'],
];

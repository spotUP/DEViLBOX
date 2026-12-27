/** The stops the organ has: the order, names and count of aeolus-wasm/src/aeolus_stops.h. */
export interface AeolusStop {
  key: `${'great' | 'swell' | 'pedal'}Stop${number}`;
  name: string;
  /** 1 when a new organ has the stop pulled. */
  on: 0 | 1;
}

export const AEOLUS_STOPS = {
  great: [
    { key: 'greatStop0', name: "Principal 8'", on: 1 },
    { key: 'greatStop1', name: "Octave 4'", on: 0 },
    { key: 'greatStop2', name: "Fifteenth 2'", on: 0 },
    { key: 'greatStop3', name: 'Mixture III', on: 0 },
    { key: 'greatStop4', name: "Flute 8'", on: 1 },
    { key: 'greatStop5', name: "Bourdon 16'", on: 0 },
    { key: 'greatStop6', name: "Trumpet 8'", on: 0 },
  ],
  swell: [
    { key: 'swellStop0', name: "Gedackt 8'", on: 1 },
    { key: 'swellStop1', name: "Salicional 8'", on: 1 },
    { key: 'swellStop2', name: "Voix Celeste 8'", on: 0 },
    { key: 'swellStop3', name: "Oboe 8'", on: 0 },
  ],
  pedal: [
    { key: 'pedalStop0', name: "Subbass 16'", on: 1 },
    { key: 'pedalStop1', name: "Principalbass 8'", on: 0 },
    { key: 'pedalStop2', name: "Trompete 8'", on: 0 },
  ],
} as const satisfies Record<string, readonly AeolusStop[]>;

/** The names of the engine's temperaments, in its order (scales[] in aeolus-wasm/src/scales.cc). */
export const AEOLUS_TEMPERAMENTS = [
  'Pythagorean', 'Meantone 1/4', 'Werckmeister III', 'Kirnberger III', 'Well Tempered', 'Equally Tempered',
  'Vogel/Ahrend', 'Vallotti', 'Kellner', 'Lehman', 'Pure C/F/G',
] as const;

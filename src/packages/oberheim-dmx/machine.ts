/**
 * The DMX: its parameter table, its notes and the reading of stored values, the single source for the synth, both views,
 * the knob page and the MIDI routes. Inventory: thoughts/shared/research/oberheim-dmx-parameter-audit-2026-12-29.md
 */
import type { PackageConfig, PackageParam } from '@engine/registry/SynthDescriptor';

declare module '@typedefs/instrument/defaults' {
  interface InstrumentConfig {
    oberheimDmx?: PackageConfig;
  }
}

/** `button`: a contact that is held, not a setting. A song never stores it closed. */
export interface DmxParam extends PackageParam { button?: true }

/** The eight voice cards in the order of the faders and the drum buttons; `card`: their number in the engine (voice_card.h) */
export const COLUMNS = [
  { key: 'bass', name: 'Bass', card: 0, sounds: ['Bass 1', 'Bass 2', 'Bass 3'] },
  { key: 'snare', name: 'Snare', card: 1, sounds: ['Snare 1', 'Snare 2', 'Snare 3'] },
  { key: 'hihat', name: 'Hi-Hat', card: 2, sounds: ['Hi-Hat Closed', 'Hi-Hat Accent', 'Hi-Hat Open'] },
  { key: 'tom1', name: 'Small Toms', card: 3, sounds: ['Tom 1', 'Tom 2', 'Tom 3'] },
  { key: 'tom2', name: 'Large Toms', card: 4, sounds: ['Tom 4', 'Tom 5', 'Tom 6'] },
  { key: 'cymbal', name: 'Cymbal', card: 7, sounds: ['Ride 1', 'Ride 2', 'Crash'] },
  { key: 'perc1', name: 'Percussion 1', card: 5, sounds: ['Tambourine 1', 'Tambourine 2', 'Rimshot'] },
  { key: 'perc2', name: 'Percussion 2', card: 6, sounds: ['Shaker 1', 'Shaker 2', 'Claps'] },
] as const;

export const SECTIONS = {
  mixer: 'Mixer', tuning: 'Tuning', unit: 'Unit', drums: 'Drum Buttons', keypad: 'Keypad', edit: 'Sequencer Buttons', jacks: 'Rear Jacks',
} as const;

const button = (key: string, name: string, section: string): DmxParam => ({ key, name, section, min: 0, max: 1, def: 0, choices: ['Off', 'On'], button: true });
const drumRow = (variation: number): DmxParam[] => COLUMNS.map((c) => button(`${c.key}_${variation}`, `${c.sounds[variation - 1]} Button`, SECTIONS.drums));
const digit = (n: number): DmxParam => button(`key_${n}`, `Key ${n}`, SECTIONS.keypad);
const key = (id: string, name: string): DmxParam => button(id, `${name} Button`, SECTIONS.edit);
const trigger = (id: string, name: string): DmxParam => button(`trig_${id}`, `${name} Trigger Input`, SECTIONS.jacks);
const FADERS = [...COLUMNS.map((c) => [c.key, c.name]), ['metronome', 'Metronome'], ['master', 'Master']];

/** Same order as Row in dmx-wasm/src/dmx_machine.h. The 48 buttons stand port by port and bit by bit as the firmware reads them. */
export const PARAMS: readonly DmxParam[] = [
  ...FADERS.map(([id, name]): DmxParam => ({ key: `${id}_volume`, name: `${name} Volume`, section: SECTIONS.mixer, min: 0, max: 100, def: 100, continuous: true })),
  ...COLUMNS.map((c): DmxParam => ({ key: `${c.key}_tune`, name: `${c.name} Tune`, section: SECTIONS.tuning, min: 0, max: 100, def: 50, continuous: true })),
  { key: 'output', name: 'Output', section: SECTIONS.unit, min: 0, max: 1, def: 1, choices: ['Mono', 'Stereo'] },
  { key: 'protect', name: 'Memory Protect', section: SECTIONS.unit, min: 0, max: 1, def: 0, choices: ['Off', 'On'] },
  { key: 'cassette', name: 'Cassette Enable', section: SECTIONS.unit, min: 0, max: 1, def: 0, choices: ['Off', 'On'] },
  { key: 'sync_in', name: 'Sync In Plug', section: SECTIONS.jacks, min: 0, max: 1, def: 0, choices: ['Off', 'On'] },
  { key: 'clock_in', name: 'Clock In', section: SECTIONS.jacks, min: 0, max: 3, def: 0, choices: ['Off', 'Song, 24 per Beat', 'Song, 48 per Beat', 'Song, 96 per Beat'] },
  { key: 'velocity', name: 'Note Velocity', section: SECTIONS.unit, min: 0, max: 1, def: 0, choices: ['Level', 'Variation'] },
  ...[2, 3, 4, 5, 6, 7, 8, 9, 0, 1].map(digit),
  button('left', 'Left Arrow', SECTIONS.keypad), button('right', 'Right Arrow', SECTIONS.keypad),
  key('swing', 'Swing'), key('song', 'Song'), key('edit', 'Edit'), key('step', 'Step'),
  key('record', 'Record'), key('erase', 'Erase'), key('copy', 'Copy'), key('length', 'Length'),
  key('play', 'Play/Stop'), key('tempo', 'Tempo'), key('quantize', 'Quantize'), key('signature', 'Time Signature'),
  ...drumRow(3), ...drumRow(2), ...drumRow(1),
  button('foot_start', 'Start Footswitch', SECTIONS.jacks), button('foot_next', 'Next Footswitch', SECTIONS.jacks),
  trigger('bass', 'Bass'), trigger('perc1', 'Percussion 1'), trigger('cymbal', 'Cymbal'), trigger('tom2', 'Large Toms'),
  trigger('tom1', 'Small Toms'), trigger('hihat', 'Hi-Hat'), trigger('snare', 'Snare'), trigger('perc2', 'Percussion 2'),
];

const INDEX = new Map(PARAMS.map((p, i) => [p.key, i]));
export const at = (id: string): number => INDEX.get(id)!;

/** A full row of values from a stored one. A held contact is open again after a load. */
export const dmxValues = (stored?: ReadonlyArray<number | null | undefined>, live = true): number[] =>
  PARAMS.map((p, i) => (p.button && !live ? 0 : stored?.[i] ?? p.def));

export interface DmxSound { card: number; variation: number; name: string }

/** The 24 sounds, card by card, in the order of the panel */
export const SOUNDS: readonly DmxSound[] = COLUMNS.flatMap((c) => c.sounds.map((name, i) => ({ card: c.card, variation: i + 1, name })));

/** C-4: from here up the 24 sounds stand in the order of the panel */
export const FIRST_NOTE = 60;
/** Below it the General MIDI drum map where it has the instrument (the loudest variation on its usual key), the rest beside it */
const GM_NOTES: Readonly<Record<string, number>> = {
  'Bass 1': 34, 'Bass 2': 35, 'Bass 3': 36, 'Snare 1': 33, 'Snare 2': 40, 'Snare 3': 38, 'Hi-Hat Closed': 42, 'Hi-Hat Accent': 44, 'Hi-Hat Open': 46,
  'Tom 1': 50, 'Tom 2': 48, 'Tom 3': 47, 'Tom 4': 45, 'Tom 5': 43, 'Tom 6': 41, 'Ride 1': 53, 'Ride 2': 51, Crash: 49,
  'Tambourine 1': 56, 'Tambourine 2': 54, Rimshot: 37, 'Shaker 1': 58, 'Shaker 2': 57, Claps: 39,
};
export const NOTES: ReadonlyMap<number, DmxSound> = new Map(SOUNDS.flatMap((s, i) => [[FIRST_NOTE + i, s], [GM_NOTES[s.name], s]] as Array<[number, DmxSound]>));

/** The engine numbers of the bass and the snare: three strengths of one sound. Hi-hat, ride, tambourine and shaker have two. */
const THREE = [0, 1], TWO = [2, 7, 5, 6];

/**
 * What a note plays. The unit has no velocity: a drum has up to three strengths, one button each.
 * 'Level': the note names the button and its velocity turns the card down behind its output. 'Variation': the velocity
 * picks the strength as a player picks the button, at the unit's own level. The borders lie between the levels the bass
 * card has (-14, -7.6 and 0 dB); the toms and the sounds with one strength stay as the note says.
 */
export function hitOf(note: number, velocity: number, byVariation: boolean): { card: number; variation: number; level: number } | null {
  const sound = NOTES.get(note);
  if (!sound) return null;
  const { card, variation } = sound;
  if (!byVariation) return { card, variation, level: velocity };
  const strong = velocity >= 0.65;
  if (THREE.includes(card)) return { card, variation: strong ? 3 : velocity >= 0.3 ? 2 : 1, level: 1 };
  if (TWO.includes(card) && variation < 3) return { card, variation: strong ? 2 : 1, level: 1 };
  return { card, variation, level: 1 };
}

/** The battery-backed RAM as numbers for a song: 8192 bytes, four to a number, low byte first */
export const packRam = (ram: Uint8Array): number[] => Array.from({ length: ram.length / 4 }, (_, i) =>
  ram[4 * i] + ram[4 * i + 1] * 0x100 + ram[4 * i + 2] * 0x10000 + ram[4 * i + 3] * 0x1000000);
export const unpackRam = (state: readonly number[]): Uint8Array => Uint8Array.from({ length: state.length * 4 }, (_, i) => Math.floor(state[i >> 2] / 2 ** (8 * (i & 3))) & 255);

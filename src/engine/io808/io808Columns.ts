/**
 * The 808 panel has one knob column per instrument, and some columns serve two drums
 * (RIM SHOT / CLAVES, HAND CLAP / MARACAS, TOM / CONGA). Panel knobs are stored in
 * `config.parameters` as `<column>_<knob>`; the engine, the layout and the faceplate all
 * resolve the column of a drum here.
 */
import type { IO808DrumType } from './IO808Synth';

export type IO808Column =
  | 'kick' | 'snare' | 'ch' | 'oh' | 'clap' | 'rimshot' | 'cowbell' | 'cymbal'
  | 'low_tom' | 'mid_tom' | 'hi_tom';

const COLUMN: Record<IO808DrumType, IO808Column> = {
  kick: 'kick', snare: 'snare', closedHat: 'ch', openHat: 'oh',
  clap: 'clap', maracas: 'clap', rimshot: 'rimshot', clave: 'rimshot',
  cowbell: 'cowbell', cymbal: 'cymbal',
  tomLow: 'low_tom', congaLow: 'low_tom',
  tomMid: 'mid_tom', congaMid: 'mid_tom',
  tomHigh: 'hi_tom', congaHigh: 'hi_tom',
};

/** Panel column of a drum, or undefined for a name the 808 does not have. */
export function io808Column(drum: string): IO808Column | undefined {
  return (COLUMN as Record<string, IO808Column | undefined>)[drum];
}

/** The second sound of a shared column, played when its selector is in position 0. */
export const IO808_ALTERNATE: Partial<Record<IO808DrumType, IO808DrumType>> = {
  rimshot: 'clave', clap: 'maracas',
  tomLow: 'congaLow', tomMid: 'congaMid', tomHigh: 'congaHigh',
};

/** Knob positions of an untouched panel. Level 100 = the loudness the note's velocity asks for. */
export const IO808_DEFAULT_LEVEL = 100;
export const IO808_DEFAULT_MASTER = 75;
export const IO808_DEFAULT_SELECTOR = 1;

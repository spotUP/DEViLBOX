/**
 * Macros and modulators of one instrument (owner decisions: thoughts/shared/plans/2026-12-23-macros-modulators.md, 9).
 * Stored on the instrument, so they are saved, copied and deleted with it. The value they add is never stored.
 */
import type { WobbleLFOSync } from './tonejs';

export type ModulatorShape = 'sine' | 'triangle' | 'saw' | 'square' | 'sampleHold';

/** How fast a clocked source runs: a note length of the song, or cycles per second when `sync` is 'free'. */
interface ModulatorRate {
  sync: WobbleLFOSync;
  rateHz: number;
}

/** A macro knob, 0..1. It is a parameter itself, `macro.<id>`: lanes, MIDI and modulators can move it. */
export interface MacroSource { id: string; kind: 'macro'; name: string; value: number }
/** Swings -1..1. */
export interface LfoSource extends ModulatorRate { id: string; kind: 'lfo'; name: string; shape: ModulatorShape }
/** 0 to 1 and back to 0, started by every note. */
export interface EnvelopeSource { id: string; kind: 'envelope'; name: string; attackMs: number; decayMs: number }
/** Holds each level (0..1) for one length of its rate. */
export interface StepsSource extends ModulatorRate { id: string; kind: 'steps'; name: string; steps: number[] }

export type ModulationSource = MacroSource | LfoSource | EnvelopeSource | StepsSource;
export type ModulatorSource = Exclude<ModulationSource, MacroSource>;

/** `amount` -1..1: how much of the knob's whole travel the source moves it. One route per source and parameter. */
export interface ModulationRoute { sourceId: string; parameter: string; amount: number }

export interface InstrumentModulators {
  sources: ModulationSource[];
  routes: ModulationRoute[];
}

export const MACRO_PREFIX = 'macro.';
export const macroParameter = (macroId: string): string => MACRO_PREFIX + macroId;

/** What an instrument without stored macros shows: four macros at zero, nothing assigned. */
export const DEFAULT_MODULATORS: InstrumentModulators = {
  sources: [1, 2, 3, 4].map((n) => ({ id: `macro${n}`, kind: 'macro' as const, name: `Macro ${n}`, value: 0 })),
  routes: [],
};

/** Odin2 parameters between 0..1 (its own editor, MIDI) and real units (engine, song), as JUCE's NormalisableRange does it. */
import { ODIN2_PARAM_TABLE } from './odin2ParamTable';
import type { PatchEdits } from './patchKnobs';

export function odin2ToUnits(name: string, normalized: number): number {
  const [min, max, skew, , whole] = ODIN2_PARAM_TABLE[name];
  const value = min + (max - min) * Math.min(1, Math.max(0, normalized)) ** (1 / skew);
  // The editor hands over a 32-bit float: no more digits than it holds.
  return whole ? Math.round(value) : Number(value.toPrecision(6));
}

export function odin2ToNormalized(name: string, value: number): number {
  const [min, max, skew] = ODIN2_PARAM_TABLE[name];
  return Math.min(1, Math.max(0, (value - min) / (max - min))) ** skew;
}

/** What every parameter stands at: the turned knob, else the patch file, else the engine default. */
export function odin2ShownValues(knobs: PatchEdits['knobs'], patch: Record<string, number>): Record<string, number> {
  return Object.fromEntries(Object.entries(ODIN2_PARAM_TABLE).map(([name, [, , , def]]) => [name, knobs?.[name] ?? patch[name] ?? def]));
}

/**
 * ProTrekkr 303 editor logic (hitchhikr/protrekkr src/editors/editor_303.cpp): the step and pattern operations
 * of the original on-screen controls, over the song fields of ptk_shim.cpp ('303.tone' / '303.flags' index
 * unit * 512 + pattern * 16 + step, '303.length' unit * 32 + pattern, the knobs per unit).
 * Every write is a field edit (Export and the next Play carry it) and is sent to the running replayer.
 */
import { setProTrekkrField } from './protrekkrFieldEdits';

/** Bits of a step's flags word (Save_303_Data): pause = 1 means the step plays a note. */
export const PTK303_SLIDE = 1;
export const PTK303_ACCENT = 2;
export const PTK303_UP = 4;
export const PTK303_DOWN = 8;
export const PTK303_NOTE = 16;

export const ptk303StepIndex = (unit: number, pattern: number, step: number): number => unit * 512 + pattern * 16 + step;
export const ptk303PatternIndex = (unit: number, pattern: number): number => unit * 32 + pattern;

/** Step Forward / Step Back: wraps inside the pattern length. */
export function ptk303WrapStep(step: number, delta: number, length: number): number {
  const n = Math.max(1, length);
  return (((step + delta) % n) + n) % n;
}

/** All Notes Up / Down: every tone moves one semitone, a tone at the edge (0 or 12) stays. */
export function ptk303ShiftTones(tones: readonly number[], delta: 1 | -1): number[] {
  return tones.map((t) => (delta > 0 ? (t < 12 ? t + 1 : t) : (t > 0 ? t - 1 : t)));
}

export interface Ptk303PatternData { tone: number[]; flags: number[] }

/** Random Tones / Random Flags / Random Notes / Clear / Reset of one pattern (editor_303.cpp). */
export function ptk303PatternOp(p: Ptk303PatternData, op: 'randomTones' | 'randomFlags' | 'randomNotes' | 'clear' | 'reset',
  rand: (n: number) => number = (n) => Math.floor(Math.random() * n)): Ptk303PatternData {
  const keep = (f: number, mask: number, bits: number) => ((f & ~mask) | bits) >>> 0;
  const ALL = PTK303_SLIDE | PTK303_ACCENT | PTK303_UP | PTK303_DOWN | PTK303_NOTE;
  switch (op) {
    case 'randomTones': return { tone: p.tone.map(() => rand(13)), flags: [...p.flags] };
    case 'randomFlags': return { tone: [...p.tone], flags: p.flags.map((f) => keep(f, PTK303_SLIDE | PTK303_UP | PTK303_DOWN | PTK303_ACCENT,
      (rand(2) ? PTK303_SLIDE : 0) | (rand(2) ? PTK303_UP : 0) | (rand(2) ? PTK303_DOWN : 0) | (rand(2) ? PTK303_ACCENT : 0))) };
    case 'randomNotes': return { tone: [...p.tone], flags: p.flags.map((f) => keep(f, PTK303_NOTE, rand(2) ? PTK303_NOTE : 0)) };
    case 'clear': return { tone: p.tone.map(() => 0), flags: p.flags.map((f) => keep(f, ALL, 0)) };
    case 'reset': return { tone: p.tone.map(() => 0), flags: p.flags.map((f) => keep(f, ALL, PTK303_NOTE)) };
  }
}

function engine(run: (e: import('./ProTrekkrEngine').ProTrekkrEngine) => void): void {
  void import('./ProTrekkrEngine').then(({ ProTrekkrEngine }) => { if (ProTrekkrEngine.hasInstance()) run(ProTrekkrEngine.getInstance()); });
}

/** Write one step: field edits plus the live replayer. */
export function setPtk303Step(unit: number, pattern: number, step: number, tone: number, flags: number): void {
  const i = ptk303StepIndex(unit, pattern, step);
  setProTrekkrField('303.tone', i, tone);
  setProTrekkrField('303.flags', i, flags >>> 0);
  engine((e) => e.set303Step(unit, pattern, step, tone, flags >>> 0));
}

/** Write any other 303 field (knobs, waveform, scale, length, selected pattern): field edit plus the live replayer. */
export function setPtk303Field(name: string, index: number, value: number): void {
  setProTrekkrField(name, index, value);
  engine((e) => e.setField(name, index, value));
}

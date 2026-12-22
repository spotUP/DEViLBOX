/**
 * Where a note of the loaded SunVox song goes when its module is a MultiSynth.
 *
 * A MultiSynth makes no sound: it passes every note on to the modules on its outputs. SunVox does that inside its own
 * engine, so a generator behind it whose instrument is another synth gets its notes from here (hybrid playback).
 * The controllers and curves come from the shipped SunVox library, and the mapping below is measured on it
 * (src/lib/song/__tests__/sunvoxSongShowsItsNotes.test.ts asks the library again on every run).
 */
import type { SunVoxModuleGraphEntry } from '@/engine/sunvox/SunVoxEngine';

export interface SunVoxRoutedNote {
  /** SunVox module that sounds the note. */
  moduleId: number;
  /** SunVox note number (1 = C0); a transpose can take it outside 1..96. */
  note: number;
  /** 0..1 */
  velocity: number;
}

let songModules = new Map<number, SunVoxModuleGraphEntry>();

/** The module graph of the loaded song; empty when no song is loaded. */
export function setSunVoxSongGraph(graph: SunVoxModuleGraphEntry[]): void {
  songModules = new Map(graph.map((m) => [m.id, m]));
}

/**
 * One note through one MultiSynth; velocity 0..1.
 * shortcut: Random pitch, Random velocity and the option switches (static note, trigger, ...) are not applied: the
 * library draws the random values itself and has no call that reads the switches. Upgrade when it gets one.
 */
export function throughMultiSynth(ms: SunVoxModuleGraphEntry, note: number, velocity: number): { note: number; velocity: number } {
  const ctl = (name: string, neutral: number) => ms.controls.find((c) => c.name === name)?.value ?? neutral;
  const [noteToVelocity, velocityToVelocity, noteToPitch] = ms.curves ?? [];
  const at = (key: number) => Math.max(0, Math.min(127, key - 1));
  const influence = ctl('Curve2 influence', 256) / 256;
  const curved = velocityToVelocity?.[Math.round(velocity * 256)] ?? velocity;
  const semitone = noteToPitch ? noteToPitch[at(note)] * 256 - 64 : at(note);
  const shift = ctl('Transpose', 128) - 128 + (ctl('Finetune', 256) - 256) / 256;
  // The note to velocity curve (a key split) is read at the transposed note; the pitch curve does not move it.
  const level = noteToVelocity?.[at(Math.round(note + shift))] ?? 1;
  return {
    note: 1 + Math.round(semitone + shift),
    velocity: (velocity + (curved - velocity) * influence) * level * ctl('Velocity', 256) / 256,
  };
}

/**
 * The notes that reach other modules when the song plays `note` on MultiSynth `moduleId`. Nothing for any other module.
 * A note that arrives at one module twice at the same pitch is one note; one a curve silences (a key split) is none.
 * `vv` is the velocity column: 0 = empty (full), 1..129 = 0..100%.
 */
export function sunVoxNotesThroughMultiSynth(moduleId: number, note: number, vv: number): SunVoxRoutedNote[] {
  const found = new Map<string, SunVoxRoutedNote>();
  const visit = (id: number, n: number, velocity: number, path: number[]): void => {
    const module = songModules.get(id);
    if (module?.typeName !== 'MultiSynth' || path.includes(id)) return;
    const out = throughMultiSynth(module, n, velocity);
    if (out.velocity <= 0) return;
    for (const next of module.outputs) {
      if (songModules.get(next)?.typeName === 'MultiSynth') visit(next, out.note, out.velocity, [...path, id]);
      else if (!found.has(`${next}:${out.note}`)) found.set(`${next}:${out.note}`, { moduleId: next, ...out });
    }
  };
  visit(moduleId, note, vv > 0 ? Math.min(1, (vv - 1) / 128) : 1, []);
  return [...found.values()];
}

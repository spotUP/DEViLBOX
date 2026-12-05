/**
 * Audition for the Chord Progression dialog: plays chords through the instrument, writes no cells.
 * Uses the same ToneEngine poly-note path as the instrument test keyboard.
 */
import { getToneEngine } from '@engine/ToneEngine';
import { xmNoteShortName } from '@/lib/chordDefinitions';
import type { InstrumentConfig } from '@typedefs/instrument';
import { progressionPreviewHits } from './planner';
import type { Progression, Rhythm } from './theory';

async function ready(inst: InstrumentConfig): Promise<void> {
  const engine = getToneEngine();
  if (!engine.isContextActuallyRunning()) await engine.init();
  await engine.ensureInstrumentReady(inst);
}

function attack(inst: InstrumentConfig, notes: number[]): void {
  const engine = getToneEngine();
  for (const n of notes) engine.triggerPolyNoteAttack(inst.id, xmNoteShortName(n), 0.8, inst);
}

function release(inst: InstrumentConfig, notes: number[]): void {
  const engine = getToneEngine();
  for (const n of notes) engine.triggerPolyNoteRelease(inst.id, xmNoteShortName(n), inst);
}

/** Play one chord for `seconds`. */
export async function auditionChord(inst: InstrumentConfig, notes: number[], seconds = 0.8): Promise<void> {
  await ready(inst);
  attack(inst, notes);
  setTimeout(() => release(inst, notes), seconds * 1000);
}

/**
 * Loop the progression with the chosen rhythm at `rowSeconds` per row until the returned stop function runs.
 * shortcut: setTimeout timing (a few ms jitter), fine for an audition; move to Tone.Transport if it must sync to the song.
 */
export function startProgressionLoop(
  inst: InstrumentConfig,
  progression: Progression,
  rhythm: Rhythm,
  rowSeconds: number,
): () => void {
  const hits = progressionPreviewHits(progression, rhythm);
  const total = progression.slots.reduce((s, x) => s + Math.max(1, x.rows), 0);
  const timers: ReturnType<typeof setTimeout>[] = [];
  let stopped = false;
  const cycle = () => {
    if (stopped || !hits.length) return;
    for (const h of hits) {
      timers.push(setTimeout(() => { if (!stopped) attack(inst, h.notes); }, h.row * rowSeconds * 1000));
      timers.push(setTimeout(() => release(inst, h.notes), (h.row + h.rows) * rowSeconds * 1000 - 5));
    }
    timers.push(setTimeout(cycle, total * rowSeconds * 1000));
  };
  void ready(inst).then(cycle);
  return () => {
    stopped = true;
    timers.forEach(clearTimeout);
    getToneEngine().releaseAllPolyNotes(inst.id, inst);
  };
}

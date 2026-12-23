/**
 * Owner, 2026-12-23, on last blow.sunvox: "wrong octace when i jam on the keyboard". The synths sent the MIDI number of a
 * key as the SunVox note byte, which counts from C-0 = 1: every key sounded 11 semitones above the note it wrote.
 * Which octave a note sounds in is up to the module: on the shipped library A-4 is 880 Hz on Generator and 440 Hz on FMX.
 */
import { describe, it, expect } from 'vitest';
import { SunVoxSynth } from '../SunVoxSynth';
import { SunVoxEngine } from '../SunVoxEngine';
import { SunVoxModularSynth } from '@/engine/sunvox-modular/SunVoxModularSynth';
import { sunVoxPatternEvent } from '@/lib/song/sunvoxTimeline';
import { midiToNoteValue } from '@/lib/tracker/noteValue';
import type { TrackerCell } from '@/types';

/** The note byte the player gets from a cell holding the note a key writes. */
function byteOfCell(midi: number): number {
  const cell: TrackerCell = { note: midiToNoteValue(midi), instrument: 0, volume: 0, effTyp: 0, eff: 0, effTyp2: 0, eff2: 0 };
  return sunVoxPatternEvent({ pattern: 0, track: 0, line: 0, lines: 1 }, 0, cell, { note: cell.note })!.nn;
}

describe('a key plays the note it writes', () => {
  it.each<[string, object, object]>([
    ['SunVoxSynth', SunVoxSynth.prototype, { _moduleId: 1 }],
    ['SunVoxModularSynth', SunVoxModularSynth.prototype, { _noteTargetSvId: 1 }],
  ])('%s, by name and by number', (_name, proto, target) => {
    const sent: number[] = [];
    const engine = Object.create(SunVoxEngine.prototype) as object;
    Object.assign(engine, { workletNode: { port: { postMessage: (m: { note: number }) => sent.push(m.note) } } });
    const synth = Object.assign(Object.create(proto), { engine, _handle: 0, _disposed: false }, target) as Pick<SunVoxSynth, 'triggerAttack'>;
    const names = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];
    for (let midi = 12; midi <= 107; midi++) {
      sent.length = 0;
      synth.triggerAttack(`${names[midi % 12]}${Math.floor(midi / 12) - 1}`, undefined, 1);
      synth.triggerAttack(midi, undefined, 1);
      expect(sent, `MIDI ${midi}`).toEqual([byteOfCell(midi), byteOfCell(midi)]);
    }
  });
});

/**
 * The one place a pitch-wheel position becomes a synth's own pitchBend() argument.
 *
 * Synths expose pitchBend() with different argument forms (measured in their
 * TS class and the C++ behind the worklet). The wheel arrives as -1..1
 * (centre 0); every synth bends +-2 semitones at the ends.
 */
import { VSTBridgeSynth } from './vstbridge/VSTBridgeSynth';
import { RdPianoSynth } from './rdpiano/RdPianoSynth';
import { ES5503Synth } from './es5503/ES5503Synth';
import { SN76477Synth } from './sn76477/SN76477Synth';
import { TR707Synth } from './tr707/TR707Synth';
import { YMOPQSynth } from './ymopq/YMOPQSynth';
import { OPL3Synth } from './opl3/OPL3Synth';
import { TunefishSynth } from './tunefish/TunefishSynth';

const BEND_RANGE_SEMITONES = 2;

interface PitchBendable { pitchBend(value: number, extra?: number): void }

export const hasPitchBend = (synth: unknown): synth is PitchBendable =>
  typeof (synth as { pitchBend?: unknown } | null)?.pitchBend === 'function';

interface RawMidiSynth { midiIn(status: number, d1: number, d2: number): void }

/** Channel aftertouch reaches the synths that read raw MIDI; no other engine has an input for it. */
export const hasAftertouch = (synth: unknown): synth is RawMidiSynth =>
  typeof (synth as { midiIn?: unknown } | null)?.midiIn === 'function';

/** Send a 0..1 channel aftertouch to every synth that takes it; false when none of them does. */
export function applyAftertouch(synths: readonly unknown[], pressure: number): boolean {
  const takers = synths.filter(hasAftertouch);
  for (const s of takers) s.midiIn(0xD0, Math.round(Math.max(0, Math.min(1, pressure)) * 127), 0);
  return takers.length > 0;
}

/** Signed 14-bit MIDI pitch-bend (-8192..8191, centre 0) to -1..1 with both ends reached. */
export const pitchBend14ToUnit = (value: number): number =>
  Math.max(-1, Math.min(1, value / (value < 0 ? 8192 : 8191)));

/** Send a -1..1 wheel position to one synth in the form its pitchBend() expects. */
export function sendPitchWheel(synth: PitchBendable, bend: number): void {
  const b = Math.max(-1, Math.min(1, bend));
  if (synth instanceof VSTBridgeSynth || synth instanceof RdPianoSynth
      || synth instanceof ES5503Synth || synth instanceof SN76477Synth) {
    synth.pitchBend(Math.round(8192 + b * 8191)); // unsigned 14-bit, centre 8192
  } else if (synth instanceof TR707Synth || synth instanceof YMOPQSynth) {
    synth.pitchBend(Math.round(b * (b < 0 ? 8192 : 8191))); // signed 14-bit
  } else if (synth instanceof OPL3Synth) {
    synth.pitchBend(b * BEND_RANGE_SEMITONES);
  } else if (synth instanceof TunefishSynth) {
    const semitones = b * BEND_RANGE_SEMITONES;
    const whole = Math.trunc(semitones);
    synth.pitchBend(whole, Math.round((semitones - whole) * 100));
  } else {
    // DX7, K-WASUB and the MAME float chips (MSM5232, TIA, VASynth, ...) take -1..1
    synth.pitchBend(b);
  }
}

/** Bend every synth that has pitchBend(); false when none of them has one. */
export function applyPitchWheel(synths: readonly unknown[], bend: number): boolean {
  let sent = false;
  for (const s of synths) {
    if (hasPitchBend(s)) { sendPitchWheel(s, bend); sent = true; }
  }
  return sent;
}

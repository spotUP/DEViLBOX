/**
 * useTingRepeat.ts - Note Repeat of Up Rough Ting, both views: a held pad is let go and pressed again at the Timing.
 * Every repeat goes through the same call as a pad press, so the sound and the pattern recording are those of a press.
 * The song plays: the repeats fall on the grid of the song clock (songClock.ts). The song is stopped: they run at the
 * song tempo from the press. A repeat is as loud as the pad is pressed then, when the pointer or the keyboard gives a pressure. It stops on release (the pad sends one on pointer up, cancel and lost focus), when the
 * window loses focus, when Note Repeat goes off and when the view closes.
 * Latched, as on the box with its Shift key: a pad pressed with Shift, or while `latch` is on, repeats on after it is let go, until
 * it is pressed again, Note Repeat goes off or the view closes. `arpeggio`: the pads that are down or latched sound in turn, one at a
 * time, in the order they were pressed. How a latched pad ends, and that a pad which joins waits for its turn, are our choice.
 */
import { useEffect, useRef } from 'react';
import { onSongRow } from '@/engine/songClock';
import { useTransportStore } from '@/stores/useTransportStore';
import { getDevilboxAudioContext } from '@/utils/audio-context';
import { tingPointerPressure } from './useTingPunch';

/** Repeats in a quarter note, by the Timing choice: Quarter, Eighth, Eighth Triplet, Sixteenth, Sixteenth Triplet, Thirty-second. */
export const TING_REPEAT_PER_QUARTER: readonly number[] = [1, 2, 3, 4, 6, 8];
/** The Timing choices by name, in that order, and the one a view starts with. */
export const TING_REPEAT_NAMES: readonly string[] = ['Quarter', 'Eighth', 'Eighth Triplet', 'Sixteenth', 'Sixteenth Triplet', 'Thirty-second'];
export const TING_REPEAT_DEFAULT = 3;

/**
 * Milliseconds to the next repeat. `beat`: where the song is now, in quarter notes, or null when it is stopped.
 * A grid point nearer than a fifth of a step is skipped: the press or the repeat before it has just sounded.
 */
export function tingRepeatWait(timing: number, bpm: number, beat: number | null): number {
  const step = 1 / (TING_REPEAT_PER_QUARTER[timing] ?? 4), quarter = 60000 / Math.max(1, bpm);
  if (beat === null) return step * quarter;
  let next = Math.ceil(beat / step) * step;
  if (next - beat < step / 5) next += step;
  return (next - beat) * quarter;
}

/** The place of the arpeggio's timer among those of the pads. */
const TURN = -1;
const clock = (): number => performance.now();

/** A pad goes down or up. `pressure` comes with a repeat only: 1 to 255 of the pointer, 0 when it gives none. */
export type TingPlayPad = (pad: number, down: boolean, pressure?: number) => void;

export function useTingRepeat(play: TingPlayPad, on: boolean, timing: number, { latch = false, arpeggio = false } = {}): (pad: number, down: boolean) => void {
  const now = useRef({ play, on, timing, latch, arpeggio });
  useEffect(() => { now.current = { play, on, timing, latch, arpeggio }; });
  const timers = useRef(new Map<number, ReturnType<typeof setTimeout>>());
  const latched = useRef(new Set<number>());
  /** The arpeggio: its pads in press order, the place of the one that sounds, or sounded last, and its one timer (TURN in `timers`). */
  const order = useRef<number[]>([]);
  const turn = useRef({ at: 0, sounds: false });
  /** shortcut: one pressure for all pads held at once, that of the pointer that moved last; keep one per pointer when a multi-touch pressure screen is used */
  const pressed = useRef(0);
  const shift = useRef(false);
  /** the last row of the song: its beat, its real tempo and when it sounds, in milliseconds of performance.now() */
  const song = useRef<{ at: number; beat: number; bpm: number } | null>(null);

  const stop = (pad: number): void => { clearTimeout(timers.current.get(pad)); timers.current.delete(pad); };
  const wait = (pad: number, repeat: () => void): void => {
    const state = useTransportStore.getState(), row = state.isPlaying ? song.current : null, bpm = row?.bpm ?? state.bpm;
    const beat = row ? row.beat + (clock() - row.at) * bpm / 60000 : null;
    timers.current.set(pad, setTimeout(() => { repeat(); wait(pad, repeat); }, tingRepeatWait(now.current.timing, bpm, beat)));
  };
  const again = (pad: number) => (): void => {
    now.current.play(pad, false);
    now.current.play(pad, true, pressed.current);
  };
  const next = (): void => {
    const pads = order.current, { at, sounds } = turn.current;
    if (sounds) now.current.play(pads[at], false);
    turn.current = { at: (at + 1) % pads.length, sounds: true };
    now.current.play(pads[turn.current.at], true, pressed.current);
  };
  /** The pad is out of the repeats and silent. */
  const end = (pad: number): void => {
    latched.current.delete(pad);
    const place = order.current.indexOf(pad);
    stop(pad);
    if (place < 0) { now.current.play(pad, false); return; }
    const { at, sounds } = turn.current;
    if (place === at && sounds) now.current.play(pad, false);
    order.current.splice(place, 1);
    // the one behind it is next, also when it was the one that sounded
    turn.current = { at: place <= at ? at - 1 : at, sounds: sounds && place !== at };
    if (!order.current.length) stop(TURN);
  };
  const endRef = useRef(end);
  useEffect(() => { endRef.current = end; });

  // The view closes. Before the effect below, whose clean-up forgets the timers
  useEffect(() => {
    const all = timers.current, pads = order.current;
    return () => { for (const pad of [...all.keys(), ...pads]) if (pad !== TURN) endRef.current(pad); };
  }, []);
  // Note Repeat off: a pad that is still down stays down without repeats. What nobody holds, and an arpeggio, ends
  useEffect(() => {
    const all = timers.current, kept = latched.current, pads = order.current;
    return () => {
      for (const pad of [...new Set([...kept, ...pads])]) endRef.current(pad);
      for (const pad of [...all.keys()]) { clearTimeout(all.get(pad)); all.delete(pad); }
    };
  }, [on, arpeggio]);
  useEffect(() => {
    const all = timers.current, kept = latched.current, pads = order.current;
    const lose = (): void => { shift.current = false; for (const pad of [...all.keys(), ...pads]) if (pad !== TURN && !kept.has(pad)) endRef.current(pad); };
    const off = onSongRow((row) => {
      let ahead = 0;
      try { ahead = (row.time - getDevilboxAudioContext().currentTime) * 1000; } catch { /* no audio yet: the row is now */ }
      song.current = { at: clock() + (Number.isFinite(ahead) ? ahead : 0), beat: row.beat, bpm: row.bpm };
    });
    // a pad let go outside the window never tells us
    window.addEventListener('blur', lose);
    const press = (e: PointerEvent): void => { pressed.current = tingPointerPressure(e) ?? 0; };
    // before the pad itself hears of the press
    const shifted = (e: PointerEvent | KeyboardEvent): void => { shift.current = e.shiftKey; };
    window.addEventListener('pointerdown', press);
    window.addEventListener('pointermove', press);
    window.addEventListener('pointerdown', shifted, true);
    window.addEventListener('keydown', shifted, true);
    window.addEventListener('keyup', shifted, true);
    return () => {
      off();
      window.removeEventListener('blur', lose);
      window.removeEventListener('pointerdown', press);
      window.removeEventListener('pointermove', press);
      window.removeEventListener('pointerdown', shifted, true);
      window.removeEventListener('keydown', shifted, true);
      window.removeEventListener('keyup', shifted, true);
    };
  }, []);

  return (pad, down) => {
    if (!down) { if (!latched.current.has(pad)) end(pad); return; }
    if (latched.current.has(pad)) { end(pad); return; }
    const { on, latch, arpeggio } = now.current;
    if (on && (latch || shift.current)) latched.current.add(pad);
    if (on && arpeggio) {
      if (order.current.includes(pad)) return;
      order.current.push(pad);
      if (order.current.length > 1) return;
      turn.current = { at: 0, sounds: true };
      now.current.play(pad, true);
      wait(TURN, next);
      return;
    }
    stop(pad);
    now.current.play(pad, true);
    if (on) wait(pad, again(pad));
  };
}

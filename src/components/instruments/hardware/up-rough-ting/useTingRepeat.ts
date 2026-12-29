/**
 * useTingRepeat.ts - Note Repeat of Up Rough Ting, both views: a held pad is let go and pressed again at the Timing.
 * Every repeat goes through the same call as a pad press, so the sound and the pattern recording are those of a press.
 * The song plays: the repeats fall on the grid of the song clock (songClock.ts). The song is stopped: they run at the
 * song tempo from the press. A repeat is as loud as the pad is pressed then, when the pointer or the keyboard gives a pressure. It stops on release (the pad sends one on pointer up, cancel and lost focus), when the
 * window loses focus, when Note Repeat goes off and when the view closes.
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

const clock = (): number => performance.now();

/** A pad goes down or up. `pressure` comes with a repeat only: 1 to 255 of the pointer, 0 when it gives none. */
export type TingPlayPad = (pad: number, down: boolean, pressure?: number) => void;

export function useTingRepeat(play: TingPlayPad, on: boolean, timing: number): (pad: number, down: boolean) => void {
  const now = useRef({ play, on, timing });
  useEffect(() => { now.current = { play, on, timing }; });
  const timers = useRef(new Map<number, ReturnType<typeof setTimeout>>());
  /** shortcut: one pressure for all pads held at once, that of the pointer that moved last; keep one per pointer when a multi-touch pressure screen is used */
  const pressed = useRef(0);
  /** the last row of the song: its beat, its real tempo and when it sounds, in milliseconds of performance.now() */
  const song = useRef<{ at: number; beat: number; bpm: number } | null>(null);

  const stop = (pad: number): void => { clearTimeout(timers.current.get(pad)); timers.current.delete(pad); };
  const wait = (pad: number): void => {
    const state = useTransportStore.getState(), row = state.isPlaying ? song.current : null, bpm = row?.bpm ?? state.bpm;
    const beat = row ? row.beat + (clock() - row.at) * bpm / 60000 : null;
    timers.current.set(pad, setTimeout(() => {
      now.current.play(pad, false);
      now.current.play(pad, true, pressed.current);
      wait(pad);
    }, tingRepeatWait(now.current.timing, bpm, beat)));
  };

  useEffect(() => { if (!on) for (const pad of [...timers.current.keys()]) stop(pad); }, [on]);
  useEffect(() => {
    const all = timers.current;
    const end = (): void => { for (const pad of [...all.keys()]) { stop(pad); now.current.play(pad, false); } };
    const off = onSongRow((row) => {
      let ahead = 0;
      try { ahead = (row.time - getDevilboxAudioContext().currentTime) * 1000; } catch { /* no audio yet: the row is now */ }
      song.current = { at: clock() + (Number.isFinite(ahead) ? ahead : 0), beat: row.beat, bpm: row.bpm };
    });
    // a pad let go outside the window never tells us
    window.addEventListener('blur', end);
    const press = (e: PointerEvent): void => { pressed.current = tingPointerPressure(e) ?? 0; };
    window.addEventListener('pointerdown', press);
    window.addEventListener('pointermove', press);
    return () => {
      off();
      window.removeEventListener('blur', end);
      window.removeEventListener('pointerdown', press);
      window.removeEventListener('pointermove', press);
      end();
    };
  }, []);

  return (pad, down) => {
    stop(pad);
    now.current.play(pad, down);
    if (down && now.current.on) wait(pad);
  };
}

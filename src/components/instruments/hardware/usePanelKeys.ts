/**
 * usePanelKeys.ts - the drawn keys of a hardware panel play the instrument: through the engine, the way the
 * instrument list plays it. Press plays, letting go or leaving the key releases, a held pointer plays the keys it slides onto.
 */
import { useEffect, useRef, useState } from 'react';
import type React from 'react';
import * as Tone from 'tone';
import { getToneEngine } from '@engine/ToneEngine';
import { useInstrumentStore } from '@stores/useInstrumentStore';

const KEY_NAMES = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'] as const;
/** MIDI 60 is C4, the octave numbers of the pattern grid. */
export const noteName = (midi: number): string => `${KEY_NAMES[midi % 12]}${Math.floor(midi / 12) - 1}`;
export const isBlackKey = (midi: number): boolean => KEY_NAMES[midi % 12].includes('#');

export function usePanelKeys(instrumentId: number | undefined, velocity = 0.8, onPlay?: (note: string) => void) {
  const [down, setDown] = useState<ReadonlySet<number>>(new Set());
  const held = useRef(new Set<number>());

  const play = (midi: number, on: boolean) => {
    if (on === held.current.has(midi)) return;
    if (on) held.current.add(midi); else held.current.delete(midi);
    setDown(new Set(held.current));
    const instrument = useInstrumentStore.getState().instruments.find((i) => i.id === instrumentId);
    if (!instrument) return;
    const engine = getToneEngine();
    if (!on) { engine.triggerNoteRelease(instrument.id, noteName(midi), Tone.now(), instrument); return; }
    onPlay?.(noteName(midi));
    void engine.ensureInstrumentReady(instrument).then(() => {
      if (held.current.has(midi)) engine.triggerNoteAttack(instrument.id, noteName(midi), Tone.now(), velocity, instrument);
    });
  };
  const playRef = useRef(play);
  useEffect(() => { playRef.current = play; });
  useEffect(() => () => { for (const midi of [...held.current]) playRef.current(midi, false); }, []);

  const keyProps = (midi: number) => ({
    role: 'button', 'aria-label': `Key ${noteName(midi)}`, 'aria-pressed': down.has(midi), style: { cursor: 'pointer', touchAction: 'none' as const },
    onPointerDown: (e: React.PointerEvent) => {
      e.preventDefault();
      // A finger is captured by the key it lands on, and then never enters the next one
      try { e.currentTarget.releasePointerCapture(e.pointerId); } catch { /* a mouse has no capture */ }
      play(midi, true);
    },
    onPointerUp: () => play(midi, false),
    onPointerLeave: () => play(midi, false),
    onPointerCancel: () => play(midi, false),
    // A pointer that is already down plays the keys it slides onto
    onPointerEnter: (e: React.PointerEvent) => { if (e.buttons === 1) play(midi, true); },
  });
  return { down, play, keyProps };
}

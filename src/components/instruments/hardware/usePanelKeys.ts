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
  /** The press that holds each key: a key let go and pressed again while the synth still loads plays once. */
  const held = useRef(new Map<number, symbol>());

  const play = (midi: number, on: boolean, keyVelocity = velocity) => {
    if (on === held.current.has(midi)) return;
    const press = Symbol();
    if (on) held.current.set(midi, press); else held.current.delete(midi);
    setDown(new Set(held.current.keys()));
    const { instruments, previewInstrument } = useInstrumentStore.getState();
    // The dialog for a new instrument plays one that is not in the song yet
    const instrument = [...instruments, previewInstrument].find((i) => i?.id === instrumentId);
    if (!instrument) return;
    const engine = getToneEngine();
    if (!on) { engine.triggerNoteRelease(instrument.id, noteName(midi), Tone.now(), instrument); return; }
    onPlay?.(noteName(midi));
    void engine.ensureInstrumentReady(instrument).then(() => {
      if (held.current.get(midi) === press) engine.triggerNoteAttack(instrument.id, noteName(midi), Tone.now(), keyVelocity, instrument);
    });
  };
  const playRef = useRef(play);
  useEffect(() => { playRef.current = play; });
  // Also when the panel turns to another instrument: playRef still plays the one that was left
  useEffect(() => () => { for (const midi of [...held.current.keys()]) playRef.current(midi, false); }, [instrumentId]);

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

/** The keyboard inside a plugin's own view: its bridge calls `window[callback]` with each key, velocity 0 to 127. */
export function usePluginKeys(instrumentId: number | undefined, callback: string) {
  const { play } = usePanelKeys(instrumentId);
  const playRef = useRef(play);
  useEffect(() => { playRef.current = play; });
  const plays = instrumentId !== undefined;
  useEffect(() => {
    if (!plays) return undefined; // the panel of an effect: leave the callback to the synth's
    const page = window as unknown as Record<string, unknown>;
    // JUCE gives velocity 0 at the very top of a key
    page[callback] = (type: 'noteOn' | 'noteOff', midi: number, velocity: number) => playRef.current(midi, type === 'noteOn', Math.max(1, velocity) / 127);
    return () => { delete page[callback]; };
  }, [callback, plays]);
}

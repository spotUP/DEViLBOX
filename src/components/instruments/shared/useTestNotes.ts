/**
 * Playing an instrument by hand from keys on the screen: a note sounds from press to release. One source for the test
 * keyboard and for the keys under the editor of a phone held sideways.
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import type { InstrumentConfig } from '@typedefs/instrument';
import { ToneEngine } from '@engine/ToneEngine';
import { useSettingsStore } from '@stores/useSettingsStore';

export function useTestNotes(instrument: InstrumentConfig) {
  const [activeNotes, setActiveNotes] = useState<Set<string>>(new Set());
  const engineRef = useRef(ToneEngine.getInstance());
  const activeNotesRef = useRef<Set<string>>(new Set());
  // Single shared init promise — prevents concurrent init() calls from rapid key presses.
  const initPromiseRef = useRef<Promise<void> | null>(null);

  useEffect(() => {
    activeNotesRef.current = activeNotes;
  }, [activeNotes]);

  // Ensure audio context is running. Safe to call from user-gesture handlers
  // (mousedown, keydown) — browser allows AudioContext.resume() within a gesture.
  // Returns immediately if already running; otherwise resumes and waits.
  // Deduplicates concurrent calls so rapid key presses share one init promise.
  const ensureContextRunning = useCallback((): Promise<void> => {
    const engine = engineRef.current;
    // Synchronously fire resume attempt before any await. iOS requires AudioContext.resume()
    // to be called within the user gesture — once we enter an async microtask chain the
    // gesture activation can be lost on iOS < 14.5. This is always a no-op when running.
    engine.syncResume();
    // Use isContextActuallyRunning() which checks both the Tone.js wrapper AND
    // the native AudioContext. Tone.js can cache a stale 'running' state after
    // the browser auto-suspends the context (silence timeout, tab focus lost),
    // causing getSafeTime() to return null even after getContextState() says 'running'.
    if (engine.isContextActuallyRunning()) return Promise.resolve();
    if (!initPromiseRef.current) {
      initPromiseRef.current = engine.init().finally(() => {
        initPromiseRef.current = null;
      });
    }
    return initPromiseRef.current;
  }, []);

  // Attack note - starts playing and sustains until release
  const attackNote = useCallback((note: string) => {
    // Don't retrigger if already playing
    if (activeNotesRef.current.has(note)) return;

    // Mark as active SYNCHRONOUSLY so rapid duplicate calls (touch + synthetic mouse,
    // or fast key repeat) are blocked before the async useEffect ref-sync runs.
    activeNotesRef.current = new Set(activeNotesRef.current).add(note);

    const engine = engineRef.current;
    const inst = instrument;
    const { midiPolyphonic } = useSettingsStore.getState();

    // Show visual feedback immediately, before waiting for audio context.
    setActiveNotes((prev) => {
      if (midiPolyphonic) {
        return new Set(prev).add(note);
      } else {
        return new Set([note]);
      }
    });

    const doAttack = () => {
      if (midiPolyphonic) {
        engine.triggerPolyNoteAttack(inst.id, note, 0.8, inst);
      } else {
        // Monophonic: release all other notes first
        for (const activeNote of activeNotesRef.current) {
          if (activeNote !== note) {
            engine.triggerPolyNoteRelease(inst.id, activeNote, inst);
          }
        }
        engine.triggerPolyNoteAttack(inst.id, note, 0.8, inst);
      }
    };

    // Fast path: if context is already running, trigger synchronously to avoid
    // microtask delays that cause audible latency (sound on mouse-up instead of down).
    if (engine.isContextActuallyRunning()) {
      // Ensure instrument exists (synchronous — getInstrument creates on demand)
      engine.getInstrument(inst.id, inst);
      doAttack();
    } else {
      // Slow path: need to resume context first (only on first interaction)
      void ensureContextRunning()
        .then(() => engine.ensureInstrumentReady(inst))
        .then(doAttack);
    }
  }, [instrument, ensureContextRunning]);

  // Release note - stops the sustained note
  const releaseNote = useCallback((note: string) => {
    // Mark as inactive SYNCHRONOUSLY (mirrors the sync add in attackNote)
    const next = new Set(activeNotesRef.current);
    next.delete(note);
    activeNotesRef.current = next;

    const engine = engineRef.current;
    const inst = instrument;

    engine.triggerPolyNoteRelease(inst.id, note, inst);
    setActiveNotes((prev) => {
      const s = new Set(prev);
      s.delete(note);
      return s;
    });
  }, [instrument]);

  return { activeNotes, attackNote, releaseNote };
}

/**
 * useFm1AmbTransport.ts - AMB-1 transport (Play / Freeze / Next / Seed / Regrow / Panic) for one instrument.
 * The lit state lives here, per instrument, not in the panel: closing and reopening the knob panel or the
 * hardware view keeps Play and Freeze lit while the piece runs.
 */
import { useCallback, useEffect, useReducer } from 'react';
import type { Fm1AmbTransport } from '@/engine/fm1amb/fm1ambParams';
import { Fm1AmbSynth } from '@/engine/fm1amb/Fm1AmbSynth';
import { getToneEngine } from '@engine/ToneEngine';

interface TransportState { playing: boolean; frozen: boolean }
const IDLE: TransportState = { playing: false, frozen: false };
// shortcut: the latch does not hear the engine; a synth rebuilt while playing starts idle but stays lit here until the next press
const latch = new Map<number, TransportState>();
const listeners = new Set<() => void>();

export function useFm1AmbTransport(instrumentId: number | undefined) {
  const [, rerender] = useReducer((n: number) => n + 1, 0);
  useEffect(() => { listeners.add(rerender); return () => { listeners.delete(rerender); }; }, []);

  const send = useCallback((action: Fm1AmbTransport, on = true) => {
    if (instrumentId === undefined) return;
    for (const s of getToneEngine().instancesOf(instrumentId)) if (s instanceof Fm1AmbSynth) s.transport(action, on);
    const cur = latch.get(instrumentId) ?? IDLE;
    if (action === 'play') latch.set(instrumentId, { ...cur, playing: on });
    else if (action === 'freeze') latch.set(instrumentId, { ...cur, frozen: on });
    else if (action === 'panic') latch.set(instrumentId, { ...cur, playing: false });
    else return;
    listeners.forEach(l => l());
  }, [instrumentId]);

  const state = (instrumentId !== undefined && latch.get(instrumentId)) || IDLE;
  return { ...state, send };
}

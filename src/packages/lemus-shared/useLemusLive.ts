/**
 * useLemusLive.ts - the live voice of a lemus instrument, for its two views (drawn panel and editor): the lamps it
 * reports, and its memory. A recorded sequence lives in the machine until the voice says it changed; this hook then
 * stores it in `instrument.lemus.state`, so the song saves it.
 *
 * shortcut: binds the keyboard voice only (the key the editor plays), where a sequence is recorded; pattern
 * voices load the stored state and never record.
 */
import { useEffect, useState } from 'react';
import { useInstrumentStore } from '@stores/useInstrumentStore';
import { getToneEngine } from '@engine/ToneEngine';
import { lemusValues, type LemusMachine } from './machine';

interface LiveVoice {
  onLamps?: (lamps: number) => void;
  onLevels?: (levels: readonly number[]) => void;
  onState?: (state: number[]) => void;
}

/** Returns the lamp bits of the voice (bit 0 = GATE). `onLevels` gets its other readings; it must stay the same function. */
export function useLemusLive(machine: LemusMachine, instrumentId: number | undefined, onLevels?: (levels: readonly number[]) => void): number {
  const [lamps, setLamps] = useState(0);
  useEffect(() => {
    if (instrumentId === undefined) return undefined;
    let bound: LiveVoice | undefined;
    const store = (state: number[]) => {
      const instrument = useInstrumentStore.getState().instruments.find((i) => i.id === instrumentId);
      if (!instrument) return;
      useInstrumentStore.getState().updateInstrument(instrumentId, { lemus: { params: lemusValues(machine, instrument.lemus?.params), state } });
    };
    // The voice is made on first use, so look for it until it is there.
    const bind = () => {
      let voice: LiveVoice | undefined;
      // No engine without an audio context (tests, audio not yet unlocked): then there is no voice.
      try { voice = getToneEngine().instruments.get((instrumentId << 16) | 0xFFFF) as unknown as LiveVoice | undefined; } catch { return; }
      if (!voice || voice === bound || !('onState' in voice || 'onLamps' in voice || 'applyConfig' in voice)) return;
      bound = voice;
      voice.onLamps = setLamps;
      voice.onLevels = onLevels;
      voice.onState = store;
    };
    bind();
    const timer = window.setInterval(bind, 1000);
    return () => {
      window.clearInterval(timer);
      if (bound) { bound.onLamps = undefined; bound.onLevels = undefined; bound.onState = undefined; }
    };
  }, [machine, instrumentId, onLevels]);
  return lamps;
}

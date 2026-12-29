/** What the macro and modulator strip reads. Edits go through @stores/instrumentModulators. */
import { isToneParameterSynth, toneParameterAtPath } from '@engine/tone/toneParameterPath';
import { useEffect, useRef } from 'react';
import type { InstrumentConfig } from '@typedefs/instrument';
import type { InstrumentModulators } from '@typedefs/instrument/modulators';
import { useInstrumentStore } from '@stores/useInstrumentStore';
import { modulatorsOf } from '@stores/instrumentModulators';
import { subscribeModulation } from '@engine/modulation/modulationRuntime';
import { readModulation, storedKnob, type ModulationReading } from '@engine/modulation/modulationState';
import { getNKSParametersForSynth, knobPageOf } from '@/midi/performance/synthParameterMaps';
import { storedPathOfLane } from '@/midi/performance/parameterRouter';
import { isUnusedSetting } from '@/lib/automation/layoutLanes';

/** The four macros, the modulators and the routes; an instrument that has none yet shows four empty macros. */
export function useInstrumentModulators(instrumentId: number): InstrumentModulators {
  return useInstrumentStore((s) => modulatorsOf(s.instruments.find((i) => i.id === instrumentId)));
}

/**
 * Calls `draw` with the travel and present value of a knob, up to 50 times a second while a modulator runs, and with
 * null when nothing is routed to it. Write the DOM in `draw`; do not set React state there.
 */
export function useModulationReading(instrumentId: number, parameter: string, draw: (reading: ModulationReading | null) => void): void {
  const drawRef = useRef(draw);
  useEffect(() => { drawRef.current = draw; });
  useEffect(() => {
    let last: string | null = null;
    const read = () => {
      const instrument = useInstrumentStore.getState().instruments.find((i) => i.id === instrumentId);
      const reading = instrument ? readModulation(instrument, parameter) : null;
      const now = JSON.stringify(reading);
      if (now === last) return;
      last = now;
      drawRef.current(reading);
    };
    read();
    const stopTicks = subscribeModulation(read);
    // A plain knob turn moves the bar too, also while no modulator runs.
    const stopStore = useInstrumentStore.subscribe(read);
    return () => { stopTicks(); stopStore(); };
  }, [instrumentId, parameter]);
}

/** The knobs a source can be given to: those with a lane name whose value can be read back. */
export function modulationTargets(instrument: InstrumentConfig): Array<{ parameter: string; name: string }> {
  return getNKSParametersForSynth(knobPageOf(instrument))
    // The Amiga Hybrid player reads its patch bytes; no modulator reaches them.
    .filter((p) => !p.id.startsWith('amigaHybrid.') && storedKnob(p.id, instrument) !== null && !isUnusedSetting(instrument.synthType, storedPathOfLane(p.id, instrument)))
    .map((p) => ({ parameter: p.id, name: p.name }));
}

/** For an editor's knobs: the source target behind a config path, or null when macros and modulators cannot move it. */
export function useKnobLanes(instrumentId: number | undefined): (path: string) => { parameter: string; name: string } | null {
  const instrument = useInstrumentStore((s) => (instrumentId === undefined ? undefined : s.instruments.find((i) => i.id === instrumentId)));
  const targets = instrument ? modulationTargets(instrument) : [];
  const byPath = new Map<string | null, { parameter: string; name: string }>();
  if (instrument && !isToneParameterSynth(instrument.synthType)) {
    for (const target of targets) {
      const path = storedPathOfLane(target.parameter, instrument);
      if (!byPath.has(path)) byPath.set(path, target);
    }
  }
  return (path) => {
    const lane = instrument && toneParameterAtPath(instrument.synthType, path);
    return (lane ? targets.find((t) => t.parameter === lane) : byPath.get(path)) ?? null;
  };
}

import { useCallback, useEffect, useRef, useState } from 'react';
import type { InstrumentConfig } from '@typedefs/instrument';
import { useBridgeSynth, type BridgeLoad } from './useBridgeSynth';

/**
 * The knob values of a bridge synth's own panel. A moved knob is written to the instrument, and the instrument store
 * sends it to the running synth. The shown values come from the running synth, which gets a loaded song's stored knobs.
 * `order` holds the parameter names, index = WASM parameter id; keep it a module constant.
 */
export function useBridgeParameters(
  instrument: InstrumentConfig,
  onChange: (updates: Partial<InstrumentConfig>) => void,
  order: readonly string[],
  defaults: readonly number[],
): { params: number[]; synthReady: boolean; load: BridgeLoad; setParam: (id: number, value: number) => void } {
  const [params, setParams] = useState<number[] | null>(null);
  const { synth, load } = useBridgeSynth(instrument);
  const instrumentRef = useRef(instrument);
  useEffect(() => { instrumentRef.current = instrument; }, [instrument]);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- the values live in the synth, which has no change event
    setParams(synth && defaults.map((def, id) => synth.getParameter(id) ?? def));
  }, [synth, instrument.parameters, defaults]);

  const setParam = useCallback((id: number, value: number) => {
    setParams((prev) => prev && prev.map((v, i) => (i === id ? value : v)));
    // Kept in the ref too: a second knob can move before the first one's change has come back.
    const parameters = { ...instrumentRef.current.parameters, [order[id]]: value };
    instrumentRef.current = { ...instrumentRef.current, parameters };
    onChange({ parameters });
  }, [onChange, order]);

  return { params: params ?? [...defaults], synthReady: params !== null, load, setParam };
}

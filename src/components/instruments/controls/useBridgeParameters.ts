import { useCallback, useEffect, useRef, useState } from 'react';
import { getToneEngine } from '@engine/ToneEngine';
import type { InstrumentConfig } from '@typedefs/instrument';
import type { VSTBridgeSynth } from '@engine/vstbridge/VSTBridgeSynth';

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
): { params: number[]; synthReady: boolean; setParam: (id: number, value: number) => void } {
  const [params, setParams] = useState<number[]>([...defaults]);
  const [synthReady, setSynthReady] = useState(false);
  const instrumentRef = useRef(instrument);
  useEffect(() => { instrumentRef.current = instrument; }, [instrument]);

  useEffect(() => {
    let cancelled = false;
    const retry = (ms: number) => setTimeout(() => { if (!cancelled) void connect(); }, ms);
    const connect = async () => {
      try {
        const engine = getToneEngine();
        const synth = engine.instruments?.get(engine.getInstrumentKey(instrument.id, -1)) as VSTBridgeSynth | undefined;
        if (!synth || !('setParameter' in synth)) { retry(500); return; }
        await synth.ensureInitialized();
        if (cancelled) return;
        setParams(defaults.map((def, id) => synth.getParameter(id) ?? def));
        setSynthReady(true);
      } catch {
        retry(1000);
      }
    };
    void connect();
    return () => { cancelled = true; };
  }, [instrument.id, instrument.parameters, defaults]);

  const setParam = useCallback((id: number, value: number) => {
    setParams((prev) => prev.map((v, i) => (i === id ? value : v)));
    // Kept in the ref too: a second knob can move before the first one's change has come back.
    const parameters = { ...instrumentRef.current.parameters, [order[id]]: value };
    instrumentRef.current = { ...instrumentRef.current, parameters };
    onChange({ parameters });
  }, [onChange, order]);

  return { params, synthReady, setParam };
}

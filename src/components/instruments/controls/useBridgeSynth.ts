import { useCallback, useEffect, useRef, useState } from 'react';
import { getToneEngine } from '@engine/ToneEngine';
import type { InstrumentConfig } from '@typedefs/instrument';
import type { VSTBridgeSynth } from '@engine/vstbridge/VSTBridgeSynth';

/** A load normally takes well under a second; after this long the panel says so instead of spinning on. */
export const LOAD_DEADLINE_MS = 30_000;

export interface BridgeLoad {
  /** Why the synth is not there, or null while it loads. */
  error: string | null;
  retry: () => void;
}

/**
 * The running plug-in of an instrument, for its panel. The panel starts the engine itself: a synth type switch and the
 * create dialog leave the instrument without one until a note is played.
 */
export function useBridgeSynth(instrument: InstrumentConfig): { synth: VSTBridgeSynth | null; load: BridgeLoad } {
  const [state, setState] = useState<{ key: string; synth: VSTBridgeSynth | null; error: string | null } | null>(null);
  const [attempt, setAttempt] = useState(0);
  const instrumentRef = useRef(instrument);
  useEffect(() => { instrumentRef.current = instrument; }, [instrument]);
  const { id, synthType, parameters } = instrument;
  const key = `${id}:${synthType}`;
  const shown = state?.key === key ? state : null;

  useEffect(() => {
    let cancelled = false;
    let again: ReturnType<typeof setTimeout> | undefined;
    // The load goes on behind the message, so a late engine still opens the panel
    const deadline = setTimeout(
      () => setState((s) => ({
        key,
        synth: s?.key === key ? s.synth : null,
        error: `It did not finish loading within ${LOAD_DEADLINE_MS / 1000} seconds. Try again, or reload the page.`,
      })), LOAD_DEADLINE_MS);

    const connect = async () => {
      try {
        const engine = getToneEngine();
        const running = () => engine.instruments?.get(engine.getInstrumentKey(id, -1)) as unknown as VSTBridgeSynth | undefined;
        await engine.ensureInstrumentReady(instrumentRef.current);
        if (cancelled) return;
        const loaded = running();
        if (loaded && 'getParams' in loaded) {
          await loaded.ensureInitialized();
          if (!cancelled && attempt > 0 && loaded.loadError) await loaded.retryLoad(instrumentRef.current);
          if (cancelled) return;
          // An edit can replace the synth while it loads
          if (running() === loaded) {
            clearTimeout(deadline);
            setState({ key, synth: loaded.loadError ? null : loaded, error: loaded.loadError });
            return;
          }
        }
        again = setTimeout(() => void connect(), 500);
      } catch (err) {
        if (cancelled) return;
        clearTimeout(deadline);
        setState({ key, synth: null, error: err instanceof Error ? err.message : String(err) });
      }
    };
    void connect();
    return () => {
      cancelled = true;
      clearTimeout(deadline);
      clearTimeout(again);
    };
    // parameters: an edit can make the engine rebuild the synth, and the panel must then hold the new one
  }, [id, key, parameters, attempt]);

  const retry = useCallback(() => { setState(null); setAttempt((n) => n + 1); }, []);
  return { synth: shown?.synth ?? null, load: { error: shown?.error ?? null, retry } };
}

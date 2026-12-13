/**
 * useGTUltraEngineInit — starts the shared GT Ultra WASM engine while GTUltraView is mounted.
 *
 * The bring-up itself lives in startGTUltraEngine (also used by GTUltraSynth for standalone keys).
 *
 * TrackerView renders GTUltraView in two different trees (Pro/Studio vs DAW), so a view
 * switch unmounts one GTUltraView and mounts the next in the same commit. The stop is
 * deferred and counted so that remount keeps the playing engine (and its loaded song).
 */

import { useEffect } from 'react';
import { useGTUltraStore } from '@/stores/useGTUltraStore';
import { startGTUltraEngine, stopGTUltraEngine } from './startGTUltraEngine';

let mountedViews = 0;
/** True when a GTUltraView started the engine (an instrument key may have started it instead). */
let viewOwnsEngine = false;

export function useGTUltraEngineInit(): void {
  useEffect(() => {
    mountedViews++;
    if (!viewOwnsEngine && !useGTUltraStore.getState().engine) {
      viewOwnsEngine = true;
      void startGTUltraEngine();
    }
    return () => {
      mountedViews--;
      setTimeout(() => {
        if (mountedViews === 0 && viewOwnsEngine) {
          viewOwnsEngine = false;
          stopGTUltraEngine();
        }
      }, 0);
    };
  }, []);
}

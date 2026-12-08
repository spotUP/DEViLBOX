/**
 * useGTUltraEngineInit — starts the shared GT Ultra WASM engine while GTUltraView is mounted.
 *
 * The bring-up itself lives in startGTUltraEngine (also used by GTUltraSynth for standalone keys).
 */

import { useEffect } from 'react';
import { useGTUltraStore } from '@/stores/useGTUltraStore';
import { startGTUltraEngine, stopGTUltraEngine } from './startGTUltraEngine';

export function useGTUltraEngineInit(): void {
  useEffect(() => {
    // Skip if engine already exists (e.g. a GT Ultra instrument key started it)
    if (useGTUltraStore.getState().engine) return;
    void startGTUltraEngine();
    return () => stopGTUltraEngine();
  }, []);
}

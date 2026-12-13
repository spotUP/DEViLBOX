/**
 * useGTUltraEngineInit — makes sure the shared GT Ultra WASM engine runs while GTUltraView is mounted.
 *
 * The view never stops it: the engine lives as long as the GoatTracker song (started by
 * applySong's fillGTUltraStore, stopped when a song that does not use it is applied), so a
 * switch to Grid, Piano Roll or Matrix, which unmounts GTUltraView, keeps the song playing.
 * This hook only covers a GoatTracker editor opened without a song (a new, empty GT song).
 */

import { useEffect } from 'react';
import { startGTUltraEngine } from './startGTUltraEngine';

export function useGTUltraEngineInit(): void {
  useEffect(() => { void startGTUltraEngine(); }, []);
}

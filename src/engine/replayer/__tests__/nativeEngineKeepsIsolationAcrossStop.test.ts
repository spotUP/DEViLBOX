/**
 * Owner report 2026-12-10: on an 8-channel (Voices8) song the Master Effects channel
 * buttons disabled with "mixes all channels together" after Stop or the song's end.
 * The native engine that plays the loaded song must stay the isolation engine
 * across stop, like the libopenmpt module engine; only a different tune releases it.
 */
import { describe, it, expect } from 'vitest';
import {
  registerPlayingEngine,
  unregisterPlayingEngine,
  releaseLoadedSongEngine,
} from '../NativeEngineRouting';
import { getPlayingIsolationEngine } from '../../tone/ChannelRoutedEffects';

const fakeEngine = () => ({
  addIsolation: () => {},
  removeIsolation: () => {},
  getWorkletNode: () => null,
  getAudioContext: () => null,
  isAvailable: () => true,
});

describe('native engine isolation across stop', () => {
  it('stays the isolation engine after stop, and a different tune releases it', () => {
    const engine = fakeEngine();
    registerPlayingEngine(engine);
    expect(getPlayingIsolationEngine()).toBe(engine);

    unregisterPlayingEngine(engine); // the stop path
    expect(getPlayingIsolationEngine()).toBe(engine);

    releaseLoadedSongEngine(); // a different tune loads
    expect(getPlayingIsolationEngine()).toBeNull();
  });
});

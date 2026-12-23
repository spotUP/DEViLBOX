/**
 * The Space Echo feeds its reverb only in the modes that have one.
 *
 * Owner, 2026-12-23, on Acid Pattern 8 (Alt): "it's too heavy ... optimize the shit out of the
 * entire effect chain". Modes 1-4 are echo only, yet the input always fed the 2.5 s convolution
 * reverb and a gain of 0 threw the result away. That unheard convolver was about three quarters
 * of the echo's cost, and every 303 song of the set runs two echoes on mode 4.
 */
import { describe, it, expect, beforeAll, afterEach, vi } from 'vitest';
import { installRealWebAudio } from '@/test/audio/realWebAudio';
// Tone and the effect are imported inside the tests: a static import loads Tone before the real Web Audio is installed.

const SR = 48000;

async function build(mode: number) {
  const Tone = await import('tone');
  const { SpaceEchoEffect } = await import('@engine/effects/SpaceEchoEffect');
  Tone.setContext(new OfflineAudioContext(2, SR, SR));
  const connect = vi.spyOn(Tone.Gain.prototype, 'connect');
  const echo = new SpaceEchoEffect({ mode, rate: 300, intensity: 0.3, wet: 1 });
  const reverbFeeds = connect.mock.calls.filter(([to]) => to instanceof Tone.Reverb).length;
  connect.mockRestore();
  return { echo, reverbFeeds };
}

describe('Space Echo reverb runs only when heard', () => {
  beforeAll(() => { installRealWebAudio(); });
  afterEach(() => { vi.useRealTimers(); });

  it('does not feed the reverb in the echo-only modes 1 to 4', async () => {
    for (const mode of [1, 2, 3, 4]) {
      const { echo, reverbFeeds } = await build(mode);
      expect(reverbFeeds, `mode ${mode}`).toBe(0);
      expect(echo.reverbRuns, `mode ${mode}`).toBe(false);
      echo.dispose();
    }
  });

  it('feeds the reverb once in the reverb modes 5 to 12', async () => {
    for (const mode of [5, 8, 12]) {
      const { echo, reverbFeeds } = await build(mode);
      expect(reverbFeeds, `mode ${mode}`).toBe(1);
      expect(echo.reverbRuns, `mode ${mode}`).toBe(true);
      echo.dispose();
    }
  });

  it('follows a live mode change: fed at once, unfed after the fade', async () => {
    const { echo } = await build(4);
    vi.useFakeTimers();
    echo.setMode(7);
    expect(echo.reverbRuns).toBe(true);
    echo.setMode(4);
    expect(echo.reverbRuns).toBe(true); // still fading out
    vi.advanceTimersByTime(250);
    expect(echo.reverbRuns).toBe(false);
    // Back on before the fade ends: the reverb stays fed.
    echo.setMode(7);
    echo.setMode(2);
    echo.setMode(9);
    vi.advanceTimersByTime(250);
    expect(echo.reverbRuns).toBe(true);
    echo.dispose();
  });
});

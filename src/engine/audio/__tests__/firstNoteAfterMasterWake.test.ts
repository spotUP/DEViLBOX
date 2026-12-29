/**
 * EFFECT-CHAIN-COST 2026-12-29: the channel scope leaves its strip with the master and comes back with it. The
 * note that wakes the master must come out whole: the same samples as on an engine that never slept, from the
 * first one. Real ToneEngine on node-web-audio-api, rendered offline; the note is triggered at time 0.
 */
import { beforeAll, describe, it, expect, vi } from 'vitest';
import type { InstrumentConfig } from '@typedefs/instrument';
import { renderOnEngine, warmEngineModules, WARM_ENGINE_TIMEOUT_MS, type Stereo } from '@engine/__tests__/offlineEngineRender';

const SR = 48000;

async function render(sleepFirst: boolean): Promise<{ sound: Stereo; sleptAndWoke: boolean }> {
  const { getInitialConfig } = await import('@stores/instrument/presetOps');
  const config = { ...getInitialConfig('Synth'), id: 1, name: 'Synth', pan: 0 } as InstrumentConfig;
  let sleptAndWoke = false;
  const sound = await renderOnEngine(config, async (engine, cfg) => {
    engine.getInstrument(cfg.id, cfg, 0); // the strip and its scope exist before the sleep
    if (sleepFirst) {
      const idle = await import('@engine/audio/masterIdle');
      const presence = await import('@engine/audio/signalPresence');
      presence._setSignalWatchedForTest(true);
      presence._setSoundingForTest(false);
      const now = Date.now();
      const clock = vi.spyOn(Date, 'now').mockReturnValue(now + 2 * idle.MASTER_IDLE_MS);
      idle.recheckMasterIdle();
      clock.mockRestore();
      const slept = !idle.isMasterPluggedIn();
      // No wakeMaster() here: the note itself is the intent.
      engine.triggerNote(cfg.id, 'C3', 0.2, 0, 1, cfg, false, false, 0);
      sleptAndWoke = slept && idle.isMasterPluggedIn();
      presence._setSignalWatchedForTest(false);
    } else {
      engine.triggerNote(cfg.id, 'C3', 0.2, 0, 1, cfg, false, false, 0);
    }
  }, 0.5, SR);
  return { sound, sleptAndWoke };
}

beforeAll(warmEngineModules, WARM_ENGINE_TIMEOUT_MS);

describe('the note that wakes a sleeping master', () => {
  it('sounds sample for sample like the same note on an engine that never slept', async () => {
    const awake = await render(false);
    const woken = await render(true);
    expect(woken.sleptAndWoke, 'the master was out, and the note brought it back').toBe(true);
    const peak = awake.sound[0].reduce((m, v) => Math.max(m, Math.abs(v)), 0);
    expect(peak, 'the note sounds').toBeGreaterThan(0.01);
    const first = awake.sound[0].findIndex((v) => v !== 0);
    expect(first, 'the note starts at once (the strip itself delays it by about 9 ms)').toBeLessThan(SR * 0.02);
    expect(woken.sound[0].findIndex((v) => v !== 0), 'and at the same sample after the wake').toBe(first);
    let largest = 0;
    for (const c of [0, 1]) for (let i = 0; i < awake.sound[c].length; i++) largest = Math.max(largest, Math.abs(awake.sound[c][i] - woken.sound[c][i]));
    console.info(`first note after a wake: largest difference ${largest} at a peak of ${peak}`);
    expect(largest).toBe(0);
  }, 120_000);
});

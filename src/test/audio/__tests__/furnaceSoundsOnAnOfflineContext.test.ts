/**
 * A Furnace synth on an offline context was silent: its shared engine resumes the context before it loads the worklet,
 * and that resume never settled before the render (`letEnginesStart`). The second render proves the engine moves to the
 * next context instead of staying on the finished one.
 */
import { describe, it, expect, beforeAll } from 'vitest';
import { installRealWebAudio, letEnginesStart, realDelay, resolveWorkletsFromPublic, servePublicToFetch } from '../realWebAudio';
import { SYNTH_TO_DISPATCH } from '@engine/furnace-dispatch/synthPlatforms';
import { getDefaultFurnaceConfig } from '@engine/factories/furnaceDefaultConfig';
import type { FurnaceConfig } from '@typedefs/instrument';

type Deps = {
  setContext: typeof import('@/utils/audio-context').setDevilboxAudioContext;
  Synth: typeof import('@engine/furnace-dispatch/FurnaceDispatchSynth').FurnaceDispatchSynth;
  Engine: typeof import('@engine/furnace-dispatch/FurnaceDispatchEngine').FurnaceDispatchEngine;
  Platform: typeof import('@engine/furnace-dispatch/FurnaceDispatchEngine').FurnaceDispatchPlatform;
};
let d: Deps;

beforeAll(async () => {
  installRealWebAudio();
  resolveWorkletsFromPublic();
  servePublicToFetch();
  const engine = await import('@engine/furnace-dispatch/FurnaceDispatchEngine');
  // ToneEngine sets its own context when it is made, and a synth makes it: that must come before the test's context.
  (await import('@engine/ToneEngine')).getToneEngine();
  d = {
    setContext: (await import('@/utils/audio-context')).setDevilboxAudioContext,
    Synth: (await import('@engine/furnace-dispatch/FurnaceDispatchSynth')).FurnaceDispatchSynth,
    Engine: engine.FurnaceDispatchEngine,
    Platform: engine.FurnaceDispatchPlatform,
  };
}, 120_000);

async function oneNote(platform: number, furnace?: FurnaceConfig): Promise<Float32Array> {
  const ctx = new OfflineAudioContext(2, 22050, 44100);
  const resumeRender = letEnginesStart(ctx);
  d.setContext(ctx as unknown as AudioContext);
  const synth = new d.Synth(platform);
  if (furnace) {
    synth.setFurnaceInstrumentIndex(513);
    await Promise.race([synth.uploadInstrumentFromConfig(furnace as unknown as Record<string, unknown>, 'patch'), realDelay(8000)]);
  }
  await Promise.race([synth.ready, realDelay(8000)]);
  d.Engine.getInstance().getOrCreateSharedGain()?.connect(ctx.destination);
  void ctx.suspend(0.02).then(async () => {
    synth.triggerAttack('C3', 0.02, 0.8);
    await realDelay(20);
    await resumeRender();
  });
  const audio = (await ctx.startRendering()).getChannelData(0);
  synth.dispose();
  return audio;
}
const peak = (audio: Float32Array): number => audio.reduce((top, v) => Math.max(top, Math.abs(v)), 0);

describe('a shared Furnace engine on offline contexts', () => {
  it('sounds in the first render and in the next one', async () => {
    expect(peak(await oneNote(d.Platform.GB))).toBeGreaterThan(0.001);
    expect(peak(await oneNote(d.Platform.GB))).toBeGreaterThan(0.001);
  }, 60_000);

  // FurnaceOPM plays on ARCADE, which the synth did not count as an FM chip: it dropped every patch and played the default.
  it('plays the OPM patch it was given', async () => {
    const patch = getDefaultFurnaceConfig('FurnaceOPM')!;
    const own = await oneNote(SYNTH_TO_DISPATCH.FurnaceOPM, patch);
    const additive = await oneNote(SYNTH_TO_DISPATCH.FurnaceOPM, { ...patch, algorithm: 7 });
    expect(peak(own)).toBeGreaterThan(0.001);
    expect(peak(own.map((v, i) => v - additive[i]))).toBeGreaterThan(0.01);
  }, 60_000);

  // The number in `chipType` was read as another chip's instrument type: PCE played silence, the others dropped every edit.
  it.each(['PCE', 'SWAN', 'GB', 'N163', 'FDS', 'VIC', 'NAMCO', 'VB', 'VRC6', 'SCC', 'TIA', 'SAA', 'NES'])('plays a new %s instrument and hears a macro edit', async (chip) => {
    const synth = `Furnace${chip}`;
    const patch = { ...getDefaultFurnaceConfig(synth)!, ...(await import('@stores/instrument/presetOps')).getInitialConfig(synth).furnace };
    // Furnace ignores a Game Boy volume macro unless the software envelope is on, so that chip gets an arpeggio.
    const [code, value] = chip === 'GB' ? [1, 7] : [0, 3];
    const quiet = { ...patch, macros: [{ code, type: 0, data: [value], loop: -1, release: -1, mode: 0 }] };
    const own = await oneNote(SYNTH_TO_DISPATCH[synth], patch);
    const edited = await oneNote(SYNTH_TO_DISPATCH[synth], quiet as FurnaceConfig);
    expect(peak(own)).toBeGreaterThan(0.01);
    expect(peak(own.map((v, i) => v - edited[i]))).toBeGreaterThan(0.01);
  }, 60_000);

  // The duty was only written with `resetDuty`, which the encoder left off: a pulse voice stood still at duty 0.
  it.each(['FurnaceC64', 'FurnaceSID6581', 'FurnaceSID8580'])('sends the pulse width of a %s instrument to the chip', async (synth) => {
    const patch = getDefaultFurnaceConfig(synth)!;
    const pulse = (duty: number) => oneNote(SYNTH_TO_DISPATCH[synth], { ...patch, c64: { ...patch.c64!, sawOn: false, pulseOn: true, toFilter: false, duty } });
    const half = await pulse(2048);
    const thin = await pulse(300);
    expect(peak(half.map((v, i) => v - thin[i]))).toBeGreaterThan(0.05);
  }, 60_000);
});

/** Furnace chips rendered offline, and the instrument editor that writes their patches. */
import { expect, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { installRealWebAudio, letEnginesStart, resolveWorkletsFromPublic, servePublicToFetch } from './realWebAudio';
import { getDefaultFurnaceConfig } from '@engine/factories/furnaceDefaultConfig';
import type { FurnaceConfig, SynthType } from '@typedefs/instrument';

type Deps = {
  setContext: typeof import('@/utils/audio-context').setDevilboxAudioContext;
  Synth: typeof import('@engine/furnace-dispatch/FurnaceDispatchSynth').FurnaceDispatchSynth;
  Engine: typeof import('@engine/furnace-dispatch/FurnaceDispatchEngine').FurnaceDispatchEngine;
  Platform: typeof import('@engine/furnace-dispatch/FurnaceDispatchEngine').FurnaceDispatchPlatform;
  store: typeof import('@stores/useInstrumentStore');
  Editor: typeof import('@components/instruments/editors/FurnaceEditor').FurnaceEditor;
};
/** Set by `loadFurnaceEditorRig`, which a test file runs in its `beforeAll`. */
export let d: Deps;

export async function loadFurnaceEditorRig(): Promise<void> {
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
    store: await import('@stores/useInstrumentStore'),
    Editor: (await import('@components/instruments/editors/FurnaceEditor')).FurnaceEditor,
  };
}

/** The chip's registers, once it has worked through every message sent before. `getRegisterPool` gives up after a second, and its late answer then passes for the next one: too early on a busy Mac. */
export function chipAnswer(platform: number): Promise<Uint8Array> {
  const { port } = (d.Engine.getInstance() as unknown as { workletNode: AudioWorkletNode }).workletNode;
  return new Promise(resolve => {
    const answer = ({ data }: MessageEvent) => {
      if (data.type !== 'regPool' || data.platformType !== platform) return;
      port.removeEventListener('message', answer);
      resolve(data.bytes);
    };
    port.addEventListener('message', answer);
    port.postMessage({ type: 'getRegPool', platformType: platform });
  });
}

/** The left channel of a C-3 that starts at 20 ms, `seconds` long, released at `release` when given. */
export async function play(platform: number, furnace: FurnaceConfig, seconds: number, release?: number): Promise<Float32Array> {
  const ctx = new OfflineAudioContext(2, Math.round(seconds * 44100), 44100);
  const resumeRender = letEnginesStart(ctx);
  d.setContext(ctx as unknown as AudioContext);
  const synth = new d.Synth(platform);
  synth.setFurnaceInstrumentIndex(513);
  await synth.uploadInstrumentFromConfig({ ...furnace }, 'patch');
  await synth.ready;
  d.Engine.getInstance().getOrCreateSharedGain()?.connect(ctx.destination);
  // Messages arrive in order, so an answer proves the chip has the key; a fixed wait is too short on a busy Mac.
  void ctx.suspend(0.02).then(async () => { synth.triggerAttack('C3', 0.02, 0.8); await chipAnswer(platform); await resumeRender(); });
  if (release !== undefined) {
    void ctx.suspend(release).then(async () => { synth.triggerRelease('C3', release); await chipAnswer(platform); await resumeRender(); });
  }
  const left = (await ctx.startRendering()).getChannelData(0).slice();
  synth.dispose();
  return left;
}

export const power = (samples: Float32Array) => samples.reduce((sum, v) => sum + v * v, 0) / samples.length;

/** How far two renders are apart, in dB below the first one. */
export const differenceDb = (a: Float32Array, b: Float32Array) => 10 * Math.log10(power(a.map((v, i) => v - b[i])) / power(a) + 1e-12);

export const stubCanvas = () => vi.spyOn(HTMLCanvasElement.prototype, 'getContext')
  .mockImplementation(() => new Proxy({}, { get: () => () => {}, set: () => true }) as never);

/** Turn a control of the last operator card (a carrier in every default patch) and return the patch the editor hands out. */
export function turn(synthType: SynthType, label: string, before = getDefaultFurnaceConfig(synthType)!, key = 'End'): { before: FurnaceConfig; after: FurnaceConfig } {
  cleanup();
  stubCanvas();
  let after: FurnaceConfig | undefined;
  d.store.useInstrumentStore.setState({ instruments: [d.store.buildInstrumentConfig(7, { synthType, furnace: before })] });
  render(<d.Editor config={before} instrumentId={7} onChange={(update) => { after = { ...before, ...update }; }} />);
  const knobs = screen.queryAllByRole('slider', { name: label });
  const buttons = screen.queryAllByRole('button', { name: label });
  // Reverb 1 is the longest; a high one is no slower than the default release, and the chip then ignores it.
  if (knobs.length) fireEvent.keyDown(knobs[knobs.length - 1], { key: label === 'Reverb' ? 'ArrowUp' : key });
  else if (buttons.length) {
    fireEvent.click(buttons[buttons.length - 1]); // a switch, or a list that opens
    const no = screen.queryByRole('menuitem', { name: 'No' }) ?? screen.queryByRole('menuitem', { name: 'Fall, Hold Low' });
    if (no) fireEvent.click(no);
  }
  expect(after, `${synthType} has a working control "${label}"`).toBeDefined();
  return { before, after: after! };
}

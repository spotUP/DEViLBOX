/**
 * A new ESFM instrument was all but silent (-57 dB) and its editor showed no operator controls: the default was an
 * OPN patch, and ESFM has no algorithm or feedback register, every operator routes itself (esfm block).
 */
import { describe, it, expect, vi, beforeAll, afterEach } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';
import { installRealWebAudio, letEnginesStart, realDelay, resolveWorkletsFromPublic, servePublicToFetch } from '../realWebAudio';
import { getDefaultFurnaceConfig } from '@engine/factories/furnaceDefaultConfig';
import { FurnaceParser } from '@lib/import/formats/FurnaceParser';
import { encodeInstrumentAsINS2 } from '@lib/import/formats/furnace/FurnaceInstrumentParser';
import type { FurnaceConfig } from '@typedefs/instrument';

type Deps = {
  setContext: typeof import('@/utils/audio-context').setDevilboxAudioContext;
  Synth: typeof import('@engine/furnace-dispatch/FurnaceDispatchSynth').FurnaceDispatchSynth;
  Engine: typeof import('@engine/furnace-dispatch/FurnaceDispatchEngine').FurnaceDispatchEngine;
  Platform: typeof import('@engine/furnace-dispatch/FurnaceDispatchEngine').FurnaceDispatchPlatform;
  store: typeof import('@stores/useInstrumentStore');
  Editor: typeof import('@components/instruments/editors/FurnaceEditor').FurnaceEditor;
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
    store: await import('@stores/useInstrumentStore'),
    Editor: (await import('@components/instruments/editors/FurnaceEditor')).FurnaceEditor,
  };
}, 120_000);

/** Level in dB of a held C-3, 40 to 280 ms after the start. */
async function levelOf(furnace: FurnaceConfig): Promise<number> {
  const ctx = new OfflineAudioContext(2, 13230, 44100);
  const resumeRender = letEnginesStart(ctx);
  d.setContext(ctx as unknown as AudioContext);
  const synth = new d.Synth(d.Platform.ESFM);
  synth.setFurnaceInstrumentIndex(513);
  await synth.uploadInstrumentFromConfig({ ...furnace }, 'patch');
  await synth.ready;
  d.Engine.getInstance().getOrCreateSharedGain()?.connect(ctx.destination);
  void ctx.suspend(0.02).then(async () => { synth.triggerAttack('C3', 0.02, 0.8); await realDelay(5); await resumeRender(); });
  const left = (await ctx.startRendering()).getChannelData(0).subarray(1764, 12348);
  synth.dispose();
  return 10 * Math.log10(left.reduce((sum, v) => sum + v * v, 0) / left.length + 1e-12);
}

describe('ESFM instruments', () => {
  it('a new instrument is loud enough to hear', async () => {
    expect(await levelOf(getDefaultFurnaceConfig('FurnaceESFM')!)).toBeGreaterThan(-35);
  }, 60_000);

  it('a saved patch without the ESFM block is not given the new routing', () => {
    const { esfm: _esfm, ...saved } = getDefaultFurnaceConfig('FurnaceESFM')!;
    expect(d.store.buildInstrumentConfig(1, { synthType: 'FurnaceESFM', furnace: saved }).furnace?.esfm).toBeUndefined();
    expect(d.store.buildInstrumentConfig(1, { synthType: 'FurnaceESFM' }).furnace?.esfm?.operators).toHaveLength(4);
  });

  it('a loaded .fui keeps delay, output level, left and right, and signed tuning', () => {
    const op = { delay: 5, outLvl: 6, modIn: 3, left: 1, right: 0, ct: -12, dt: -3, fixed: 0 };
    const ins = { name: 'Lead', type: 55, macros: [], samples: [], wavetables: [], esfm: { noise: 2, operators: [op, op, op, op] } };
    const bytes = encodeInstrumentAsINS2(ins as unknown as Parameters<typeof encodeInstrumentAsINS2>[0], 228);
    const { config } = FurnaceParser.parse(bytes.slice().buffer as ArrayBuffer);
    expect(config.esfm?.noise).toBe(2);
    expect(config.esfm?.operators[3]).toMatchObject({ ...op, left: true, right: false, fixed: false });
  });

  describe('editor', () => {
    afterEach(() => { cleanup(); vi.restoreAllMocks(); });

    it.each([['new', true], ['saved without the ESFM block', false]])('shows operator and routing controls: %s', (_name, withBlock) => {
      vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(() => new Proxy({}, { get: () => () => {}, set: () => true }) as never);
      const furnace = getDefaultFurnaceConfig('FurnaceESFM')!;
      if (!withBlock) delete furnace.esfm;
      d.store.useInstrumentStore.setState({ instruments: [d.store.buildInstrumentConfig(7, { synthType: 'FurnaceESFM', furnace })] });
      render(<d.Editor config={furnace} instrumentId={7} onChange={() => {}} />);
      for (const label of ['Total Level', 'Waveform', 'Output Level', 'Envelope Delay']) {
        expect(screen.queryAllByText(label).length, label).toBe(4);
      }
      expect(screen.queryByText('All Algorithms')).toBeNull();
      expect(screen.queryByText('Enabled')).toBeNull();
    });
  });
});

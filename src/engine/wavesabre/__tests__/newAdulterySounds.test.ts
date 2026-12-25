/**
 * A new WaveSabre Adultery was silent: its sample number starts at "none" and no control in the app chooses one.
 * Renders the instrument the synth browser creates, through the real worklet, WASM and gm.dls.
 */
import { beforeAll, describe, expect, it } from 'vitest';
import { installRealWebAudio, letEnginesStart, realDelay, resolveWorkletsFromPublic, servePublicToFetch } from '@/test/audio/realWebAudio';
import type { InstrumentConfig } from '@typedefs/instrument';

const RATE = 44100;

describe('a new WaveSabre Adultery', () => {
  beforeAll(() => {
    installRealWebAudio();
    resolveWorkletsFromPublic();
    servePublicToFetch();
    // A slow sample bank: ready() alone has to cover it, or the first key has nothing to play
    const serve = globalThis.fetch;
    globalThis.fetch = async (...request: Parameters<typeof fetch>) => {
      if (String(request[0]).includes('gm.dls')) await realDelay(1000);
      return serve(...request);
    };
  });

  it('sounds on the first key', async () => {
    const { setDevilboxAudioContext } = await import('@/utils/audio-context');
    const { SYNTH_INFO } = await import('@constants/synthCategories/synthInfo');
    const { createWaveSabre } = await import('@engine/demosceneSynths');
    const ctx = new OfflineAudioContext(2, RATE, RATE);
    const resume = letEnginesStart(ctx);
    setDevilboxAudioContext(ctx as unknown as AudioContext);
    const synth = createWaveSabre({ id: 1, type: 'synth', ...SYNTH_INFO.WaveSabreAdultery.defaultConfig } as unknown as InstrumentConfig);
    synth.output.connect(ctx.destination);
    await synth.ready();
    void ctx.suspend(0.1).then(async () => {
      await realDelay(100);
      synth.noteOn(60, 0.8);
      await realDelay(20);
      await resume();
    });
    const audio = (await ctx.startRendering()).getChannelData(0);
    synth.dispose();
    expect(Math.sqrt(audio.reduce((s, v) => s + v * v, 0) / audio.length)).toBeGreaterThan(0.001);
  }, 60000);
});

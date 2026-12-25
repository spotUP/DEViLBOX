// @vitest-environment node
/** VL-Tone and Pink Trombone remembered "module loaded" for the whole page, so on a second audio context they never started. */
import { beforeAll, expect, it } from 'vitest';
import { installRealWebAudio, resolveWorkletsFromPublic } from '@/test/audio/realWebAudio';
import { setDevilboxAudioContext } from '@/utils/audio-context';

beforeAll(() => { installRealWebAudio(); resolveWorkletsFromPublic(); });

it.each([
  ['VL1', async () => new (await import('../vl1/VL1Synth')).VL1SynthEngine()],
  ['PinkTrombone', async () => new (await import('../pinktrombone/PinkTromboneSynth')).PinkTromboneSynth()],
])('%s starts on a second audio context', async (_name, make) => {
  for (let i = 0; i < 2; i++) {
    setDevilboxAudioContext(new OfflineAudioContext(2, 4410, 44100) as unknown as AudioContext);
    const synth = await make();
    // The node is made once the module is there; its 'ready' message needs a running context.
    await expect.poll(() => Reflect.get(synth, '_worklet') ?? Reflect.get(synth, '_workletNode'), { timeout: 4000 }).toBeInstanceOf(AudioWorkletNode);
    synth.dispose();
  }
});

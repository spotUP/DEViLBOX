// @vitest-environment node
/** ZynAddSubFX's Reverb Mix sent the part to a system effect slot that held no effect, so it was never heard. */
import { beforeAll, expect, it } from 'vitest';
import { installRealWebAudio, resolveWorkletsFromPublic, servePublicToFetch } from '@/test/audio/realWebAudio';
import { setDevilboxAudioContext } from '@/utils/audio-context';

beforeAll(() => { installRealWebAudio(); resolveWorkletsFromPublic(); servePublicToFetch(); });

/** RMS after the note has ended: 0.8 to 1.2 s, note from 0.1 to 0.3 s with a short release. */
async function tail(reverbWet: number): Promise<{ note: number; tail: number }> {
  const context = new OfflineAudioContext(2, 44100 * 1.2, 44100);
  setDevilboxAudioContext(context as unknown as AudioContext);
  const { ZynAddSubFXSynthEngine } = await import('../zynaddsubfx/ZynAddSubFXSynth');
  const synth = new ZynAddSubFXSynthEngine({ reverbWet, ampRelease: 0.05 });
  synth.output.connect(context.destination);
  await synth.ensureInitialized();
  const pause = (ms: number) => new Promise((r) => setTimeout(r, ms));
  const at = (time: number, act: () => unknown) => void context.suspend(time).then(async () => { await act(); await pause(20); await context.resume(); });
  at(0.02, () => expect.poll(() => Reflect.get(synth, 'isInitialized'), { timeout: 10000 }).toBe(true));
  at(0.1, () => synth.triggerAttack('C4', undefined, 0.8));
  at(0.3, () => synth.triggerRelease('C4'));
  const sound = (await context.startRendering()).getChannelData(0);
  synth.dispose();
  const rms = (a: number, b: number) => { const x = sound.slice(a * 44100, b * 44100); return Math.sqrt(x.reduce((s, v) => s + v * v, 0) / x.length); };
  return { note: rms(0.15, 0.3), tail: rms(0.8, 1.2) };
}

it('rings on after the note with Reverb Mix up, and stays dry with it at zero', async () => {
  const dry = await tail(0);
  const wet = await tail(0.8);
  expect(dry.note).toBeGreaterThan(0.01);
  expect(dry.tail).toBeLessThan(dry.note / 1000);
  expect(wet.tail).toBeGreaterThan(wet.note / 300);
}, 60000);

/**
 * Two chips were silent on the keyboard with their default patch. SAA1099: channel 3 played a software timer in place of the
 * chip's fourth voice, and the sixth voice was never reached. MultiPCM: every channel, because the chip plays instruments
 * from its ROM by number and only instrument 0 was in it.
 */
import { beforeAll, describe, expect, it } from 'vitest';
import { installRealWebAudio, letEnginesStart, realDelay, resolveWorkletsFromPublic, servePublicToFetch } from '@/test/audio/realWebAudio';
import { SYNTH_TO_DISPATCH } from '@engine/furnace-dispatch/synthPlatforms';
import { getDefaultFurnaceConfig } from '@engine/factories/furnaceDefaultConfig';
import { userInstrumentSlot } from '@engine/furnace-dispatch/fmInstrument';
import type { FurnaceConfig } from '@typedefs/instrument';

type Synth = import('@engine/furnace-dispatch/FurnaceDispatchSynth').FurnaceDispatchSynth;
let makeSynth: (platform: number) => Synth;
let setContext: (ctx: AudioContext) => void;
let chipOutput: () => AudioNode | null;

beforeAll(async () => {
  installRealWebAudio();
  resolveWorkletsFromPublic();
  servePublicToFetch();
  const { FurnaceDispatchEngine } = await import('@engine/furnace-dispatch/FurnaceDispatchEngine');
  // ToneEngine sets its own context when it is made, and a synth makes it: that must come before the test's context.
  (await import('@engine/ToneEngine')).getToneEngine();
  const { FurnaceDispatchSynth } = await import('@engine/furnace-dispatch/FurnaceDispatchSynth');
  const { setDevilboxAudioContext } = await import('@/utils/audio-context');
  makeSynth = (platform) => new FurnaceDispatchSynth(platform);
  setContext = (ctx) => setDevilboxAudioContext(ctx);
  chipOutput = () => FurnaceDispatchEngine.getInstance().getOrCreateSharedGain();
}, 120_000);

/** Level of a held C-4 on one chip channel, for the default patch in instrument slot `slot`. */
async function level(type: string, channel: number, slot: number): Promise<number> {
  const rate = 44100;
  const ctx = new OfflineAudioContext(2, 0.5 * rate, rate);
  const resumeRender = letEnginesStart(ctx);
  setContext(ctx as unknown as AudioContext);
    const config = { ...getDefaultFurnaceConfig(type), previewChannel: channel } as FurnaceConfig;
  const synth = makeSynth(SYNTH_TO_DISPATCH[type]);
  synth.setFurnaceInstrumentIndex(slot);
  await Promise.race([synth.uploadInstrumentFromConfig(config as unknown as Record<string, unknown>, 'patch'), realDelay(8000)]);
  chipOutput()?.connect(ctx.destination);
  let played = -1;
  void ctx.suspend(0.05).then(async () => {
    played = synth.setSongChannel(115, config);
    synth.triggerAttack('C4', undefined, 1);
    await realDelay(20);
    await resumeRender();
  });
  const audio = await ctx.startRendering();
  synth.dispose();
  expect(played).toBe(channel);
  let sum = 0;
  const from = 0.2 * rate;
  for (const side of [0, 1]) for (const v of audio.getChannelData(side).subarray(from)) sum += v * v;
  return Math.sqrt(sum / (2 * (audio.length - from)));
}

describe('a key sounds with the default patch', () => {
  it('on each of the six SAA1099 channels, all at one level', async () => {
    const levels: number[] = [];
    for (let ch = 0; ch < 6; ch++) levels.push(await level('FurnaceSAA', ch, userInstrumentSlot(1)));
    console.log(`[MEASURED] SAA1099 ${levels.map((v) => v.toFixed(4))}`);
    expect(levels[0]).toBeGreaterThan(0.001);
    for (const v of levels) expect(v / levels[0]).toBeCloseTo(1, 1);
  }, 120_000);

  it('on the MultiPCM, for a user instrument and for a song instrument other than 0', async () => {
    const levels: number[] = [];
    for (const [ch, slot] of [[0, userInstrumentSlot(1)], [27, userInstrumentSlot(1)], [0, 3]]) levels.push(await level('FurnaceMULTIPCM', ch, slot));
    console.log(`[MEASURED] MultiPCM ${levels.map((v) => v.toFixed(4))}`);
    for (const v of levels) expect(v).toBeGreaterThan(0.001);
  }, 120_000);
});

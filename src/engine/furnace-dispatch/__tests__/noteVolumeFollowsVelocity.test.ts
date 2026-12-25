/**
 * Mega Drive and Neo Geo instruments were nearly silent from the keyboard: note velocity went straight into the chip's
 * logarithmic volume register, so velocity 0.8 lost 19.5 dB instead of the 2 dB it loses on every other synth.
 * Every chip and voice kind is rendered offline. VEL_OUT=<file> also writes the measured table.
 */
import { beforeAll, describe, expect, it } from 'vitest';
import { appendFileSync } from 'node:fs';
import { installRealWebAudio, letEnginesStart, realDelay, resolveWorkletsFromPublic, servePublicToFetch } from '@/test/audio/realWebAudio';
import { SYNTH_TO_DISPATCH } from '@engine/furnace-dispatch/synthPlatforms';
import { getDefaultFurnaceConfig } from '@engine/factories/furnaceDefaultConfig';
import { userInstrumentSlot } from '@engine/furnace-dispatch/fmInstrument';
import { CHIP_SPECS, chipChannelsOfKind } from '../chipVoiceKinds';
import { maxVolumeOfChannel, volumeOfLevel } from '../channelVolume';
import { FurnaceTickEffects } from '../FurnaceTickEffects';
import { DivCmd } from '../FurnaceDispatchEngine';
import { FurnaceDispatchPlatform as P } from '../platforms';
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
  (await import('@engine/ToneEngine')).getToneEngine();
  const { FurnaceDispatchSynth } = await import('@engine/furnace-dispatch/FurnaceDispatchSynth');
  const { setDevilboxAudioContext } = await import('@/utils/audio-context');
  makeSynth = (platform) => new FurnaceDispatchSynth(platform);
  setContext = (ctx) => setDevilboxAudioContext(ctx);
  chipOutput = () => FurnaceDispatchEngine.getInstance().getOrCreateSharedGain();
}, 120_000);

/** A sample voice has no sound of its own: it gets half a second of a 440 Hz sine. */
const SINE = { data: Int16Array.from({ length: 11025 }, (_, i) => 20000 * Math.sin((2 * Math.PI * 440 * i) / 22050)), rate: 22050, name: 'sine' };

async function level(type: string, channel: number, insType: number | undefined, velocity: number): Promise<number> {
  const rate = 44100;
  const ctx = new OfflineAudioContext(2, 0.4 * rate, rate);
  const resumeRender = letEnginesStart(ctx);
  setContext(ctx as unknown as AudioContext);
  const config = { ...getDefaultFurnaceConfig(type), previewChannel: channel, ...(insType === undefined ? {} : { divInsType: insType }), ...(insType === 37 || insType === 38 ? { userSample: SINE } : {}) } as FurnaceConfig;
  const synth = makeSynth(SYNTH_TO_DISPATCH[type]);
  synth.setFurnaceInstrumentIndex(userInstrumentSlot(1));
  await Promise.race([synth.uploadInstrumentFromConfig(config as unknown as Record<string, unknown>, 'patch'), realDelay(8000)]);
  await Promise.race([synth.ready, realDelay(8000)]);
  chipOutput()?.connect(ctx.destination);
  void ctx.suspend(0.05).then(async () => {
    synth.setSongChannel(115, config);
    synth.triggerAttack('C4', undefined, velocity);
    await realDelay(20);
    await resumeRender();
  });
  const audio = await ctx.startRendering();
  synth.dispose();
  let energy = 0;
  for (const side of [0, 1]) {
    const part = audio.getChannelData(side).subarray(0.1 * rate);
    const mean = part.reduce((a, v) => a + v, 0) / part.length;
    energy += part.reduce((a, v) => a + (v - mean) ** 2, 0) / part.length / 2;
  }
  return 10 * Math.log10(energy + 1e-12);
}

const seen = new Set<number>();
const cases: [string, string, number, number | undefined][] = [];
for (const [type, platform] of Object.entries(SYNTH_TO_DISPATCH)) {
  if (seen.has(platform)) continue;
  seen.add(platform);
  const spec = CHIP_SPECS.find((s) => s.synthType === type);
  if (spec) for (const k of spec.kinds) cases.push([type, k.id, chipChannelsOfKind(spec, k)[0], k.insTypes[0]]);
  else cases.push([type, 'all', 0, undefined]);
}

/** Chips whose volume does not follow velocity, from their own design: 1 or 2 volume steps, or a saturating table. */
const FIXED = new Set(['FurnaceGBA', 'FurnacePOKEMINI', 'FurnacePET', 'FurnacePCSPKR', 'FurnaceZXBEEPER', 'FurnacePONG', 'FurnacePV1000', 'FurnaceGA20', 'FurnaceMSM6258', 'FurnaceMSM5232']);
/** The OPL4 PCM voice has no sound of its own and no user sample path. */
const SILENT = new Set(['FurnaceOPL4 pcm']);

describe('velocity 0.8 on every Furnace chip', () => {
  it.each(cases)('%s %s loses what other synths lose', async (type, kind, channel, ins) => {
    const [full, normal, half] = [await level(type, channel, ins, 1), await level(type, channel, ins, 0.8), await level(type, channel, ins, 0.5)];
    if (process.env.VEL_OUT) {
      appendFileSync(process.env.VEL_OUT, `${type} ${kind} ch${channel} max${maxVolumeOfChannel(SYNTH_TO_DISPATCH[type], channel)} ${[full, normal, half].map((x) => x.toFixed(1)).join(' ')} loss8 ${(full - normal).toFixed(1)} loss5 ${(full - half).toFixed(1)}\n`);
    }
    if (SILENT.has(`${type} ${kind}`)) return;
    expect(full).toBeGreaterThan(-119);
    expect(full - normal).toBeLessThan(3.5);
    if (FIXED.has(type)) return;
    expect(full - normal).toBeGreaterThan(0.6);
    expect(full - half).toBeGreaterThan(3.5);
    expect(full - half).toBeLessThan(9);
  }, 60_000);
});

describe('volume command of a level', () => {
  it('is the chip maximum at full level, 0 at none, and never falls as the level rises', () => {
    for (const platform of new Set(Object.values(SYNTH_TO_DISPATCH))) {
      for (let chan = 0; chan < 17; chan++) {
        const max = platform === P.VRC7 ? 15 : maxVolumeOfChannel(platform, chan);
        expect([volumeOfLevel(platform, chan, 1), volumeOfLevel(platform, chan, 0)]).toEqual([max, 0]);
        const steps = Array.from({ length: 101 }, (_, i) => volumeOfLevel(platform, chan, i / 100));
        expect(steps).toEqual([...steps].sort((a, b) => a - b));
      }
    }
  });

  it('is linear on a chip with a linear register and on the ADPCM-B voice', () => {
    expect([volumeOfLevel(P.NES, 0, 0.8), volumeOfLevel(P.C64_6581, 0, 0.8), volumeOfLevel(P.AMIGA, 0, 0.5)]).toEqual([12, 12, 32]);
    expect(volumeOfLevel(P.YM2610_FULL, 13, 0.8)).toBe(204);
  });

  it('is the volume a slide starts from on a row with its own level', () => {
    const fx = new FurnaceTickEffects();
    const level = volumeOfLevel(P.YM2612, 0, 0.8);
    expect(level).toBe(124);
    fx.beginRow(0, 48, null, [{ effect: 0x0A, param: 0x01 }], 127, level);
    const sent = [...Array(3)].flatMap(() => fx.tick(0)).filter((c) => c.cmd === DivCmd.VOLUME).map((c) => c.val1);
    expect(sent[0]).toBeGreaterThanOrEqual(123);
  });
});

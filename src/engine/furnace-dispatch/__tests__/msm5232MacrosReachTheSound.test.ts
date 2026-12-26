/**
 * The MSM5232 instrument had no named macros in the editor and went to the chip under an unknown instrument type.
 * Each macro msm5232.cpp reads must change what the shipped WASM renders.
 */
import { beforeAll, describe, expect, it } from 'vitest';
import { installRealWebAudio, letEnginesStart, realDelay, resolveWorkletsFromPublic, servePublicToFetch } from '@/test/audio/realWebAudio';
import { getDefaultFurnaceConfig } from '@engine/factories/furnaceDefaultConfig';
import { userInstrumentSlot } from '@engine/furnace-dispatch/fmInstrument';
import { FurnaceMacroType as T, type FurnaceConfig } from '@typedefs/instrument';
import { FurnaceDispatchPlatform as P } from '../platforms';

let setContext: (ctx: AudioContext) => void;
let makeSynth: () => import('../FurnaceDispatchSynth').FurnaceDispatchSynth;
let chipOutput: () => AudioNode | null;
let setChipFlags: (flags: string) => void;

beforeAll(async () => {
  installRealWebAudio();
  resolveWorkletsFromPublic();
  servePublicToFetch();
  const { FurnaceDispatchEngine } = await import('../FurnaceDispatchEngine');
  (await import('@engine/ToneEngine')).getToneEngine();
  const { FurnaceDispatchSynth } = await import('../FurnaceDispatchSynth');
  const { setDevilboxAudioContext } = await import('@/utils/audio-context');
  makeSynth = () => new FurnaceDispatchSynth(P.MSM5232);
  setContext = (ctx) => setDevilboxAudioContext(ctx);
  setChipFlags = (flags) => FurnaceDispatchEngine.getInstance().setChipFlags(flags, P.MSM5232);
  chipOutput = () => FurnaceDispatchEngine.getInstance().getOrCreateSharedGain();
}, 120_000);

const RATE = 44100;
async function render(macros: [T, number][], flags = ''): Promise<Float32Array> {
  const ctx = new OfflineAudioContext(2, 0.6 * RATE, RATE);
  const resumeRender = letEnginesStart(ctx);
  setContext(ctx as unknown as AudioContext);
  const config = {
    ...getDefaultFurnaceConfig('FurnaceMSM5232'),
    macros: macros.map(([type, value]) => ({ type, code: type, data: [value], loop: -1, release: -1, mode: 0 })),
  } as FurnaceConfig;
  const synth = makeSynth();
  synth.setFurnaceInstrumentIndex(userInstrumentSlot(1));
  await Promise.race([synth.uploadInstrumentFromConfig(config as unknown as Record<string, unknown>, 'patch'), realDelay(8000)]);
  await Promise.race([synth.ready, realDelay(8000)]);
  chipOutput()?.connect(ctx.destination);
  void ctx.suspend(0.05).then(async () => {
    if (flags) setChipFlags(flags);
    synth.setSongChannel(115, config);
    synth.triggerAttack('C4', undefined, 1);
    await realDelay(20);
    await resumeRender();
  });
  const audio = await ctx.startRendering();
  synth.dispose();
  return audio.getChannelData(0).slice();
}
/** Energy of each 50 ms window and its zero crossings: the parts of the sound a phase offset does not move. */
function shape(sound: Float32Array): number[] {
  const out: number[] = [];
  for (let at = 0; at + 2205 <= sound.length; at += 2205) {
    const part = sound.subarray(at, at + 2205);
    const mean = part.reduce((a, v) => a + v, 0) / part.length;
    let energy = 0, crossings = 0;
    part.forEach((v, i) => { energy += (v - mean) ** 2; if (i && (v > mean) !== (part[i - 1] > mean)) crossings++; });
    out.push(Math.sqrt(energy / part.length) * 100, crossings / 10);
  }
  return out;
}
const distance = (a: number[], b: number[]) => a.reduce((sum, v, i) => sum + Math.abs(v - b[i]), 0);

describe('the macros of an MSM5232 instrument', () => {
  it('each change the sound', async () => {
    const plain = shape(await render([]));
    expect(Math.max(...plain)).toBeGreaterThan(0.1);
    const same = distance(plain, shape(await render([])));
    // Attack is heard on a slow envelope, decay without sustain
    const cases: [string, [T, number][], [T, number][]][] = [
      ['arpeggio', [], [[T.ARP, 12]]],
      ['group feet', [[T.DUTY, 1 + 16]], [[T.DUTY, 8 + 16]]],
      ['group attack', [[T.EX1, 0]], [[T.EX1, 5]]],
      ['group decay', [[T.DUTY, 15], [T.EX2, 0]], [[T.DUTY, 15], [T.EX2, 5]]],
      ['noise', [], [[T.EX3, 1]]],
    ];
    const moved: Record<string, number> = {};
    // As in Furnace, volume is heard only when the chip setting Envelope Mode is External
    const external = 'groupEnv0=false\ngroupEnv1=false\n';
    const loud = shape(await render([[T.DUTY, 31], [T.VOL, 127]], external));
    moved.volume = distance(loud, shape(await render([[T.DUTY, 31], [T.VOL, 30]], external)));
    for (const [name, from, to] of cases) moved[name] = distance(shape(await render(from)), shape(await render(to)));
    console.log(`[msm5232] same ${same.toFixed(2)}`, JSON.stringify(moved));
    for (const [name, change] of Object.entries(moved)) expect(change, name).toBeGreaterThan(same * 3 + 0.5);
  }, 120_000);
});

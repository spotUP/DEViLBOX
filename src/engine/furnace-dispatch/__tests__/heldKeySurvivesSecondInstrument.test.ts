/**
 * Two instruments of one chip played live (keyboard or MIDI, no song channel) both used the chip's preview channel:
 * a key on the second replaced the held note of the first, and letting the first go cut the second.
 */
import { describe, it, expect, beforeAll } from 'vitest';
import { installRealWebAudio, letEnginesStart, realDelay, resolveWorkletsFromPublic, servePublicToFetch } from '@/test/audio/realWebAudio';
import { SYNTH_TO_DISPATCH } from '@engine/furnace-dispatch/synthPlatforms';
import { getDefaultFurnaceConfig } from '@engine/factories/furnaceDefaultConfig';
import { CHIP_SPECS, kindOfChipChannel } from '@engine/furnace-dispatch/chipVoiceKinds';
import { alikeChannels } from '@engine/furnace-dispatch/liveVoices';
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

/** One key event: `slot` is the live voice slot the allocator gives (100-115). */
type KeyEvent = { at: number; synth: 0 | 1; note: string; down: boolean };

/** Level of the last 0.15 s of a 0.9 s render of these keys on two instruments of one chip; the chip channel of each key-down. */
async function play(type: string, events: KeyEvent[], patch: Partial<FurnaceConfig> = {}): Promise<{ late: number; channels: number[] }> {
  const rate = 44100;
  const ctx = new OfflineAudioContext(2, 0.9 * rate, rate);
  const resumeRender = letEnginesStart(ctx);
  setContext(ctx as unknown as AudioContext);
  const config = { ...getDefaultFurnaceConfig(type), ...patch } as FurnaceConfig;
  const synths = [513, 514].map((index) => {
    const synth = makeSynth(SYNTH_TO_DISPATCH[type]);
    synth.setFurnaceInstrumentIndex(index);
    return synth;
  });
  for (const synth of synths) {
    await Promise.race([synth.uploadInstrumentFromConfig(config as unknown as Record<string, unknown>, 'patch'), realDelay(8000)]);
  }
  chipOutput()?.connect(ctx.destination);
  const channels: number[] = [];
  let slot = 115;
  for (const e of events) {
    void ctx.suspend(e.at).then(async () => {
      if (e.down) {
        channels.push(synths[e.synth].setSongChannel(slot--, config));
        synths[e.synth].triggerAttack(e.note, undefined, 1);
      } else synths[e.synth].triggerRelease(e.note);
      await realDelay(20);
      await resumeRender();
    });
  }
  const audio = await ctx.startRendering();
  synths.forEach((s) => s.dispose());
  let sum = 0;
  const from = Math.round(0.75 * rate);
  for (const side of [0, 1]) for (const v of audio.getChannelData(side).subarray(from)) sum += v * v;
  return { late: Math.sqrt(sum / (2 * (audio.length - from))), channels };
}

const firstHeld: KeyEvent = { at: 0.05, synth: 0, note: 'C4', down: true };
const secondTapped: KeyEvent[] = [{ at: 0.3, synth: 1, note: 'G4', down: true }, { at: 0.5, synth: 1, note: 'G4', down: false }];

it('a live note never moves to a channel of another voice kind', () => {
  for (const spec of CHIP_SPECS) {
    for (let home = 0; kindOfChipChannel(spec, home); home++) {
      for (const c of alikeChannels(SYNTH_TO_DISPATCH[spec.synthType], home, 99)) {
        expect(kindOfChipChannel(spec, c)?.id, `${spec.synthType} ${home} -> ${c}`).toBe(kindOfChipChannel(spec, home)?.id);
      }
    }
  }
});

describe('two instruments of one Furnace chip on the keyboard', () => {
  it.each(['FurnaceNES', 'FurnacePSG', 'FurnaceC64', 'FurnaceOPN', 'FurnaceOPM', 'FurnaceAY'])(
    '%s: a held note keeps sounding when a key on the other instrument is pressed and let go', async (type) => {
      const alone = await play(type, [firstHeld]);
      const both = await play(type, [firstHeld, ...secondTapped]);
      console.log(`[MEASURED] ${type}: held note alone ${alone.late.toFixed(4)}, after the other key ${both.late.toFixed(4)}, channels ${both.channels}`);
      expect(alone.late).toBeGreaterThan(0.001);
      expect(both.late / alone.late).toBeGreaterThan(0.7);
    }, 60_000);

  it('the NES triangle is one channel: the second key takes it, and letting the first go does not cut the second', async () => {
    const triangle = { previewChannel: 2 };
    const taken = await play('FurnaceNES', [firstHeld, { at: 0.3, synth: 1, note: 'G4', down: true }], triangle);
    const firstLetGo = await play('FurnaceNES',
      [firstHeld, { at: 0.3, synth: 1, note: 'G4', down: true }, { at: 0.5, synth: 0, note: 'C4', down: false }], triangle);
    console.log(`[MEASURED] triangle: second held ${taken.late.toFixed(4)}, first let go ${firstLetGo.late.toFixed(4)}`);
    expect(taken.channels).toEqual([2, 2]);
    expect(taken.late).toBeGreaterThan(0.001);
    expect(firstLetGo.late / taken.late).toBeGreaterThan(0.7);
  }, 60_000);

  it('one instrument keeps its channel when its key is repeated', async () => {
    const { channels } = await play('FurnaceNES', [firstHeld, { at: 0.2, synth: 0, note: 'C4', down: false },
      { at: 0.3, synth: 0, note: 'C4', down: true }, { at: 0.4, synth: 0, note: 'E4', down: true }]);
    expect(channels).toEqual([0, 0, 0]);
  }, 60_000);
});

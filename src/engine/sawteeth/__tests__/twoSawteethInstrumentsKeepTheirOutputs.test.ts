/**
 * All Sawteeth preview voices left the worklet mixed on one output, wired to the synth that played last: a key on a second
 * instrument moved the held note of the first to the second instrument's volume and effects, and silenced it on its own.
 */
import { readFileSync } from 'node:fs';
import { beforeAll, expect, it } from 'vitest';
import { installRealWebAudio, letEnginesStart, realDelay, resolveWorkletsFromPublic, servePublicToFetch } from '@/test/audio/realWebAudio';

type SynthClass = typeof import('../SawteethSynth').SawteethSynth;
let Synth: SynthClass;
let setContext: (ctx: AudioContext) => void;

beforeAll(async () => {
  installRealWebAudio();
  resolveWorkletsFromPublic();
  servePublicToFetch();
  Synth = (await import('../SawteethSynth')).SawteethSynth;
  const { setDevilboxAudioContext } = await import('@/utils/audio-context');
  setContext = (ctx) => setDevilboxAudioContext(ctx);
  const { useFormatStore } = await import('@/stores/useFormatStore');
  const song = readFileSync('public/data/songs/sawteeth/okolaNUKE.st');
  useFormatStore.setState({ sawteethFileData: new Uint8Array(song).buffer });
}, 120_000);

/** Level of each instrument's own output over 0.5-0.9 s; a key goes down on `first` at 0.1 s, on `second` at 0.3 s. */
async function play(first: number | null, second: number | null): Promise<[number, number]> {
  const rate = 44100;
  const ctx = new OfflineAudioContext(2, 0.9 * rate, rate);
  const resumeRender = letEnginesStart(ctx);
  setContext(ctx as unknown as AudioContext);
  const synths = [new Synth(1), new Synth(2)];
  await Promise.race([Promise.all(synths.map((s) => s.ensureInitialized())), realDelay(8000)]);
  const sides = ctx.createChannelMerger(2);
  synths.forEach((s, side) => s.output.connect(sides, 0, side));
  sides.connect(ctx.destination);
  for (const [at, synth, note] of [[0.1, 0, first], [0.3, 1, second]] as const) {
    if (note === null) continue;
    void ctx.suspend(at).then(async () => {
      synths[synth].triggerAttack(note, undefined, 1);
      await realDelay(200);
      await resumeRender();
    });
  }
  const audio = await ctx.startRendering();
  synths.forEach((s) => s.dispose());
  return [0, 1].map((side) => {
    const late = audio.getChannelData(side).subarray(0.5 * rate);
    return Math.sqrt(late.reduce((sum, v) => sum + v * v, 0) / late.length);
  }) as [number, number];
}

it('a held note stays on its own instrument when a key on another Sawteeth instrument is pressed', async () => {
  const firstAlone = await play(60, null);
  const secondAlone = await play(null, 67);
  const both = await play(60, 67);
  console.log(`[MEASURED] first alone ${firstAlone}, second alone ${secondAlone}, both ${both}`);
  expect(firstAlone[0]).toBeGreaterThan(0.001);
  expect(secondAlone[1]).toBeGreaterThan(0.001);
  expect(both[0] / firstAlone[0]).toBeCloseTo(1, 1);
  expect(both[1] / secondAlone[1]).toBeCloseTo(1, 1);
}, 120_000);

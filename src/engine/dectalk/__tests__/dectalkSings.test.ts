// @vitest-environment node
/**
 * DECtalk with Sing on, on its real wasm and an offline Web Audio context: a key ends its sound also when its render comes
 * after the key up, Stop silences what waits, '_' and joined words glide, and with Sing off nothing of this is there.
 * The pitch, the syllables and the key up of a whole line are measured in src/lib/song/__tests__/robotsSing.test.ts.
 */
import { afterEach, expect, it, vi } from 'vitest';
await vi.hoisted(async () => {
  (await import('@/test/audio/realWebAudio')).installRealWebAudio();
  (globalThis as unknown as { addEventListener?: unknown }).addEventListener ??= () => {};
});
import { DectalkWorker } from '@/test/audio/dectalkWorker';
vi.mock('@/utils/audio-context', async (original) => ({
  ...(await original<object>()), getDevilboxAudioContext: () => (globalThis as unknown as { __context: unknown }).__context,
}));
import { DECtalkSynth, type DECtalkConfig } from '../DECtalkSynth';
import { sungNote } from '../sungPhonemes';

const RATE = 48000;
interface Offline { currentTime: number; destination: AudioNode; suspend(t: number): Promise<void>; resume(): Promise<void>; startRendering(): Promise<AudioBuffer> }
const g = globalThis as unknown as { __context: Offline; OfflineAudioContext: new (c: number, n: number, r: number) => Offline };
afterEach(() => vi.unstubAllGlobals());

/** Every text the engines are asked for, one list a worker. */
const asked: string[][] = [];
class ListeningWorker extends DectalkWorker {
  private readonly texts: string[] = [];
  constructor() { super(); asked.push(this.texts); }
  override postMessage(message: { id: number; text: string; voice: number; rate: number }): Promise<void> {
    this.texts.push(message.text);
    return super.postMessage(message);
  }
}

async function start(config: Partial<DECtalkConfig>, seconds: number): Promise<{ synth: DECtalkSynth; settled(): Promise<void>; at(t: number, act: () => void): void; render(): Promise<Float32Array> }> {
  vi.stubGlobal('Worker', ListeningWorker);
  const context = g.__context = new g.OfflineAudioContext(1, seconds * RATE, RATE);
  const synth = new DECtalkSynth(config);
  synth.output.connect(context.destination);
  await synth.ready();
  const settled = async (): Promise<void> => { await (synth as unknown as { _singer: { settled(): Promise<void> } | null })._singer?.settled(); };
  return {
    synth, settled,
    at: (t, act) => { void context.suspend(t).then(async () => { act(); await settled(); return context.resume(); }); },
    render: async () => (await context.startRendering()).getChannelData(0).slice(),
  };
}
const rms = (s: Float32Array, from: number, to: number): number => {
  const cut = s.subarray(from * RATE, to * RATE);
  return Math.sqrt(cut.reduce((sum, v) => sum + v * v, 0) / cut.length);
};
function pitch(s: Float32Array, from: number, to: number, wanted: number): number {
  const cut = s.subarray(from * RATE, to * RATE), last = Math.ceil(RATE / wanted * 1.4);
  let best = -Infinity, at = 0;
  for (let lag = Math.floor(RATE / wanted / 1.4); lag <= last; lag++) {
    let m = 0;
    for (let i = 0; i + last < cut.length; i++) m += cut[i] * cut[i + lag];
    if (m > best) { best = m; at = lag; }
  }
  return RATE / at;
}
const cents = (hz: number, wanted: number): number => Math.abs(1200 * Math.log2(hz / wanted));
const SING: Partial<DECtalkConfig> = { text: 'DAI-SY DO _', singMode: true };

it('a held vowel sounds far past its render, on the note, and ends with the key', async () => {
  const { synth, settled, render } = await start(SING, 8);
  synth.triggerAttack('A3', 0, 1);
  synth.triggerRelease(6);
  await settled();
  const sound = await render();
  for (let t = 0.3; t < 5.8; t += 0.3) {
    expect(cents(pitch(sound, t, t + 0.3, 220), 220), `at ${t.toFixed(1)} s`).toBeLessThan(25);
    expect(rms(sound, t, t + 0.05) / rms(sound, 3, 4), `at ${t.toFixed(1)} s`).toBeGreaterThan(0.5);
  }
  expect(rms(sound, 6.3, 8)).toBeLessThan(1e-4);
});

it('the Pitch knob changes the voice and not the note, over the whole keyboard', async () => {
  for (const pitchKnob of [0, 0.42, 1]) {
    for (const midi of [24, 45, 60, 84]) {
      const { synth, settled, render } = await start({ ...SING, pitch: pitchKnob }, 2);
      synth.triggerAttack(midi, 0, 1);
      await settled();
      const wanted = 440 * 2 ** ((midi - 69) / 12);
      expect(cents(pitch(await render(), 0.4, 1.6, wanted), wanted), `key ${midi}, pitch ${pitchKnob}`).toBeLessThan(35);
    }
  }
  expect([sungNote(36, 1).note, sungNote(72, 1).note, sungNote(20, 1).note, sungNote(100, 1).note]).toEqual([1, 37, 1, 37]);
});

it("'_' holds the syllable for the next note, which only changes the pitch", async () => {
  const { synth, at, settled, render } = await start({ ...SING, text: 'DO _' }, 3);
  synth.triggerAttack('A2', 0, 1);
  await settled();
  at(1, () => { synth.triggerRelease(1); synth.triggerAttack('A3', 1, 1); });
  at(2, () => synth.triggerRelease(2));
  const sound = await render();
  expect(cents(pitch(sound, 0.4, 0.9, 110), 110)).toBeLessThan(25);
  expect(cents(pitch(sound, 1.4, 1.9, 220), 220)).toBeLessThan(25);
  // no gap where the notes meet
  expect(rms(sound, 0.98, 1.03) / rms(sound, 0.5, 0.9)).toBeGreaterThan(0.5);
  expect(rms(sound, 2.3, 3)).toBeLessThan(1e-4);
});

it('without One Syllable a Note the words run on in tune with the key, and end with it', async () => {
  const { synth, at, settled, render } = await start({ ...SING, text: 'WE ARE NOW', syllableMode: false }, 3);
  synth.triggerAttack('A2', 0, 1);
  await settled();
  at(0.6, () => { synth.triggerRelease(0.6); synth.triggerAttack('C3', 0.6, 1); });
  at(2, () => synth.triggerRelease(2));
  const sound = await render();
  expect(cents(pitch(sound, 0.1, 0.55, 110), 110)).toBeLessThan(40);
  expect(cents(pitch(sound, 0.8, 1.1, 130.8), 130.8)).toBeLessThan(40);
  expect(rms(sound, 1.5, 1.95)).toBeGreaterThan(0.01);
  expect(rms(sound, 2.2, 3)).toBeLessThan(1e-4);
});

it('a short "your" has its o and its r: not "yuh" (owner, Robots Sing)', async () => {
  const { synth, settled, render } = await start({ ...SING, text: 'YOUR' }, 1);
  synth.triggerAttack('C3', 0, 1);
  synth.triggerRelease(0.167);
  await settled();
  const sound = await render();
  // The r after the key up was 35 dB under the vowel
  expect(rms(sound, 0.18, 0.22) / rms(sound, 0.1, 0.16)).toBeGreaterThan(0.2);
  // The o: little sound between 1100 and 1500 Hz, where the second formant of "uh" is
  const power = (from: number, to: number): number => {
    const cut = sound.subarray(0.09 * RATE, 0.15 * RATE);
    let sum = 0;
    for (let hz = from; hz < to; hz += 10) {
      let re = 0, im = 0;
      cut.forEach((v, i) => { const w = v * (0.5 - 0.5 * Math.cos(2 * Math.PI * i / cut.length)), a = 2 * Math.PI * hz * i / RATE; re += w * Math.cos(a); im += w * Math.sin(a); });
      sum += re * re + im * im;
    }
    return sum;
  };
  expect(10 * Math.log10(power(800, 1100) / power(1100, 1500))).toBeGreaterThan(3);
});

it('Stop silences a key that waits for its render, and the next key sings the first syllable', async () => {
  const { synth, settled, render } = await start(SING, 2);
  synth.triggerAttack('D3', 0, 1); // not rendered yet
  synth.releaseAll();
  await settled();
  const spoken = asked.at(-1)!.length;
  synth.triggerAttack('E3', 1, 1);
  await settled();
  expect(asked.at(-1)!.slice(spoken).join()).toContain('d<15,17>eh<');
  const sound = await render();
  expect(rms(sound, 0, 0.95)).toBe(0);
  expect(rms(sound, 1.2, 2)).toBeGreaterThan(0.01);
});

it('the notes of a song are rendered before it plays, joined ones too', async () => {
  const { synth, settled } = await start(SING, 1);
  synth.warmUp(['C3', 'E3']);
  await vi.waitFor(() => expect((synth as unknown as { _singer: { sounds: Map<string, unknown> } })._singer.sounds.size).toBe(0));
  const texts = asked.at(-1)!.length;
  for (const [n, note] of ['C3', 'E3', 'C3', 'C3', 'E3'].entries()) {
    synth.triggerAttack(note, n, 1);
    synth.triggerRelease(n === 1 ? 2 : n + 0.9); // the second is joined to the third
  }
  await settled();
  expect(asked.at(-1)!.length).toBe(texts);
});

it('with Sing off it speaks its whole text on an engine that never sings, and a key up does nothing', async () => {
  asked.length = 0;
  vi.resetModules();
  const { DECtalkSynth: Fresh } = await import('../DECtalkSynth');
  vi.stubGlobal('Worker', ListeningWorker);
  const context = g.__context = new g.OfflineAudioContext(1, 3 * RATE, RATE);
  const synth = new Fresh({ text: 'Daisy, Daisy, give me your answer.' });
  synth.output.connect(context.destination);
  await synth.ready();
  synth.triggerAttack(60, 0, 1);
  synth.triggerRelease(0.2);
  synth.releaseNote(60, 0.2);
  const sound = (await context.startRendering()).getChannelData(0).slice();
  expect(asked).toEqual([['Daisy, Daisy, give me your answer.']]);
  expect(rms(sound, 0.8, 1.4)).toBeGreaterThan(0.01);

  // Sing goes to a second engine: phoneme mode would stay on in the first one
  synth.applyConfig({ singMode: true });
  await vi.waitFor(() => expect(asked).toHaveLength(2));
  await vi.waitFor(() => expect(asked[1].length).toBeGreaterThan(0));
  expect(asked[0]).toHaveLength(1);
  expect(asked[1].every((text) => text.startsWith('[:phoneme on]'))).toBe(true);
});

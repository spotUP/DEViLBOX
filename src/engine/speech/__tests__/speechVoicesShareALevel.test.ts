// @vitest-environment node
/**
 * Every speech synth says the same words at its default settings; its level is the loudness of its own sound code plus
 * the level the engine gives a new instrument (getNormalizedVolume with the offset of the synth). The offsets put all of
 * them on one level (owner, 2026-12-28: "Level all of them"); before, they stood up to 20 dB apart.
 * The chips run their real worklet and wasm, V2 Speech its Ronan voice in the real V2 worklet and its SAM voice as a
 * buffer, DECtalk its real wasm. FormantSynth has no words: it holds its default vowel.
 * Two voices share their offset with others and carry a level step of their own: the SAM voice of V2 Speech
 * (V2SpeechSynth.ts) and the speech model of Plaits (plaits_synth.cc), whose offset belongs to all 24 models.
 */
import { createRequire } from 'node:module';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { afterAll, beforeAll, expect, it, vi } from 'vitest';
// Tone looks for the Web Audio classes when it loads, so the real ones are there before any import
await vi.hoisted(async () => {
  (await import('@/test/audio/realWebAudio')).installRealWebAudio();
  (globalThis as unknown as { addEventListener?: unknown }).addEventListener ??= () => {};
});
import { measureBufferLoudness } from '@/lib/audio/loudnessMeter';
import { OFFSET_STEP } from '../../../../tools/speech-offset-step';
import { ROOT, inlineWorkletImports, startWorklet, stereoOutputs } from '@/engine/__tests__/workletHarness';

const RATE = 48000, SECONDS = 5, NOTE = 60, WORDS = 'WE ARE THE ROBOTS AND WE SPEAK TO YOU';
interface Offline { destination: unknown; startRendering(): Promise<{ getChannelData(c: number): Float32Array }> }
const g = globalThis as unknown as { __workletClock: number; __context?: unknown; currentTime?: number; sampleRate?: number; OfflineAudioContext: new (c: number, n: number, r: number) => Offline };
vi.mock('@/utils/audio-context', async (original) => ({
  ...(await original<Record<string, unknown>>()),
  getDevilboxAudioContext: () => (globalThis as unknown as { __context?: unknown }).__context ?? {
    get currentTime() { return (globalThis as unknown as { __workletClock: number }).__workletClock; },
    createGain: () => ({ connect: () => {}, gain: { value: 1 } }),
  },
}));

/** The common level of a new speech instrument, LUFS, and the highest a peak may reach, dBFS. */
const TARGET = -20, CEILING = 0;
/** The offsets before 2026-12-28, dB: the same check must refuse them. */
const BEFORE: Record<string, number> = {
  Plaits: -3.5, Sam: 16, V2Speech: 0, DECtalk: 16, Narrator: 4, PinkTrombone: 6, FormantSynth: -1,
  MAMEVotrax: 20, MAMEMEA8000: 12, MAMESP0250: 26, MAMETMS5220: 0, MAMES14001A: 4, MAMEVLM5030: 34, MAMEHC55516: 5,
};

const CHIPS = ['Votrax', 'MEA8000', 'SP0250', 'TMS5220', 'S14001A', 'VLM5030', 'HC55516'] as const;
let getNormalizedVolume: typeof import('@engine/factories/volumeNormalization')['getNormalizedVolume'];
let instrumentOffsetDb: typeof import('@engine/factories/volumeNormalization')['instrumentOffsetDb'];
beforeAll(async () => {
  const { MAMEBaseSynth } = await import('@engine/mame/MAMEBaseSynth');
  vi.spyOn(MAMEBaseSynth.prototype as unknown as { initSynth(): void }, 'initSynth').mockImplementation(() => {});
  await import('@engine/registry/sdk/misc');
  await import('@engine/registry/sdk/mame');
  ({ getNormalizedVolume, instrumentOffsetDb } = await import('@engine/factories/volumeNormalization'));
}, 120000);

type Worklet = Awaited<ReturnType<typeof startWorklet>>;
/** What the worklet plays from the moment `strike` keys the note, timers in step with the sound. */
async function rendered({ proc }: Worklet, strike: () => void): Promise<Float32Array> {
  const sound = new Float32Array(SECONDS * RATE);
  strike();
  for (let i = 0; i + 128 <= sound.length; i += 128) {
    vi.advanceTimersByTime(128 / 48);
    await null; await null;
    const out = stereoOutputs(1);
    proc.process([], out);
    sound.set(out[0][0], i);
    g.__workletClock += 128 / RATE;
  }
  return sound;
}

async function chip(name: typeof CHIPS[number]): Promise<Float32Array> {
  const { applyChipParameters } = await import('@engine/registry/sdk/mame');
  const Synth = {
    Votrax: (await import('@engine/votrax/VotraxSynth')).VotraxSynth, MEA8000: (await import('@engine/mea8000/MEA8000Synth')).MEA8000Synth,
    SP0250: (await import('@engine/sp0250/SP0250Synth')).SP0250Synth, TMS5220: (await import('@engine/tms5220/TMS5220Synth')).TMS5220Synth,
    S14001A: (await import('@engine/s14001a/S14001ASynth')).S14001ASynth, VLM5030: (await import('@engine/vlm5030/VLM5030Synth')).VLM5030Synth,
    HC55516: (await import('@engine/hc55516/HC55516Synth')).HC55516Synth,
  }[name];
  vi.useFakeTimers();
  try {
    g.__workletClock = 0;
    const worklet = await startWorklet('mame', name, (js) => js.replaceAll('import.meta.url', '"file:///chip.js"'), name, true);
    const synth = Object.assign(new Synth(), { _isReady: true, workletNode: { port: { postMessage: (m: unknown) => { void worklet.send(m); } } } });
    applyChipParameters(synth as never, { id: 1, name, type: 'synth', synthType: `MAME${name}`, volume: 0, pan: 0, effects: [], parameters: { speechText: WORDS } } as never);
    return await rendered(worklet, () => (synth as unknown as { triggerAttack(n: number, t: number, v: number): void }).triggerAttack(NOTE, 0, 1));
  } finally { vi.useRealTimers(); }
}

interface BufferSpeaker { output: unknown; ready(): Promise<void>; triggerAttack(note: number, time: number, velocity: number): void }
/** Sam, the SAM voice of V2 Speech, Narrator and DECtalk render the words to a buffer and play it. */
async function buffered(make: () => Promise<BufferSpeaker>): Promise<Float32Array> {
  const context = new g.OfflineAudioContext(1, SECONDS * RATE, RATE);
  g.__context = context;
  try {
    const synth = await make();
    await synth.ready();
    (synth.output as { connect(d: unknown): void }).connect(context.destination);
    synth.triggerAttack(NOTE, 0, 1);
    return (await context.startRendering()).getChannelData(0).slice();
  } finally { g.__context = undefined; }
}

/** The work of public/dectalk/DECtalk.worker.js with the same wasm, in this thread. */
class DectalkWorker {
  onmessage: ((e: { data: unknown }) => void) | null = null;
  async postMessage({ id, text, voice, rate }: { id: number; text: string; voice: number; rate: number }) {
    interface Dectalk { cwrap(n: string, r: string | null, a: string[]): (v: unknown) => number; _malloc(n: number): number; _synth_init(): void; _synth_get_wav(p: number, n: number): void; _synth_get_wav_size(): number; HEAPU8: Uint8Array }
    const { default: create } = createRequire(import.meta.url)(resolve(ROOT, 'public/dectalk/dectalk_mini.js')) as { default(o: object): Promise<Dectalk> };
    const mod = await create({ wasmBinary: readFileSync(resolve(ROOT, 'public/dectalk/dectalk_mini.wasm')) });
    mod._synth_init();
    mod.cwrap('synth_set_voice', 'number', ['number'])(voice);
    mod.cwrap('synth_set_rate', null, ['number'])(rate);
    mod.cwrap('synth_speak', 'number', ['string'])(text);
    const size = mod._synth_get_wav_size(), at = mod._malloc(size);
    mod._synth_get_wav(at, size);
    this.onmessage?.({ data: { id, wav: mod.HEAPU8.slice(at, at + size) } });
  }
  terminate() {}
}

async function pinkTrombone(): Promise<Float32Array> {
  const { PinkTromboneSynth, DEFAULT_PINK_TROMBONE } = await import('@engine/pinktrombone/PinkTromboneSynth');
  let seed = 1, frame = 0;
  const random = vi.spyOn(Math, 'random').mockImplementation(() => (seed = seed * 48271 % 2147483647) / 2147483647);
  const now = vi.spyOn(Date, 'now').mockReturnValue(1); // the pitch drift is seeded from the clock
  Object.defineProperty(g, 'currentTime', { get: () => frame / RATE, configurable: true });
  g.sampleRate = RATE;
  try {
    type Throat = { port: { onmessage(e: { data: unknown }): void }; process(i: unknown[], o: Float32Array[][], p: object): boolean };
    let Processor!: new () => Throat;
    new Function('AudioWorkletProcessor', 'registerProcessor', inlineWorkletImports(readFileSync(resolve(ROOT, 'public/pinktrombone/PinkTrombone.worklet.js'), 'utf8'), 'pinktrombone'))(
      class { port = { postMessage: () => {}, onmessage: null }; }, (_n: string, cls: typeof Processor) => { Processor = cls; });
    const proc = new Processor();
    const synth = Object.assign(Object.create(PinkTromboneSynth.prototype), {
      start: { isDone: true }, _workletNode: { port: { postMessage: (data: unknown) => { void proc.port.onmessage({ data }); } } }, _config: { ...DEFAULT_PINK_TROMBONE, text: WORDS },
    }) as { _applyAllParams(): void; triggerAttack(n: number, t: number, v: number): void };
    synth._applyAllParams();
    synth.triggerAttack(NOTE, 0, 1);
    const sound = new Float32Array(SECONDS * RATE);
    for (frame = 0; frame + 128 <= sound.length; frame += 128) proc.process([], [[sound.subarray(frame, frame + 128), new Float32Array(128)]], {});
    return sound;
  } finally { random.mockRestore(); now.mockRestore(); delete g.currentTime; delete g.sampleRate; }
}

async function formant(): Promise<Float32Array> {
  const Tone = await import('tone');
  const { createFormantSynth } = await import('@engine/factories/CommunitySynthFactory');
  const buffer = await Tone.Offline(() => {
    const synth = createFormantSynth({ id: 1, name: 'Formant', type: 'synth', synthType: 'FormantSynth', volume: -getNormalizedVolume('FormantSynth', 0), pan: 0, effects: [] } as never) as unknown as { connect(d: unknown): void; triggerAttack(n: string, t: number, v: number): void };
    synth.connect(Tone.getDestination());
    synth.triggerAttack('C4', 0.02, 1);
  }, SECONDS, 1, RATE);
  return buffer.getChannelData(0).slice();
}

async function plaits(): Promise<Float32Array> {
  const { PlaitsSynth, DEFAULT_PLAITS, PLAITS_SPEECH_ENGINE } = await import('@engine/plaits/PlaitsSynth');
  vi.useFakeTimers();
  try {
    g.__workletClock = 0;
    const worklet = await startWorklet('plaits', 'Plaits', (js) => js.replaceAll('import.meta.url', '"file:///plaits.js"').replace(/export\s+default\s+\w+;?\s*$/, ''), 'Plaits', true);
    const synth = Object.assign(Object.create(PlaitsSynth.prototype), {
      isInitialized: true, pendingNotes: [], _worklet: { port: { postMessage: (m: unknown) => { void worklet.send(m); } } }, config: { ...DEFAULT_PLAITS, engine: PLAITS_SPEECH_ENGINE, speechText: WORDS },
    }) as { sendAllParams(): void; triggerAttack(n: number | string, t: number, v: number): void };
    synth.sendAllParams();
    return await rendered(worklet, () => synth.triggerAttack('C4', 0, 1));
  } finally { vi.useRealTimers(); }
}

async function ronan(): Promise<Float32Array> {
  const rig = await import('@engine/v2/__tests__/ronanRig');
  const { V2RonanSynth } = await import('@engine/v2/V2RonanSynth');
  const { NEW_V2_SPEECH } = await import('@/types/instrument/defaults');
  rig.installRig();
  g.__context = rig.context;
  try {
    const synth = new V2RonanSynth({ ...NEW_V2_SPEECH, text: WORDS, singMode: false }); // all the words on one note
    await synth.ready();
    synth.triggerAttack(NOTE, rig.now(), 1);
    const sound = await rig.render(SECONDS);
    synth.dispose();
    return sound;
  } finally { g.__context = undefined; }
}

const VOICES: [name: string, type: string, sound: () => Promise<Float32Array>][] = [
  ['Sam', 'Sam', () => buffered(async () => new (await import('@engine/sam/SAMSynth')).SAMSynth({ ...(await import('@/types/instrument/defaults')).DEFAULT_SAM, text: WORDS }))],
  ['V2 Speech, SAM voice', 'V2Speech', () => buffered(async () => new (await import('@engine/v2/V2SpeechSynth')).V2SpeechSynth({ ...(await import('@/types/instrument/defaults')).DEFAULT_V2_SPEECH, text: WORDS }))],
  ['Narrator', 'Narrator', () => buffered(async () => new (await import('@engine/narrator/NarratorSynth')).NarratorSynth({ ...(await import('@/types/instrument/tonejs')).DEFAULT_NARRATOR, text: WORDS }))],
  ['DECtalk', 'DECtalk', () => { vi.stubGlobal('Worker', DectalkWorker); return buffered(async () => new (await import('@engine/dectalk/DECtalkSynth')).DECtalkSynth({ text: WORDS })); }],
  ...CHIPS.map((name): typeof VOICES[number] => [name, `MAME${name}`, () => chip(name)]),
  ['Pink Trombone', 'PinkTrombone', pinkTrombone],
  ['FormantSynth', 'FormantSynth', formant],
  ['Plaits, speech model', 'Plaits', plaits],
  ['V2 Speech, Ronan', 'V2Speech', ronan], // last: its rig replaces the audio classes
];

const raw = new Map<string, { type: string; loudness: number; peak: number }>();
const table: string[] = [];
afterAll(() => { console.log(`\n${table.join('\n')}\n`); });

/** The voices off the common level or over the ceiling with these offsets. */
function wrong(offset: (type: string, name: string) => number): string[] {
  return [...raw].flatMap(([name, { type, loudness, peak }]) => {
    const level = loudness + DEFAULT_VOLUME + offset(type, name), top = peak + DEFAULT_VOLUME + offset(type, name);
    return Math.abs(level - TARGET) > 2 || top >= CEILING ? [`${name}: ${level.toFixed(1)} LUFS, peak ${top.toFixed(1)} dBFS`] : [];
  });
}
const DEFAULT_VOLUME = -12;

it.each(VOICES)('%s speaks', async (name, type, sound) => {
  const samples = await sound();
  const loudness = measureBufferLoudness([samples], RATE).integrated, peak = 20 * Math.log10(samples.reduce((top, v) => Math.max(top, Math.abs(v)), 1e-9));
  const given = getNormalizedVolume(type, DEFAULT_VOLUME);
  table.push(`${name}: raw ${loudness.toFixed(1)} LUFS peak ${peak.toFixed(1)}, offset ${instrumentOffsetDb(type)}, new instrument ${(loudness + given).toFixed(1)} LUFS peak ${(peak + given).toFixed(1)}`);
  raw.set(name, { type, loudness, peak });
  expect(loudness).toBeGreaterThan(-70);
}, 240000);

it('every speech synth stands within 2 dB of the common level and none clips', () => {
  expect(raw.size).toBe(VOICES.length);
  expect(wrong((type) => instrumentOffsetDb(type))).toEqual([]);
});

it('the shipped songs take back exactly what the offsets moved', () => {
  for (const [type, before] of Object.entries(BEFORE)) if (type !== 'Plaits') expect(OFFSET_STEP[type] ?? 0, type).toBeCloseTo((instrumentOffsetDb(type) ?? 0) - before, 5);
});

it('the check refuses the offsets before 2026-12-28', () => {
  const refused = wrong((type) => BEFORE[type]);
  expect(refused.length, refused.join('; ')).toBeGreaterThan(5);
});

/** The level steps inside two synths, dB; the songs know them too. */
const OWN_STEP: Record<string, number> = { 'V2 Speech, SAM voice': OFFSET_STEP['V2Speech SAM'] - OFFSET_STEP.V2Speech, 'Plaits, speech model': OFFSET_STEP.Plaits };

it('the check refuses the SAM voice of V2 Speech and the speech model of Plaits without their own step', () => {
  const refused = wrong((type, name) => instrumentOffsetDb(type) - (OWN_STEP[name] ?? 0)).map((line) => line.split(':')[0]);
  expect(refused).toEqual(Object.keys(OWN_STEP));
});

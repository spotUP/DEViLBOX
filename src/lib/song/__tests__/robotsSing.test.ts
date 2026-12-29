// @vitest-environment node
/**
 * "Robots Sing" (tools/build-robots-sing.ts) sings: every note of every pattern is rendered through the synth's own
 * sound code and measured: pitch against the cell, the vowel held for the whole note, silence after the last key up,
 * and the level of each synth. Owner, 2026-12-28: "i still see no robots singing only talking".
 * The speech chips run their real worklet and wasm, Pink Trombone its real worklet, Sam and V2 Speech their own class on
 * an offline Web Audio context, DECtalk too with its real wasm, FormantSynth through Tone.Offline. The keys are sent as on one tracker row: key up
 * of the last note, then the key down. The table is printed; thoughts/spot/reports/robots-sing-2026-12-28.md keeps it.
 * The words patterns sing One Syllable a Note: the switch is on in every words instrument, the text has as many
 * syllables as the pattern has notes, every note sounds, and the words are as loud as the vowels.
 * The words of DECtalk are measured further: the pitch of every note, which vowel it is, and the sound around its key up.
 */
import { afterAll, beforeAll, expect, it, vi } from 'vitest';
// Stores listen on window when they load; in node the real Web Audio makes the global object the window.
// Tone looks for the Web Audio classes when it loads, so the real ones are there before any import
await vi.hoisted(async () => {
  (await import('@/test/audio/realWebAudio')).installRealWebAudio();
  (globalThis as unknown as { addEventListener?: unknown }).addEventListener ??= () => {};
});
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { realDelay } from '@/test/audio/realWebAudio';
import { DectalkWorker, dectalkSays } from '@/test/audio/dectalkWorker';
import { decompressProject } from '@/lib/projectCompression';
import { ROOT, inlineWorkletImports, startWorklet, stereoOutputs } from '@/engine/__tests__/workletHarness';
import * as ronan from '@/engine/v2/__tests__/ronanRig';
import { textSyllables } from '@/engine/speech/sungSyllables';
import { BPM, FILE, MELODY, SINGERS, VOWELS, buildSong } from '../../../../tools/build-robots-sing';

const RATE = 48000, ROW = 15 / BPM, TAIL = 1.4;
const g = globalThis as unknown as { __workletClock: number; __context?: unknown; currentTime?: number; sampleRate?: number; OfflineAudioContext: new (c: number, n: number, r: number) => Offline };
interface Offline { currentTime: number; destination: unknown; suspend(t: number): Promise<void>; resume(): Promise<void>; startRendering(): Promise<{ getChannelData(c: number): Float32Array }> }
vi.mock('@/utils/audio-context', async (original) => ({
  ...(await original<Record<string, unknown>>()),
  // The offline context while Sam renders; else the clock of the chip worklets
  getDevilboxAudioContext: () => (globalThis as unknown as { __context?: unknown }).__context ?? {
    get currentTime() { return (globalThis as unknown as { __workletClock: number }).__workletClock; },
    createGain: () => ({ connect: () => {}, gain: { value: 1 } }),
  },
}));

type Instrument = { id: number; name: string; synthType: string; volume: number } & Record<string, unknown>;
interface Key { at: number; until: number; midi: number; instrument: Instrument }
interface Part { name: string; singer: string; words: boolean; keys: Key[]; end: number }
const saved = JSON.parse(decompressProject(new Uint8Array(readFileSync(FILE)).buffer as ArrayBuffer)) as ReturnType<typeof buildSong>;
const instruments = saved.instruments as unknown as Instrument[];
/** The sung channel of every pattern as keys in seconds. */
const PARTS: Part[] = saved.patterns.map((pattern) => {
  const singer = SINGERS.find((s) => pattern.name.startsWith(`${s.name} `))!;
  const channel = (pattern.channels as Array<{ name: string; rows: Array<{ note: number; instrument: number }> }>).find((c) => c.name === singer.name)!;
  const keys: Key[] = [];
  let end = 0;
  channel.rows.forEach((cell, row) => {
    if (!cell.note) return;
    // A key lasts to its note off, or to the next note
    const last = keys[keys.length - 1];
    if (last && !last.until) last.until = row * ROW;
    if (cell.note === 97) end = row * ROW;
    else keys.push({ at: row * ROW, until: 0, midi: cell.note + 11, instrument: instruments.find((i) => i.id === cell.instrument)! });
  });
  return { name: pattern.name, singer: singer.name, words: pattern.name.endsWith('words'), keys, end };
});

let mods: {
  Tone: typeof import('tone');
  createFormantSynth: typeof import('@engine/factories/CommunitySynthFactory')['createFormantSynth'];
  getNormalizedVolume: typeof import('@engine/factories/volumeNormalization')['getNormalizedVolume'];
  applyChipParameters: typeof import('@engine/registry/sdk/mame')['applyChipParameters'];
  chips: Record<string, new () => { triggerAttack(n: number, t: number, v: number): void; releaseNote(n: number, t: number): void }>;
  SAMSynth: typeof import('@engine/sam/SAMSynth')['SAMSynth'];
  V2SpeechSynth: typeof import('@engine/v2/V2SpeechSynth')['V2SpeechSynth'];
  V2RonanSynth: typeof import('@engine/v2/V2RonanSynth')['V2RonanSynth'];
  DECtalkSynth: typeof import('@engine/dectalk/DECtalkSynth')['DECtalkSynth'];
  PinkTromboneSynth: typeof import('@engine/pinktrombone/PinkTromboneSynth')['PinkTromboneSynth'];
  PINK_TROMBONE_PRESETS: typeof import('@engine/pinktrombone/PinkTromboneSynth')['PINK_TROMBONE_PRESETS'];
};
beforeAll(async () => {
  const { MAMEBaseSynth } = await import('@engine/mame/MAMEBaseSynth');
  vi.spyOn(MAMEBaseSynth.prototype as unknown as { initSynth(): void }, 'initSynth').mockImplementation(() => {});
  mods = {
    Tone: await import('tone'),
    ...(await import('@engine/factories/CommunitySynthFactory')),
    ...(await import('@engine/factories/volumeNormalization')),
    ...(await import('@engine/registry/sdk/mame')),
    ...(await import('@engine/registry/sdk/misc')), // the offsets of Sam and V2 Speech: without it they count as 0 dB
    chips: {
      Votrax: (await import('@engine/votrax/VotraxSynth')).VotraxSynth, MEA8000: (await import('@engine/mea8000/MEA8000Synth')).MEA8000Synth,
      SP0250: (await import('@engine/sp0250/SP0250Synth')).SP0250Synth, TMS5220: (await import('@engine/tms5220/TMS5220Synth')).TMS5220Synth,
    } as never,
    ...(await import('@engine/sam/SAMSynth')),
    ...(await import('@engine/v2/V2SpeechSynth')),
    ...(await import('@engine/v2/V2RonanSynth')),
    ...(await import('@engine/dectalk/DECtalkSynth')),
    ...(await import('@engine/pinktrombone/PinkTromboneSynth')),
  };
}, 60000);

const rms = (s: Float32Array) => Math.sqrt(s.reduce((sum, v) => sum + v * v, 0) / Math.max(1, s.length));
const dB = (v: number) => 20 * Math.log10(Math.max(v, 1e-9));
const WINDOW = 5000, LONGEST = 800;
/** Hz by autocorrelation in the most periodic tenth of a second, 0 for silence: the reader of speechChipsSing.test.ts. */
function pitch(sound: Float32Array, wanted: number): number {
  let clearest = 0, hz = 0;
  const from0 = Math.floor(RATE / wanted / 1.68), to = Math.min(LONGEST, Math.ceil(RATE / wanted * 1.68));
  for (let from = 0; from + WINDOW <= sound.length; from += 1200) {
    const raw = sound.subarray(from, from + WINDOW);
    const mean = raw.reduce((sum, v) => sum + v, 0) / WINDOW;
    const s = raw.map((v) => v - mean);
    if (rms(s) < 1e-4) continue;
    const match = (lag: number) => {
      let both = 0, a = 0, b = 0;
      for (let i = 0; i < WINDOW - LONGEST; i++) { both += s[i] * s[i + lag]; a += s[i] ** 2; b += s[i + lag] ** 2; }
      return both / Math.sqrt(a * b || 1);
    };
    let best = 0, at = 0;
    for (let lag = from0; lag <= to; lag++) { const m = match(lag); if (m > best) { best = m; at = lag; } }
    if (best <= clearest) continue;
    clearest = best;
    hz = RATE / at * (match(Math.round(at / 2)) > best * 0.98 ? 2 : 1);
  }
  return hz;
}

/** The key ups and downs of a part in the order a tracker sends them. */
function steps(part: Part) {
  const out: Array<{ at: number; up?: Key; down?: Key }> = [];
  for (const key of part.keys) {
    const last = out[out.length - 1];
    if (last && last.at === key.at) last.down = key; else out.push({ at: key.at, down: key });
    out.push({ at: key.until, up: key });
  }
  return out;
}
const frames = (part: Part) => Math.ceil((part.end + TAIL) * RATE / 128) * 128;

async function renderChip(part: Part): Promise<Float32Array> {
  const instrument = part.keys[0].instrument, chip = instrument.synthType.replace('MAME', '');
  vi.useFakeTimers();
  try {
    g.__workletClock = 0;
    const { proc, send } = await startWorklet('mame', chip, (js) => js.replaceAll('import.meta.url', '"file:///chip.js"'), chip, true);
    const synth = Object.assign(new mods.chips[chip](), { _isReady: true, workletNode: { port: { postMessage: (m: unknown) => { void send(m); } } } });
    mods.applyChipParameters(synth as never, instrument as never);
    const sound = new Float32Array(frames(part)), todo = steps(part);
    for (let i = 0; i < sound.length; i += 128) {
      while (todo.length && todo[0].at <= i / RATE + 1e-6) {
        const step = todo.shift()!;
        if (step.up) synth.releaseNote(step.up.midi, g.__workletClock);
        if (step.down) synth.triggerAttack(step.down.midi, g.__workletClock, 1);
      }
      vi.advanceTimersByTime(128 / 48);
      await null; await null;
      const out = stereoOutputs(1);
      proc.process([], out);
      sound.set(out[0][0], i);
      g.__workletClock += 128 / RATE;
    }
    return sound;
  } finally { vi.useRealTimers(); }
}

/** Sam and V2 Speech play a rendered buffer through a buffer source: the offline context stops at every key. */
async function renderSam(part: Part): Promise<Float32Array> {
  const context = new g.OfflineAudioContext(1, frames(part), RATE);
  g.__context = context;
  try {
    const instrument = part.keys[0].instrument;
    const synth = instrument.synthType === 'Sam' ? new mods.SAMSynth(instrument.sam as never) : new mods.V2SpeechSynth(instrument.v2Speech as never);
    (synth.output as unknown as { connect(d: unknown): void }).connect(context.destination);
    for (let i = 0; i < 200 && part.words && !(synth as unknown as { _buffer: unknown })._buffer; i++) await realDelay(25);
    for (const step of steps(part)) {
      const act = () => {
        if (step.up) synth.releaseNote(step.up.midi, context.currentTime);
        if (step.down) synth.triggerAttack(step.down.midi, context.currentTime, 1);
      };
      if (step.at === 0) act(); else void context.suspend(step.at).then(() => { act(); return context.resume(); });
    }
    return (await context.startRendering()).getChannelData(0).slice();
  } finally { g.__context = undefined; }
}

/** DECtalk sings on an offline context. Each key is handed over 0.1 s before it sounds, as the tracker does. */
async function renderDectalk(part: Part): Promise<Float32Array> {
  const AHEAD = 0.1;
  const context = new g.OfflineAudioContext(1, frames(part), RATE);
  g.__context = context;
  vi.stubGlobal('Worker', DectalkWorker);
  try {
    const synth = new mods.DECtalkSynth(part.keys[0].instrument.dectalk as never);
    (synth.output as unknown as { connect(d: unknown): void }).connect(context.destination);
    await synth.ready();
    const rendered = () => (synth as unknown as { _singer: { settled(): Promise<void> } })._singer.settled();
    const act = async (step: ReturnType<typeof steps>[number]) => {
      if (step.up) synth.releaseNote(step.up.midi, step.at);
      if (step.down) synth.triggerAttack(step.down.midi, step.at, 1);
      await rendered();
    };
    const [first, ...later] = steps(part);
    await act(first);
    for (const step of later) void context.suspend(step.at - AHEAD).then(async () => { await act(step); return context.resume(); });
    return (await context.startRendering()).getChannelData(0).slice();
  } finally { g.__context = undefined; vi.unstubAllGlobals(); }
}

interface Proc { port: { postMessage(m: unknown): void; onmessage(e: { data: unknown }): void }; process(i: unknown[], o: Float32Array[][], p: object): boolean }
/** One worklet for each vowel instrument, summed. */
async function renderThroat(part: Part): Promise<Float32Array> {
  let seed = 1, frame = 0;
  const random = vi.spyOn(Math, 'random').mockImplementation(() => (seed = seed * 48271 % 2147483647) / 2147483647);
  const now = vi.spyOn(Date, 'now').mockReturnValue(1); // the pitch drift is seeded from the clock
  Object.defineProperty(g, 'currentTime', { get: () => frame / RATE, configurable: true });
  g.sampleRate = RATE;
  try {
    let Processor!: new () => Proc;
    new Function('AudioWorkletProcessor', 'registerProcessor', inlineWorkletImports(readFileSync(resolve(ROOT, 'public/pinktrombone/PinkTrombone.worklet.js'), 'utf8'), 'pinktrombone'))(
      class { port = { postMessage: () => {}, onmessage: null }; }, (_n: string, cls: typeof Processor) => { Processor = cls; });
    const sound = new Float32Array(frames(part));
    for (const instrument of new Set(part.keys.map((k) => k.instrument))) {
      const proc = new Processor();
      const synth = Object.assign(Object.create(mods.PinkTromboneSynth.prototype), {
        start: { isDone: true }, _workletNode: { port: { postMessage: (data: unknown) => { void proc.port.onmessage({ data }); } } }, _config: instrument.pinkTrombone,
      }) as { _applyAllParams(): void } & Pick<InstanceType<typeof mods.PinkTromboneSynth>, 'triggerAttack' | 'releaseNote'>;
      synth._applyAllParams();
      const todo = steps(part), block = new Float32Array(128);
      for (frame = 0; frame < sound.length; frame += 128) {
        while (todo.length && todo[0].at <= frame / RATE + 1e-6) {
          const step = todo.shift()!;
          if (step.up?.instrument === instrument) synth.releaseNote(step.up.midi, frame / RATE);
          if (step.down?.instrument === instrument) synth.triggerAttack(step.down.midi, frame / RATE, 1);
        }
        block.fill(0);
        proc.process([], [[block, new Float32Array(128)]], {});
        for (let i = 0; i < 128; i++) sound[frame + i] += block[i];
      }
    }
    return sound;
  } finally { random.mockRestore(); now.mockRestore(); delete g.currentTime; delete g.sampleRate; }
}

/** V2 Speech on its Ronan engine: the rig of robotsSingSameWords.test.ts. */
async function renderRonan(part: Part): Promise<Float32Array> {
  const node = (globalThis as Record<string, unknown>).AudioWorkletNode;
  g.__context = ronan.context;
  ronan.installRig();
  try {
    const synth = new mods.V2RonanSynth(part.keys[0].instrument.v2Speech as never);
    await synth.ready();
    const sound = new Float32Array(frames(part));
    let at = 0;
    const until = async (seconds: number) => {
      const blocks = Math.round((seconds * RATE - at) / 128);
      const piece = await ronan.render(blocks * 128 / RATE);
      sound.set(piece.subarray(0, sound.length - at), at);
      at += piece.length;
    };
    for (const step of steps(part)) {
      await until(step.at);
      if (step.up) synth.releaseNote(step.up.midi, ronan.now());
      if (step.down) synth.triggerAttack(step.down.midi, ronan.now(), 1);
    }
    await until(sound.length / RATE);
    return sound;
  } finally {
    g.__context = undefined;
    delete g.currentTime; delete g.sampleRate;
    (globalThis as Record<string, unknown>).AudioWorkletNode = node;
  }
}

async function renderFormant(part: Part): Promise<Float32Array> {
  const { Tone } = mods;
  const buffer = await Tone.Offline(() => {
    const synths = new Map<Instrument, { connect(d: unknown): void; triggerAttack(n: string, t: number, v: number): void; triggerRelease(n: string, t: number): void }>();
    for (const step of steps(part)) {
      const name = (key: Key) => Tone.Frequency(key.midi, 'midi').toNote();
      if (step.up) synths.get(step.up.instrument)!.triggerRelease(name(step.up), 0.02 + step.at);
      if (!step.down) continue;
      if (!synths.has(step.down.instrument)) {
        const synth = mods.createFormantSynth(step.down.instrument as never) as never as ReturnType<typeof synths.get> & object;
        synth.connect(Tone.getDestination());
        synths.set(step.down.instrument, synth);
      }
      synths.get(step.down.instrument)!.triggerAttack(name(step.down), 0.02 + step.at, 1);
    }
  }, frames(part) / RATE, 1, RATE);
  return buffer.getChannelData(0).slice(Math.round(0.02 * RATE));
}

const table: string[] = ['| pattern | note | cell Hz | measured Hz | cents | sound in the note | lowest 50 ms against the middle one |', '|---|---|---|---|---|---|---|'];
const totals: string[] = ['| pattern | level, dB RMS with the volume | volume | worst cents | notes held | 0.7 to 1.3 s after the key up |', '|---|---|---|---|---|---|'];
const levels = new Map<string, number>();
const dectalk = new Map<string, Float32Array>();
afterAll(() => { console.log(`\n${totals.join('\n')}\n\n${table.join('\n')}\n`); });

it('is the song the builder makes, with a vowel on every note and no two neighbours alike', () => {
  // The version is the build number of the checkout that wrote the file.
  expect({ ...JSON.parse(JSON.stringify(buildSong())), version: saved.version }).toEqual(saved);
  expect(PARTS.map((p) => p.name)).toEqual(SINGERS.flatMap((s) => [`${s.name} vowels`, ...(s.words ? [`${s.name} words`] : [])]));
  for (const part of PARTS) expect(part.keys.length, part.name).toBe(MELODY.length);
  expect(VOWELS.length).toBe(MELODY.length);
  expect(MELODY.some(([, rows]) => rows * ROW >= 2)).toBe(true);
});

it('every words instrument sings one syllable a note, and its text has a syllable for every note and none over', () => {
  const words = PARTS.filter((p) => p.words);
  expect(words.length).toBe(SINGERS.filter((s) => s.words).length);
  for (const part of words) {
    const used = new Set(part.keys.map((k) => k.instrument));
    expect(used.size, part.name).toBe(1);
    const [instrument] = used;
    const chip = instrument.parameters as { sing_mode?: number; syllable_mode?: number; speechText?: string } | undefined;
    const sam = instrument.sam as { singmode?: boolean; syllableMode?: boolean; text?: string } | undefined;
    const paul = instrument.dectalk as { singMode?: boolean; syllableMode?: boolean; text?: string } | undefined;
    const v2 = instrument.v2Speech as { singMode?: boolean; engine?: string; text?: string } | undefined;
    // V2 Speech has no switch: its Ronan engine always sings syllables, the engine of before does not
    const on = chip ? chip.sing_mode === 1 && chip.syllable_mode === 1 : sam ? sam.singmode === true && sam.syllableMode === true : paul ? paul.singMode === true && paul.syllableMode === true : v2?.singMode === true && v2.engine === 'ronan';
    expect(on, `${instrument.name}: One Syllable a Note is on`).toBe(true);
    const syllables = textSyllables((chip?.speechText ?? sam?.text ?? paul?.text ?? v2?.text)!);
    expect(syllables.reduce((sum, s) => sum + 1 + s.holds, 0), `${instrument.name}: syllables against notes`).toBe(part.keys.length);
    // The closing consonants have a row of their own
    for (const [n, key] of part.keys.entries()) expect(key.until, `${part.name} note ${n + 1} ends before the next`).toBeLessThan(part.keys[n + 1]?.at ?? Infinity);
  }
});

it('the mouths of the Pink Trombone vowels are the presets of the synth', () => {
  for (const i of instruments.filter((x) => x.synthType === 'PinkTrombone')) {
    const mouth = i.pinkTrombone as Record<string, unknown>;
    expect(mouth, i.name).toMatchObject(mods.PINK_TROMBONE_PRESETS[mouth.preset as string]);
  }
});

it.each(PARTS.map((p) => [p.name, p] as const))('%s: in tune, held, then silent', async (_name, part) => {
  const type = part.keys[0].instrument.synthType;
  const ronanEngine = (part.keys[0].instrument.v2Speech as { engine?: string } | undefined)?.engine === 'ronan';
  const sound = type.startsWith('MAME') ? await renderChip(part) : type === 'PinkTrombone' ? await renderThroat(part) : type === 'FormantSynth' ? await renderFormant(part) : type === 'DECtalk' ? await renderDectalk(part) : ronanEngine ? await renderRonan(part) : await renderSam(part);
  // FormantSynth sets its own level from the instrument; the others get theirs from the engine
  const level = dB(rms(sound.subarray(0, Math.round(part.end * RATE)))) + (type === 'FormantSynth' ? 0 : mods.getNormalizedVolume(type, part.keys[0].instrument.volume));
  levels.set(part.name, level);
  if (type === 'DECtalk') dectalk.set(part.name, sound);
  let worst = 0, held = 0;
  part.keys.forEach((key, n) => {
    const from = Math.round(key.at * RATE), to = Math.round(key.until * RATE);
    // The Speak & Spell chip sings above G-3 an octave down
    const wanted = 440 * 2 ** (((type === 'MAMETMS5220' && key.midi > 55 ? key.midi - 12 : key.midi) - 69) / 12);
    const hz = pitch(sound.subarray(from + Math.round(0.12 * RATE), to), wanted), cents = hz ? 1200 * Math.log2(hz / wanted) : NaN;
    const chunks: number[] = [];
    for (let i = from + 2400; i + 2400 <= to; i += 2400) chunks.push(rms(sound.subarray(i, i + 2400)));
    const middle = [...chunks].sort((a, b) => a - b)[chunks.length >> 1], lowest = Math.min(...chunks);
    const sounding = chunks.filter((c) => c > middle * 0.1 && c > 1e-4).length / chunks.length;
    table.push(`| ${part.name} | ${n + 1} ${key.instrument.name.split(' ').pop()} | ${wanted.toFixed(1)} | ${hz.toFixed(1)} | ${cents.toFixed(0)} | ${Math.round(sounding * 100)} % | ${dB(lowest / (middle || 1e-9)).toFixed(1)} dB |`);
    if (!(Math.abs(cents) <= Math.abs(worst))) worst = cents;
    if (lowest > middle * 0.5 && middle > 1e-4) held++;
    // A syllable for every note: the short notes of the words are too short for the pitch reader, the sister song's test reads them
    if (part.words) expect.soft(rms(sound.subarray(from, to)), `${part.name} note ${n + 1} sounds`).toBeGreaterThan(rms(sound.subarray(0, Math.round(part.end * RATE))) * 0.1);
    if (!part.words) {
      // Pink Trombone lets its pitch drift by design, measured up to 53 cents
      expect.soft(Math.abs(cents), `${part.name} note ${n + 1}: ${hz.toFixed(1)} Hz for ${wanted.toFixed(1)}`).toBeLessThan(type === 'PinkTrombone' ? 60 : 40);
      expect.soft(lowest, `${part.name} note ${n + 1} is held to its end`).toBeGreaterThan(middle * 0.5);
    }
  });
  const after = dB(rms(sound.subarray(Math.round((part.end + 0.7) * RATE), Math.round((part.end + 1.3) * RATE))) / rms(sound.subarray(0, Math.round(part.end * RATE))));
  totals.push(`| ${part.name} | ${level.toFixed(1)} | ${part.keys[0].instrument.volume} | ${worst.toFixed(0)} | ${held} of ${part.keys.length} | ${after.toFixed(0)} dB |`);
  expect.soft(after, `${part.name}: silent after the last key up`).toBeLessThan(-40);
}, 240000);

/** Power around each harmonic of `hz` up to 4 kHz in dB, without their mean: the mouth shape, whatever the loudness. */
function mouth(sound: Float32Array, rate: number, hz: number): number[] {
  // Every fourth sample is enough at 48 kHz
  const step = Math.max(1, Math.round(rate / 12000)), size = Math.floor(Math.min(sound.length, 0.3 * rate) / step), slow = rate / step;
  const wave = Array.from({ length: size }, (_, i) => average(sound.subarray(i * step, (i + 1) * step)) * (0.5 - 0.5 * Math.cos(2 * Math.PI * i / size)));
  const power = Array.from({ length: Math.ceil(4000 * size / slow) }, (_, bin) => {
    let re = 0, im = 0;
    wave.forEach((v, i) => { const angle = 2 * Math.PI * bin * i / size; re += v * Math.cos(angle); im += v * Math.sin(angle); });
    return re * re + im * im;
  });
  const out: number[] = [];
  for (let k = 1; (k + 0.5) * hz < 4000; k++) {
    out.push(10 * Math.log10(power.slice(Math.round((k - 0.5) * hz * size / slow), Math.round((k + 0.5) * hz * size / slow)).reduce((sum, v) => sum + v, 1e-12)));
  }
  const mean = out.reduce((sum, v) => sum + v, 0) / out.length;
  return out.map((v) => v - mean);
}
const average = (s: Float32Array) => s.reduce((sum, v) => sum + v, 0) / s.length;
/** Hz over the whole of a sound, vibrato averaged out: the reader above picks the clearest tenth of a second. */
function meanPitch(sound: Float32Array, wanted: number, rate = RATE): number {
  const from = Math.floor(rate / wanted / 1.3), to = Math.ceil(rate / wanted * 1.3), size = sound.length - to;
  const match = (lag: number) => { let both = 0; for (let i = 0; i < size; i++) both += sound[i] * sound[i + lag]; return both; };
  let best = -Infinity, at = 0;
  for (let lag = from; lag <= to; lag++) { const m = match(lag); if (m > best) { best = m; at = lag; } }
  return rate / at;
}

/**
 * DECtalk's own names of the ten vowels of DAI-SY DAI-SY GIVE ME YOUR AN-SWER DO, the open part where one moves.
 * YOUR is a sixteenth: the mouth is still on its way from Y to the O (ow) and measures as uh.
 */
const SUNG_VOWELS = ['eh', 'iy', 'eh', 'iy', 'ih', 'iy', 'uh', 'ae', 'rr', 'uw'];
const EVERY_VOWEL = ['iy', 'ih', 'eh', 'ae', 'aa', 'ah', 'ao', 'ow', 'uh', 'uw', 'rr'];
it('DECtalk sings the words: every note its own syllable, in tune, to the key up and no further', async () => {
  const part = PARTS.find((p) => p.name === 'DECtalk words')!;
  const sound = dectalk.get(part.name) ?? await renderDectalk(part);
  const report = ['| note | cell Hz | mean Hz | cents | vowel | starts after, ms | last 30 ms of the key against the middle | 40 dB down after the key up, ms |', '|---|---|---|---|---|---|---|---|'];
  for (const [n, key] of part.keys.entries()) {
    const cut = (from: number, to: number) => sound.subarray(Math.round(from * RATE), Math.round(to * RATE));
    const wanted = 440 * 2 ** ((key.midi - 69) / 12);
    // The held part of the vowel; of a sixteenth, 0.167 s, its last 0.075 s
    const vowel = cut(Math.min(key.at + 0.16, key.until - 0.075), key.until);
    const hz = meanPitch(vowel, wanted), cents = 1200 * Math.log2(hz / wanted);
    const level = rms(vowel);
    const sung = mouth(vowel, RATE, hz);
    const distances = await Promise.all(EVERY_VOWEL.map(async (name) => {
      const reference = (await dectalkSays(`[:phoneme on][${name}<800,${key.midi - 35}>]`)).subarray(3000, 7000);
      const shape = mouth(reference, 11025, meanPitch(reference, wanted, 11025));
      return shape.slice(0, sung.length).reduce((sum, v, i) => sum + (v - sung[i]) ** 2, 0);
    }));
    const heard = EVERY_VOWEL[distances.indexOf(Math.min(...distances))];
    const quiet = (from: number, below: number) => { let t = from; while (rms(cut(t, t + 0.005)) > level * below) t += 0.005; return t; };
    let start = key.at;
    while (rms(cut(start, start + 0.005)) < level * 0.03) start += 0.005;
    const starts = (start - key.at) * 1000, end = dB(rms(cut(key.until - 0.03, key.until)) / level);
    const ends = (quiet(key.until, 0.01) - key.until) * 1000;
    report.push(`| ${n + 1} | ${wanted.toFixed(1)} | ${hz.toFixed(1)} | ${cents.toFixed(0)} | ${heard} | ${starts.toFixed(0)} | ${end.toFixed(1)} dB | ${ends.toFixed(0)} |`);
    expect.soft(Math.abs(cents), `note ${n + 1}: ${hz.toFixed(1)} Hz for ${wanted.toFixed(1)}`).toBeLessThan(25);
    expect.soft(heard, `note ${n + 1}: the vowel`).toBe(SUNG_VOWELS[n]);
    expect.soft(starts, `note ${n + 1} starts with its key`).toBeLessThan(30);
    expect.soft(end, `note ${n + 1} is held to its key up`).toBeGreaterThan(-6);
    // The gap in the pattern is one row, 167 ms
    expect.soft(ends, `note ${n + 1} ends with its key`).toBeLessThan(ROW * 1000 + 1);
  }
  console.log(`\n${report.join('\n')}\n`);
}, 120000);

it('the synths are as loud as each other, words and vowels: within 2 dB', () => {
  const heard = [...levels.values()];
  expect(heard.length).toBe(PARTS.length);
  expect(Math.max(...heard) - Math.min(...heard)).toBeLessThan(2);
});

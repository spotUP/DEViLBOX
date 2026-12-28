// @vitest-environment node
/**
 * "Robots Sing The Same Words": every speech synth sings the same typed words, one syllable a note. Each voice is
 * rendered through its own sound code and measured: the syllable starts with its note, the vowel lasts to the key up,
 * the pitch is the note's, no jump in the wave at a key, silence at the end, and the voices are equally loud.
 * With WAV_DIR set each measured voice is written there as a WAV file; a file that is there already is kept.
 */
import { afterAll, beforeAll, expect, it, vi } from 'vitest';
// The real Web Audio stands before any import: see robotsSing.test.ts
await vi.hoisted(async () => {
  (await import('@/test/audio/realWebAudio')).installRealWebAudio();
  (globalThis as unknown as { addEventListener?: unknown }).addEventListener ??= () => {};
});
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { realDelay } from '@/test/audio/realWebAudio';
import { decompressProject } from '@/lib/projectCompression';
import { ROOT, inlineWorkletImports, startWorklet, stereoOutputs } from '@/engine/__tests__/workletHarness';
import * as ronan from '@/engine/v2/__tests__/ronanRig';
import { BPM, MELODY } from '../../../../tools/build-robots-sing';
import { FILE, VOICES, buildSong } from '../../../../tools/build-robots-sing-same-words';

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
interface Part { name: string; keys: Key[]; end: number }
const saved = JSON.parse(decompressProject(new Uint8Array(readFileSync(FILE)).buffer as ArrayBuffer)) as ReturnType<typeof buildSong>;
const instruments = saved.instruments as unknown as Instrument[];
/** The sung channel of every pattern as keys in seconds. */
const PARTS: Part[] = saved.patterns.map((pattern, n) => {
  const keys: Key[] = [];
  pattern.channels[n].rows.forEach((cell, row) => {
    if (cell.note === 97) keys[keys.length - 1].until = row * ROW;
    else if (cell.note) keys.push({ at: row * ROW, until: 0, midi: cell.note + 11, instrument: instruments.find((i) => i.id === cell.instrument)! });
  });
  return { name: pattern.name, keys, end: keys[keys.length - 1].until };
});

let mods: {
  getNormalizedVolume: typeof import('@engine/factories/volumeNormalization')['getNormalizedVolume'];
  applyChipParameters: typeof import('@engine/registry/sdk/mame')['applyChipParameters'];
  chips: Record<string, new () => { triggerAttack(n: number, t: number, v: number): void; releaseNote(n: number, t: number): void }>;
  SAMSynth: typeof import('@engine/sam/SAMSynth')['SAMSynth'];
  V2SpeechSynth: typeof import('@engine/v2/V2SpeechSynth')['V2SpeechSynth'];
  V2RonanSynth: typeof import('@engine/v2/V2RonanSynth')['V2RonanSynth'];
  PinkTromboneSynth: typeof import('@engine/pinktrombone/PinkTromboneSynth')['PinkTromboneSynth'];
};
beforeAll(async () => {
  const { MAMEBaseSynth } = await import('@engine/mame/MAMEBaseSynth');
  vi.spyOn(MAMEBaseSynth.prototype as unknown as { initSynth(): void }, 'initSynth').mockImplementation(() => {});
  mods = {
    ...(await import('@engine/factories/volumeNormalization')),
    ...(await import('@engine/registry/sdk/misc')), // the offsets of Sam and V2 Speech: without it they count as 0 dB
    ...(await import('@engine/registry/sdk/mame')),
    chips: {
      Votrax: (await import('@engine/votrax/VotraxSynth')).VotraxSynth, MEA8000: (await import('@engine/mea8000/MEA8000Synth')).MEA8000Synth,
      SP0250: (await import('@engine/sp0250/SP0250Synth')).SP0250Synth, TMS5220: (await import('@engine/tms5220/TMS5220Synth')).TMS5220Synth,
    } as never,
    ...(await import('@engine/sam/SAMSynth')),
    ...(await import('@engine/v2/V2SpeechSynth')),
    ...(await import('@engine/v2/V2RonanSynth')),
    ...(await import('@engine/pinktrombone/PinkTromboneSynth')),
  };
}, 60000);

const rms = (s: Float32Array) => Math.sqrt(s.reduce((sum, v) => sum + v * v, 0) / Math.max(1, s.length));
const dB = (v: number) => 20 * Math.log10(Math.max(v, 1e-9));
/** Every key down and key up in the order a tracker sends them. */
const steps = (part: Part) => part.keys.flatMap((key) => [
  { at: key.at, up: undefined as Key | undefined, down: key as Key | undefined }, { at: key.until, up: key, down: undefined },
]);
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
    for (let i = 0; i < 200 && !(synth as unknown as { _buffer: unknown })._buffer; i++) await realDelay(25);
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

function writeWav(file: string, sound: Float32Array): void {
  if (existsSync(file)) return;
  const peak = sound.reduce((most, v) => Math.max(most, Math.abs(v)), 0) || 1;
  const wav = Buffer.alloc(44 + sound.length * 2);
  wav.write('RIFF', 0); wav.writeUInt32LE(36 + sound.length * 2, 4); wav.write('WAVEfmt ', 8);
  wav.writeUInt32LE(16, 16); wav.writeUInt16LE(1, 20); wav.writeUInt16LE(1, 22); wav.writeUInt32LE(RATE, 24);
  wav.writeUInt32LE(RATE * 2, 28); wav.writeUInt16LE(2, 32); wav.writeUInt16LE(16, 34); wav.write('data', 36); wav.writeUInt32LE(sound.length * 2, 40);
  sound.forEach((v, i) => wav.writeInt16LE(Math.round(v / peak * 23000), 44 + i * 2));
  writeFileSync(file, wav);
}

const table: string[] = ['| voice | note | starts after | cents | lowest 50 ms of the held vowel | jump at key down | jump at key up |', '|---|---|---|---|---|---|---|'];
const totals: string[] = ['| voice | level, dB RMS with the volume | latest start | worst cents | notes held | worst jump | after the end |', '|---|---|---|---|---|---|---|'];
const levels: number[] = [];
afterAll(() => { console.log(`\n${totals.join('\n')}\n\n${table.join('\n')}\n`); });

it('is the song the builder makes, with ten notes for the ten syllables', () => {
  expect({ ...JSON.parse(JSON.stringify(buildSong())), version: saved.version }).toEqual(saved);
  for (const part of PARTS) expect(part.keys.length, part.name).toBe(MELODY.length);
  expect(PARTS.map((p) => p.name)).toEqual(VOICES.map((v) => v.name));
});

/** The pitches the chips can make lie this far apart; Pink Trombone drifts by design. */
const CENTS: Record<string, number> = { Votrax: 20, MEA8000: 20, SP0250: 20, TMS5220: 35, 'Pink Trombone': 60 };
/** The TMS5220 is silent for its first 25 ms frame: every note, the open vowel of AN included, has its first sample 26 to 29 ms after the key. */
const STARTS: Record<string, number> = { TMS5220: 0.035 };

it.each(PARTS.map((p) => [p.name, p] as const))('%s sings one syllable a note', async (name, part) => {
  const type = part.keys[0].instrument.synthType;
  const sound = type.startsWith('MAME') ? await renderChip(part) : type === 'PinkTrombone' ? await renderThroat(part) : type === 'V2Speech' ? await renderRonan(part) : await renderSam(part);
  const slice = (from: number, to: number) => sound.subarray(Math.max(0, Math.round(from * RATE)), Math.round(to * RATE));
  const level = dB(rms(slice(0, part.end))) + mods.getNormalizedVolume(type, part.keys[0].instrument.volume);
  levels.push(level);
  const bend = (piece: Float32Array) => { let most = 0; for (let i = 2; i < piece.length; i++) most = Math.max(most, Math.abs(piece[i] - 2 * piece[i - 1] + piece[i - 2])); return most; };
  let latest = 0, worst = 0, held = 0, jump = 0;
  part.keys.forEach((key, n) => {
    // The closing consonants of the last syllable may still sound: the start is where the level leaves theirs
    const middle = rms(slice(key.until - 0.2, key.until));
    const before = n ? rms(slice(key.at - 0.02, key.at)) : 0;
    let step = 0;
    const from = () => key.at + step * 0.005;
    while (step < 60 && rms(slice(from(), from() + 0.005)) < Math.max(before * 1.5, middle * 0.03)) step++;
    const start = step * 5 / 1000;
    const wanted = 440 * 2 ** ((key.midi - 69) / 12);
    const cents = ronan.cents(ronan.pitchOf(slice(key.until - 0.25, key.until), wanted), wanted);
    const chunks: number[] = [];
    for (let at = key.until - 0.05; at > key.at + 0.3; at -= 0.05) chunks.push(rms(slice(at, at + 0.05)));
    const lowest = Math.min(...chunks) / ([...chunks].sort((a, b) => a - b)[chunks.length >> 1] || 1e-9);
    const vowel = bend(slice(key.until - 0.2, key.until - 0.01));
    const down = bend(slice(key.at - 0.003, key.at + 0.003)) / vowel, up = bend(slice(key.until - 0.003, key.until + 0.006)) / vowel;
    table.push(`| ${name} | ${n + 1} | ${Math.round(start * 1000)} ms | ${cents.toFixed(0)} | ${dB(lowest).toFixed(1)} dB | ${down.toFixed(2)} | ${up.toFixed(2)} |`);
    latest = Math.max(latest, start);
    if (Math.abs(cents) > Math.abs(worst)) worst = cents;
    if (lowest > 0.5) held++;
    jump = Math.max(jump, down, up);
    expect.soft(start, `${name} note ${n + 1} starts`).toBeLessThanOrEqual(STARTS[name] ?? 0.03);
    expect.soft(Math.abs(cents), `${name} note ${n + 1} cents`).toBeLessThan(CENTS[name] ?? 10);
    expect.soft(lowest, `${name} note ${n + 1} is held to its key up`).toBeGreaterThan(0.5);
  });
  const after = dB(rms(slice(part.end + 0.7, part.end + 1.3)) / rms(slice(0, part.end)));
  totals.push(`| ${name} | ${level.toFixed(1)} | ${Math.round(latest * 1000)} ms | ${worst.toFixed(0)} | ${held} of ${part.keys.length} | ${jump.toFixed(2)} | ${after.toFixed(0)} dB |`);
  expect.soft(after, `${name}: silent after the last key up`).toBeLessThan(-40);
  if (process.env.WAV_DIR) writeWav(resolve(process.env.WAV_DIR, `${name}.wav`), sound);
}, 240000);

it('the voices are as loud as each other: within 2 dB', () => {
  expect(Math.max(...levels) - Math.min(...levels)).toBeLessThan(2);
});

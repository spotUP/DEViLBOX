// @vitest-environment node
/**
 * The tracker hands a note over up to a quarter of a second before it sounds. Owner on "Robots Sing", 2026-12-28:
 * "some glide between the notes, some hard cut". Every singing synth changes note at the time of the note, not at the
 * time of the call, and a Sam or V2 Speech knob turned under a held note leaves the note alone.
 * GLIDE_TABLE=1 also prints how each synth joins two notes and what its words do under one long note.
 */
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
// Tone looks for the Web Audio classes when it loads, so the real ones are there before any import
await vi.hoisted(async () => {
  (await import('@/test/audio/realWebAudio')).installRealWebAudio();
  (globalThis as unknown as { addEventListener?: unknown }).addEventListener ??= () => {};
});
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { realDelay } from '@/test/audio/realWebAudio';
import { ROOT, inlineWorkletImports, startWorklet, stereoOutputs } from '@/engine/__tests__/workletHarness';

const RATE = 48000;
interface Offline { currentTime: number; destination: unknown; suspend(t: number): Promise<void>; resume(): Promise<void>; startRendering(): Promise<{ getChannelData(c: number): Float32Array }> }
const g = globalThis as unknown as { __workletClock: number; __context?: unknown; currentTime?: number; sampleRate?: number; OfflineAudioContext: new (c: number, n: number, r: number) => Offline };
vi.mock('@/utils/audio-context', async (original) => ({
  ...(await original<Record<string, unknown>>()),
  getDevilboxAudioContext: () => (globalThis as unknown as { __context?: unknown }).__context ?? {
    get currentTime() { return (globalThis as unknown as { __workletClock: number }).__workletClock; },
    createGain: () => ({ connect: () => {}, gain: { value: 1 } }),
  },
}));

interface Voice { triggerAttack(note: number, time: number, velocity: number): void; releaseNote(note: number, time: number): void; applyConfig?(c: object): void }
/** At `call` seconds `act` runs. Notes carry their own time. */
type Script = Array<{ call: number; act: (voice: Voice) => void }>;
type Mode = 'vowels' | 'words';

const DAISY = 'DAISY DAISY GIVE ME YOUR ANSWER DO';
let load: {
  Tone: typeof import('tone');
  chips: Record<string, new () => object>;
  SAMSynth: typeof import('@engine/sam/SAMSynth')['SAMSynth'];
  V2SpeechSynth: typeof import('@engine/v2/V2SpeechSynth')['V2SpeechSynth'];
  PinkTromboneSynth: typeof import('@engine/pinktrombone/PinkTromboneSynth')['PinkTromboneSynth'];
  DEFAULT_PINK_TROMBONE: object;
  createFormantSynth: typeof import('@engine/factories/CommunitySynthFactory')['createFormantSynth'];
  applyChipParameters: typeof import('@engine/registry/sdk/mame')['applyChipParameters'];
};
beforeAll(async () => {
  const { MAMEBaseSynth } = await import('@engine/mame/MAMEBaseSynth');
  vi.spyOn(MAMEBaseSynth.prototype as unknown as { initSynth(): void }, 'initSynth').mockImplementation(() => {});
  load = {
    Tone: await import('tone'),
    chips: {
      Votrax: (await import('@engine/votrax/VotraxSynth')).VotraxSynth, MEA8000: (await import('@engine/mea8000/MEA8000Synth')).MEA8000Synth,
      SP0250: (await import('@engine/sp0250/SP0250Synth')).SP0250Synth, TMS5220: (await import('@engine/tms5220/TMS5220Synth')).TMS5220Synth,
      HC55516: (await import('@engine/hc55516/HC55516Synth')).HC55516Synth, S14001A: (await import('@engine/s14001a/S14001ASynth')).S14001ASynth,
      VLM5030: (await import('@engine/vlm5030/VLM5030Synth')).VLM5030Synth,
    },
    ...(await import('@engine/sam/SAMSynth')), ...(await import('@engine/v2/V2SpeechSynth')),
    ...(await import('@engine/pinktrombone/PinkTromboneSynth')), ...(await import('@/types/instrument/defaults')),
    ...(await import('@engine/factories/CommunitySynthFactory')), ...(await import('@engine/registry/sdk/mame')),
  } as never;
}, 60000);

async function renderChip(chip: string, mode: Mode, text: string, script: Script, seconds: number): Promise<Float32Array> {
  vi.useFakeTimers();
  try {
    g.__workletClock = 0;
    const { proc, send } = await startWorklet('mame', chip, (js) => js.replaceAll('import.meta.url', '"file:///chip.js"'), chip, true);
    const synth = Object.assign(new load.chips[chip](), { _isReady: true, workletNode: { port: { postMessage: (m: unknown) => { void send(m); } } } });
    load.applyChipParameters(synth as never, { id: 1, name: 'x', type: 'synth', synthType: 'MAME' + chip, volume: 0, pan: 0, effects: [],
      parameters: mode === 'vowels' ? { vowelSequence: 'AA,AA' } : { speechText: text } } as never);
    const sound = new Float32Array(Math.ceil(seconds * RATE / 128) * 128), todo = [...script];
    for (let i = 0; i < sound.length; i += 128) {
      while (todo.length && todo[0].call <= i / RATE + 1e-6) todo.shift()!.act(synth as unknown as Voice);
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

/** The context stands still for 150 ms at every call, so a timer that forgets the time of its note runs out too early. */
async function renderSam(kind: 'Sam' | 'V2Speech', mode: Mode, text: string, script: Script, seconds: number): Promise<Float32Array> {
  const context = new g.OfflineAudioContext(1, Math.round(seconds * RATE), RATE);
  g.__context = context;
  try {
    const sequence = mode === 'vowels' ? { vowelSequence: ['AA', 'AA'], vowelLoopSingle: true } : {};
    // Pitch 52 is C-3 at C-3
    const synth = kind === 'Sam' ? new load.SAMSynth({ text, pitch: 52, speed: 72, mouth: 128, throat: 128, singmode: true, phonetic: false, ...sequence })
      : new load.V2SpeechSynth({ text, pitch: 26, speed: 36, formantShift: 64, singMode: true, ...sequence });
    await synth.ready();
    (synth.output as unknown as { connect(d: unknown): void }).connect(context.destination);
    for (const { call, act } of script) {
      if (call === 0) act(synth as unknown as Voice);
      else void context.suspend(call).then(async () => { act(synth as unknown as Voice); await realDelay(150); await context.resume(); });
    }
    return (await context.startRendering()).getChannelData(0).slice();
  } finally { g.__context = undefined; }
}

interface Proc { port: { onmessage(e: { data: unknown }): void }; process(i: unknown[], o: Float32Array[][], p: object): boolean }
async function renderThroat(script: Script, seconds: number): Promise<Float32Array> {
  let seed = 1, frame = 0;
  const random = vi.spyOn(Math, 'random').mockImplementation(() => (seed = seed * 48271 % 2147483647) / 2147483647);
  const now = vi.spyOn(Date, 'now').mockReturnValue(1); // the pitch drift is seeded from the clock
  Object.defineProperty(g, 'currentTime', { get: () => frame / RATE, configurable: true });
  g.sampleRate = RATE;
  try {
    let Processor!: new () => Proc;
    new Function('AudioWorkletProcessor', 'registerProcessor', inlineWorkletImports(readFileSync(resolve(ROOT, 'public/pinktrombone/PinkTrombone.worklet.js'), 'utf8'), 'pinktrombone'))(
      class { port = { postMessage: () => {}, onmessage: null }; }, (_n: string, cls: typeof Processor) => { Processor = cls; });
    const proc = new Processor();
    const synth = Object.assign(Object.create(load.PinkTromboneSynth.prototype), {
      start: { isDone: true }, _workletNode: { port: { postMessage: (data: unknown) => { void proc.port.onmessage({ data }); } } }, _config: load.DEFAULT_PINK_TROMBONE,
    }) as Voice & { _applyAllParams(): void };
    synth._applyAllParams();
    const sound = new Float32Array(Math.ceil(seconds * RATE / 128) * 128), todo = [...script];
    for (; frame < sound.length; frame += 128) {
      while (todo.length && todo[0].call <= frame / RATE + 1e-6) todo.shift()!.act(synth);
      proc.process([], [[sound.subarray(frame, frame + 128), new Float32Array(128)]], {});
    }
    return sound;
  } finally { random.mockRestore(); now.mockRestore(); delete g.currentTime; delete g.sampleRate; }
}

async function renderFormant(script: Script, seconds: number): Promise<Float32Array> {
  const { Tone } = load;
  const buffer = await Tone.Offline(() => {
    const synth = load.createFormantSynth({ id: 1, name: 'x', type: 'synth', synthType: 'FormantSynth', volume: -12, pan: 0, effects: [] } as never) as unknown as
      { connect(d: unknown): void; triggerAttack(n: string, t: number, v: number): void; triggerRelease(n: string, t: number): void };
    synth.connect(Tone.getDestination());
    const name = (n: number) => Tone.Frequency(n, 'midi').toNote();
    const voice: Voice = { triggerAttack: (n, t, v) => synth.triggerAttack(name(n), t, v), releaseNote: (n, t) => synth.triggerRelease(name(n), t) };
    for (const { act } of script) act(voice);
  }, seconds, 1, RATE);
  return buffer.getChannelData(0).slice();
}

const render = (synth: string, mode: Mode, script: Script, seconds: number, text = 'are you a robot '.repeat(4).trim()): Promise<Float32Array> =>
  synth === 'Sam' || synth === 'V2Speech' ? renderSam(synth, mode, text, script, seconds)
    : synth === 'Pink Trombone' ? renderThroat(script, seconds)
      : synth === 'FormantSynth' ? renderFormant(script, seconds) : renderChip(synth, mode, text, script, seconds);

const rms = (s: Float32Array) => Math.sqrt(s.reduce((sum, v) => sum + v * v, 0) / Math.max(1, s.length));
const part = (s: Float32Array, from: number, to: number) => s.subarray(Math.round(from * RATE), Math.round(to * RATE));
const LOW = 48, HIGH = 55, hzOf = (note: number) => 440 * 2 ** ((note - 69) / 12);
/**
 * Hz in one window by autocorrelation, from seven semitones under C-3 to an octave over it, and how periodic it is.
 * Two periods match as well as one, so the shortest lag that peaks within a tenth of the best is the period. The ends of
 * the range are no peaks: a slow wave matches itself at any short lag.
 */
function read(sound: Float32Array, length: number): { hz: number; clear: number } {
  const mean = sound.reduce((sum, v) => sum + v, 0) / sound.length, s = sound.map((v) => v - mean);
  if (rms(s) < 1e-4) return { hz: 0, clear: 0 };
  const match: number[] = [];
  for (let lag = 180; lag <= 550; lag++) {
    let both = 0, a = 0, b = 0;
    for (let i = 0; i < length; i++) { both += s[i] * s[i + lag]; a += s[i] ** 2; b += s[i + lag] ** 2; }
    match.push(both / Math.sqrt(a * b || 1));
  }
  const isPeak = (m: number, i: number) => i > 0 && i < match.length - 1 && m > match[i - 1] && m >= match[i + 1];
  const best = Math.max(0, ...match.filter(isPeak));
  const at = match.findIndex((m, i) => isPeak(m, i) && m >= best * 0.9);
  return at < 0 ? { hz: 0, clear: 0 } : { hz: RATE / (180 + at), clear: match[at] };
}
/** The clearest pitch between two times: words have consonants, those have none. */
function pitchIn(sound: Float32Array, from: number, to: number): number {
  let best = { hz: 0, clear: 0 };
  for (let t = from; t + 0.06 <= to; t += 0.01) { const r = read(part(sound, t, t + 0.06), 2300); if (r.clear > best.clear) best = r; }
  return best.hz;
}
const cents = (hz: number, note: number) => 1200 * Math.log2(hz / hzOf(note));

it('reads the pitch of a voice, and an octave under it as an octave under it', () => {
  // A pulse train through one ringing resonance, like a sung vowel
  const sung = (hz: number) => {
    const s = new Float32Array(2880);
    for (let i = 0; i < s.length; i++) { const t = (i % (RATE / hz)) / RATE; s[i] = Math.exp(-t * 300) * Math.sin(2 * Math.PI * 700 * t); }
    return s;
  };
  for (const note of [HIGH - 12, LOW, HIGH]) expect(Math.abs(cents(read(sung(hzOf(note)), 2300).hz, note))).toBeLessThan(10);
});

const CHIPS = ['Votrax', 'MEA8000', 'SP0250', 'TMS5220', 'HC55516', 'S14001A', 'VLM5030'];
const CASES = [
  ...['Sam', 'V2Speech', ...CHIPS].flatMap((s) => [[s, 'vowels'], [s, 'words']] as Array<[string, Mode]>),
  ['Pink Trombone', 'vowels'], ['FormantSynth', 'vowels'],
] as Array<[string, Mode]>;
/** Two joined notes, the second and the last key up handed over 0.2 s early. */
const JOINED: Script = [
  { call: 0, act: (v) => v.triggerAttack(LOW, 0, 1) },
  { call: 0.5, act: (v) => { v.releaseNote(LOW, 0.7); v.triggerAttack(HIGH, 0.7, 1); } },
  { call: 1.2, act: (v) => v.releaseNote(HIGH, 1.4) },
];
const table: string[] = [];
afterAll(() => { if (process.env.GLIDE_TABLE) console.log(`\n${table.join('\n')}\n`); });

describe.each(CASES)('%s, %s', (synth, mode) => {
  it('changes note and ends at the time of the note, not at the time of the call', async () => {
    const sound = await render(synth, mode, JOINED, 2.4);
    const near = synth === 'Pink Trombone' ? 60 : 40; // it lets its pitch drift by design
    const before = pitchIn(sound, 0.53, 0.69), after = pitchIn(sound, 1.0, 1.38);
    if (process.env.GLIDE_TABLE) {
      // First moment after which every 35 ms window up to 0.3 s on reads the new note
      let there = 0.3;
      for (let t = 0.3; t >= -0.25; t -= 0.005) {
        const r = read(part(sound, 0.7 + t - 0.0175, 0.7 + t + 0.0175), 1100);
        if (r.clear > 0.7 && Math.abs(cents(r.hz, HIGH)) > 60) break;
        there = t;
      }
      const middle = rms(part(sound, 0.3, 0.5));
      let gap = 0;
      for (let t = 0.5; t < 1; t += 0.005) if (rms(part(sound, t, t + 0.01)) < middle * 0.1) gap += 5;
      let end = 0;
      for (let t = 0; t < 2.39; t += 0.01) if (rms(part(sound, t, t + 0.01)) > middle * 0.03) end = t + 0.01;
      table.push(`${synth} ${mode}: new pitch ${Math.round(there * 1000)} ms after the note, silent around the joint ${gap} ms, before ${before.toFixed(1)} Hz, after ${after.toFixed(1)} Hz, sound ends ${Math.round((end - 1.4) * 1000)} ms after the key up`);
    }
    expect.soft(Math.abs(cents(before, LOW)), `0.53 to 0.69 s: ${before.toFixed(1)} Hz`).toBeLessThan(near);
    expect.soft(Math.abs(cents(after, HIGH)), `1.0 to 1.38 s: ${after.toFixed(1)} Hz`).toBeLessThan(near);
    expect.soft(rms(part(sound, 1.25, 1.39)), 'sounds until the key up').toBeGreaterThan(rms(part(sound, 1.0, 1.2)) * 0.1);
    expect.soft(rms(part(sound, 2.1, 2.4)), 'silent after it').toBeLessThan(rms(part(sound, 0.2, 0.5)) * 0.02);
  }, 120000);
});

describe.each(['Sam', 'V2Speech'])('%s', (synth) => {
  it.each(['vowels', 'words'] as Mode[])('keeps the held note when a knob is turned (%s)', async (mode) => {
    const sound = await render(synth, mode, [
      { call: 0, act: (v) => v.triggerAttack(HIGH, 0, 1) },
      { call: 0.5, act: (v) => v.applyConfig!(synth === 'Sam' ? { mouth: 150 } : { formantShift: 80 }) },
    ], 1.5);
    const hz = pitchIn(sound, 0.55, 0.9);
    if (process.env.GLIDE_TABLE) table.push(`${synth} ${mode}: knob turned under G-3 (196.0 Hz), then ${hz.toFixed(1)} Hz`);
    expect(Math.abs(cents(hz, HIGH)), `${hz.toFixed(1)} Hz`).toBeLessThan(40);
  }, 60000);
});

it.runIf(process.env.GLIDE_TABLE)('table: a sentence under one held note, and Sam against V2 Speech', async () => {
  for (const [synth, mode] of CASES.filter(([, m]) => m === 'words')) {
    const sound = await render(synth, mode, [{ call: 0, act: (v) => v.triggerAttack(LOW, 0, 1) }], 9, DAISY);
    const loud = rms(part(sound, 0, 1));
    let end = 0;
    for (let t = 0; t < 8.95; t += 0.05) if (rms(part(sound, t, t + 0.05)) > loud * 0.03) end = t + 0.05;
    table.push(`${synth}: sentence under one key held 9 s: last sound at ${end.toFixed(2)} s, level ${(20 * Math.log10(loud)).toFixed(1)} dB RMS`);
  }
}, 240000);

/**
 * Same fault as idleSirenLaserCostNothing.test.ts: the Tone.js instruments ran their whole graph from creation, so ten
 * idle PWM Synths cost the audio thread as much as ten sounding ones. An idle instance must start no sources and cost
 * about nothing; its notes, tails and settings must be the same as before.
 * Real Tone rendered offline (no device is opened).
 */
import { describe, it, expect, beforeAll } from 'vitest';
import { installRealWebAudio, resolveWorkletsFromPublic, audioLoadsSettled } from '@/test/audio/realWebAudio';

let Tone: typeof import('tone');
let factory: typeof import('@/engine/factories/ToneJSSynthFactory');
let audio: typeof import('@/utils/audio-context');
let defaults: typeof import('@/types/instrument/defaults');
let probe: typeof import('@/engine/tone/toneVoiceProbe');

beforeAll(async () => {
  installRealWebAudio();
  resolveWorkletsFromPublic();
  Tone = await import('tone');
  factory = await import('@/engine/factories/ToneJSSynthFactory');
  audio = await import('@/utils/audio-context');
  defaults = await import('@/types/instrument/defaults');
  probe = await import('@/engine/tone/toneVoiceProbe');
  (await import('@/engine/tone/nativeContextWorklets')).installNativeContextWorklets();
}, 300000);

const RATE = 48000;

interface Instance {
  connect(destination: unknown): unknown;
  triggerAttack(note: string, time: number, velocity: number): void;
  triggerRelease(note: string, time: number): void;
  triggerAttackRelease(note: string, duration: number, time: number, velocity: number): void;
  set(options: Record<string, unknown>): void;
  applyConfig(config: unknown): void;
  dispose(): void;
  volume: { value: number };
}
interface Kind {
  create: () => Instance;
  /** An edit that is easy to hear. */
  edit: (s: Instance) => void;
  /** The voice ends by itself, whatever the release says. */
  percussive?: true;
  /** A single voice: its release takes a time and no note. */
  mono?: true;
  /** Noise differs from render to render, so two renders cannot be compared sample by sample. */
  random?: true;
}

const config = (synthType: string, extra: object = {}) => ({ id: 1, name: synthType, synthType, volume: -12, ...extra }) as never;
const as = (node: unknown) => node as Instance;
const settable = (create: () => Instance): Kind => ({ create, edit: (s) => (probe.voiceSourceOf(s) as Instance).set({ harmonicity: 3.3, detune: 700 }) });
const drum = (drumType: string, edited: object, random?: true): Kind => ({
  percussive: true, random,
  create: () => as(factory.createDrumMachine(config('DrumMachine', { drumMachine: { ...defaults.DEFAULT_DRUM_MACHINE, drumType } }))),
  edit: (s) => s.applyConfig({ [drumType]: { ...(defaults.DEFAULT_DRUM_MACHINE as unknown as Record<string, object>)[drumType], ...edited } }),
});

const KINDS: Record<string, Kind> = {
  PWMSynth: {
    create: () => as(factory.createPWMSynth(config('PWMSynth'))),
    edit: (s) => s.applyConfig({ ...defaults.DEFAULT_PWM_SYNTH, filter: { type: 'lowpass', cutoff: 300, resonance: 10 } }),
  },
  SuperSaw: {
    create: () => as(factory.createSuperSaw(config('SuperSaw'))),
    edit: (s) => s.applyConfig({ ...defaults.DEFAULT_SUPERSAW, filter: { type: 'lowpass', cutoff: 300, resonance: 10 } }),
  },
  StringMachine: {
    create: () => as(factory.createStringMachine(config('StringMachine'))),
    edit: (s) => s.applyConfig({ ...defaults.DEFAULT_STRING_MACHINE, attack: 5, brightness: -20 }),
  },
  Organ: {
    create: () => as(factory.createOrgan(config('Organ'))),
    edit: (s) => s.applyConfig({ ...defaults.DEFAULT_ORGAN, drawbars: [0, 0, 0, 0, 0, 0, 0, 0, 8] }),
  },
  ChipSynth: {
    create: () => as(factory.createChipSynth(config('ChipSynth', { chipSynth: { ...defaults.DEFAULT_CHIP_SYNTH, arpeggio: { ...defaults.DEFAULT_CHIP_SYNTH.arpeggio, enabled: false } } }))),
    edit: (s) => s.applyConfig({ ...defaults.DEFAULT_CHIP_SYNTH, envelope: { attack: 120, decay: 100, sustain: 20, release: 50 } }),
  },
  DuoSynth: { ...settable(() => as(factory.createDuoSynth(config('DuoSynth')))), mono: true },
  FMSynth: settable(() => as(factory.createFMSynth(config('FMSynth')))),
  ToneAM: settable(() => as(factory.createAMSynth(config('ToneAM')))),
  MonoSynth: { ...settable(() => as(factory.createMonoSynth(config('MonoSynth')))), mono: true, edit: (s) => s.set({ detune: 700, envelope: { attack: 0.1 } }) },
  MetalSynth: { ...settable(() => as(factory.createMetalSynth(config('MetalSynth')))), mono: true, percussive: true },
  Kick: drum('kick', { pitch: 160, decay: 600 }),
  Snare: drum('snare', { pitch: 400, tone: 90 }, true),
  Hihat: { ...drum('hihat', {}), mono: true, edit: (s) => s.set({ envelope: { decay: 0.4 } }) },
  Clap: drum('clap', { tone: 100, filterFreqs: [300, 400] }, true),
  Tom: drum('tom', { pitch: 400, decay: 500 }, true),
  Conga: drum('conga', { pitch: 600, decay: 500 }),
  Rimshot: drum('rimshot', { filterFreqs: [300, 400, 500] }, true),
  Cowbell: drum('cowbell', { filterFreq: 500 }),
  Clave: drum('clave', { filterFreq: 400 }),
  Maracas: drum('maracas', { filterFreq: 9000 }, true),
  // A cymbal has no live settings (its applyConfig does nothing), so its level is the edit.
  Cymbal: { ...drum('cymbal', {}), edit: (s) => { s.volume.value = 0.5; } },
};

/** `shared`: one of the constants Tone makes once per context and keeps for every node that wants that value. */
interface Made { type: string; source: boolean; running: boolean; shared: boolean; to: Set<unknown> }
const NODES = ['Gain', 'BiquadFilter', 'WaveShaper', 'Delay', 'Oscillator', 'ConstantSource', 'BufferSource', 'StereoPanner',
  'ChannelSplitter', 'ChannelMerger'];
type At = (time: number, act: () => void) => void;

/** Records every node made on `raw`: whether it runs, and what it is cabled to. */
function recordNodes(raw: OfflineAudioContext) {
  const made = new Map<unknown, Made>();
  const makers = raw as unknown as Record<string, () => Record<string, unknown>>;
  for (const type of NODES) {
    const make = makers[`create${type}`].bind(raw);
    Object.defineProperty(raw, `create${type}`, { value: () => {
      const node = make();
      const entry: Made = { type, source: 'start' in node, running: false, shared: false, to: new Set() };
      made.set(node, entry);
      const spy = (method: string, seen: (first: unknown) => void) => {
        if (!(method in node)) return;
        const original = (node[method] as (...a: unknown[]) => unknown).bind(node);
        Object.defineProperty(node, method, { value: (...a: unknown[]) => { seen(a[0]); return original(...a); } });
      };
      spy('start', () => { entry.running = true; });
      spy('stop', () => { entry.running = false; });
      spy('connect', (target) => { entry.to.add(target); });
      spy('disconnect', (target) => { if (target === undefined) entry.to.clear(); else entry.to.delete(target); });
      return node;
    } });
  }
  return made;
}

/** Renders `seconds` of audio on a native offline context. */
async function render(seconds: number, setup: (at: At, nodes: () => Made[]) => Instance[], asLive = false) {
  const raw = new OfflineAudioContext(1, Math.round(seconds * RATE), RATE);
  const made = recordNodes(raw);
  const ctx = new Tone.OfflineContext(raw);
  // The synths never sleep in an offline render (export); asLive lets them sleep here as they do in the app.
  if (asLive) Object.defineProperty(ctx, 'isOffline', { value: false });
  const getConstant = ctx.getConstant.bind(ctx);
  ctx.getConstant = (value) => {
    const node = getConstant(value);
    made.get(node)!.shared = true;
    return node;
  };
  const outer = Tone.getContext();
  Tone.setContext(ctx);
  audio.setDevilboxAudioContext(raw as never);
  try {
    const all = setup((time, act) => ctx.setTimeout(act, time), () => [...made.values()]);
    all.forEach((s) => s.connect(Tone.getDestination()));
    await audioLoadsSettled(20); // the crusher's worklet module
    const started = performance.now();
    const data = (await ctx.render()).getChannelData(0) as Float32Array;
    const ms = performance.now() - started;
    const rms = (from: number, to: number) => {
      const part = data.subarray(Math.floor(from * RATE), Math.floor(to * RATE));
      return Math.sqrt(part.reduce((sum, v) => sum + v * v, 0) / part.length);
    };
    return { data, ms, rms };
  } finally {
    Tone.setContext(outer);
  }
}

const difference = (a: Float32Array, b: Float32Array, from: number, to: number) => {
  let max = 0;
  for (let i = Math.floor(from * RATE); i < to * RATE; i++) max = Math.max(max, Math.abs(a[i] - b[i]));
  return max;
};

/** As the engine releases them: a mono synth gets a time only. */
const release = (kind: Kind, s: Instance, time: number) =>
  kind.mono ? (s as unknown as { triggerRelease(t: number): void }).triggerRelease(time) : s.triggerRelease('A3', time);

describe.each(Object.keys(KINDS))('%s idle cost', (name) => {
  const kind = KINDS[name];

  it('renders 10 instances before the first note about as fast as none', async () => {
    const once = async (count: number) => (await render(4, () => Array.from({ length: count }, () => kind.create()))).ms;
    // The best of three: other work on the machine only ever adds time.
    const idle = async (count: number) => Math.min(await once(count), await once(count), await once(count));
    await idle(1); // warm the module graph and the JIT
    const [none, one, ten] = [await idle(0), await idle(1), await idle(10)];
    console.log(`[idle] ${name}: 0 / 1 / 10 instances ${none.toFixed(0)} / ${one.toFixed(0)} / ${ten.toFixed(0)} ms (4 s at 48 kHz)`);
    expect(ten).toBeLessThan(none + 25);
  }, 120000);

  it('starts no sources while idle', async () => {
    let made = -1;
    await render(0.1, (_at, nodes) => {
      const sources = () => nodes().filter((n) => n.source).length;
      const before = sources();
      const s = kind.create();
      kind.edit(s);
      made = sources() - before;
      return [s];
    });
    // ChipSynth drops a BitCrusher at creation: its parameters' sources are stopped, as the next test proves.
    if (name !== 'ChipSynth') expect(made).toBe(0);
  }, 120000);

  // Not timed: this renderer goes on charging for sources that are stopped and disconnected (100 bare oscillators, no
  // Tone: 66 ms against 2), so its render time after a tail says nothing about the graph.
  it('stops every source and uncables every node of a note after its tail', async () => {
    let mine: Made[] = [];
    let idle: Made[] = [];
    let during = 0;
    await render(14, (at, nodes) => {
      Tone.getDestination(); // makes the context's own nodes, its clock signal among them
      const before = new Set(nodes());
      const s = kind.create();
      idle = nodes();
      at(0.15, () => {
        s.triggerAttack('A3', 0.2, 1);
        release(kind, s, 0.3);
        during = nodes().filter((n) => n.running && !before.has(n)).length;
      });
      at(13.9, () => { mine = nodes().filter((n) => !before.has(n)); });
      return [s];
    }, true);
    const running = mine.filter((n) => n.running && !n.shared).map((n) => n.type);
    await new Promise((resolve) => setTimeout(resolve, 1200)); // Tone uncables a stopped buffer source a second later
    expect(during).toBeGreaterThan(0);
    expect(running).toEqual([]);
    // Tone's BitCrusher never uncables the empty gain in front of its worklet's `bits` parameter; it has no source.
    expect(mine.filter((n) => !idle.includes(n) && !n.shared && n.to.size > 0).map((n) => n.type))
      .toEqual(name === 'ChipSynth' ? ['Gain'] : []);
  }, 120000);

  it('sounds a note after idle and stops after it', async () => {
    const { rms } = await render(9, (at) => {
      const s = kind.create();
      at(0.95, () => s.triggerAttack('A3', 1, 1));
      at(1.45, () => release(kind, s, 1.5));
      return [s];
    });
    expect(rms(0.1, 0.95)).toBeLessThan(1e-6);
    expect(rms(1, 1.15)).toBeGreaterThan(1e-3);
    expect(rms(8, 9)).toBeLessThan(5e-4); // the exponential decay of a Cymbal is still 1.7e-4 here, as before
  }, 120000);

  // Offline, every timer runs before audio is rendered, so a silent first note proves that its graph was disposed.
  it('drops the graph after the tail, and an edit made while idle is heard on the next note', async () => {
    const second = (first: boolean, edit: boolean) => render(9.35, (at) => {
      const s = kind.create();
      if (first) at(0.15, () => { s.triggerAttack('A3', 0.2, 1); release(kind, s, 0.3); });
      if (edit) at(first ? 8 : 0.1, () => kind.edit(s));
      at(8.95, () => s.triggerAttack('A3', 9, 1));
      return [s];
    }, true);
    const edited = await second(true, true);
    const fresh = await second(false, true);
    const unedited = await second(false, false);
    expect(edited.rms(0.2, 0.5)).toBeLessThan(1e-6);
    expect(edited.rms(9, 9.3)).toBeGreaterThan(1e-3);
    if (!kind.random) expect(difference(edited.data, fresh.data, 8.9, 9.3)).toBeLessThan(1e-3);
    expect(difference(edited.data, unedited.data, 8.9, 9.3)).toBeGreaterThan(5e-3);
  }, 120000);

  it('applies an edit to a sounding note', async () => {
    if (kind.percussive) return; // a strike keeps the settings it was struck with, as before
    const note = (edit: boolean) => render(1, (at) => {
      const s = kind.create();
      at(0.05, () => s.triggerAttack('A3', 0.1, 1));
      // The Chip Synth's own edit, its envelope, starts with the next note.
      if (edit) at(0.5, () => { if (name === 'ChipSynth') s.volume.value = 0.5; else kind.edit(s); });
      at(0.85, () => release(kind, s, 0.9));
      return [s];
    }, true);
    const [edited, plain] = [await note(true), await note(false)];
    if (name !== 'ChipSynth' && name !== 'MonoSynth') expect(difference(edited.data, plain.data, 0.6, 0.9)).toBeGreaterThan(5e-3);
    else expect(difference(edited.data, plain.data, 0.6, 1)).toBeGreaterThan(1e-4);
    // The timers run before the audio here, and a new oscillator waveform (Organ drawbars) has no time to be scheduled at.
    if (name !== 'Organ') expect(difference(edited.data, plain.data, 0, 0.49)).toBeLessThan(1e-3);
  }, 120000);

  it('keeps a retriggered note alive through the tail of the one before', async () => {
    const { rms } = await render(6, (at) => {
      const s = kind.create();
      at(0.15, () => s.triggerAttack('A3', 0.2, 1));
      at(0.25, () => release(kind, s, 0.3));
      at(0.35, () => s.triggerAttack('A3', 0.4, 1));
      return [s];
    }, true);
    if (kind.percussive) return expect(rms(5.5, 6)).toBeLessThan(1e-4);
    expect(rms(0.21, 0.3)).toBeGreaterThan(1e-4);
    expect(rms(5.5, 6)).toBeGreaterThan(1e-4); // still held
  }, 120000);

  it('can be disposed while a note sounds', async () => {
    const { rms } = await render(1.5, (at) => {
      const s = kind.create();
      at(0.15, () => s.triggerAttack('A3', 0.2, 1));
      at(0.5, () => { s.dispose(); release(kind, s, 0.6); });
      return [s];
    }, true);
    expect(rms(1, 1.5)).toBeLessThan(1e-4);
  }, 120000);
});

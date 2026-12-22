/**
 * Same fault as idleSirenLaserCostNothing.test.ts: Modular Synth and Synare ran their whole graph from creation. An
 * idle instance must start no sources and cost about nothing. A modular patch that sounds without a key (a drone) is
 * not idle and must go on sounding.
 * Real Web Audio rendered offline (no device is opened).
 */
import { describe, it, expect, beforeAll } from 'vitest';
import { installRealWebAudio } from '@/test/audio/realWebAudio';
import type { ModularPatchConfig } from '@/types/modular';

let Tone: typeof import('tone');
let factory: typeof import('@/engine/factories/CommunitySynthFactory');
let audio: typeof import('@/utils/audio-context');
let synare: typeof import('@/types/instrument/defaults').DEFAULT_SYNARE;
let init: ModularPatchConfig;
let presets: typeof import('@/constants/modularPresets').MODULAR_PRESET_LIST;
let soundsWithoutKey: typeof import('@/engine/modular/patchRest').soundsWithoutKey;

beforeAll(async () => {
  installRealWebAudio();
  Tone = await import('tone');
  factory = await import('@/engine/factories/CommunitySynthFactory');
  audio = await import('@/utils/audio-context');
  synare = (await import('@/types/instrument/defaults')).DEFAULT_SYNARE;
  ({ MODULAR_INIT_PATCH: init, MODULAR_PRESET_LIST: presets } = await import('@/constants/modularPresets'));
  ({ soundsWithoutKey } = await import('@/engine/modular/patchRest'));
}, 300000);

const RATE = 48000;

interface Instance {
  output: AudioNode;
  applyConfig(config: unknown): void;
  set(param: string, value: number): void;
  dispose(): void;
}
interface Kind {
  create(config?: unknown): Instance;
  attack(s: Instance, time: number): void;
  release(s: Instance, time: number): void;
  configA(): unknown;
  configB(): unknown;
  /** A knob move that makes configA louder or brighter while it sounds. */
  turn(s: Instance): void;
}
interface Playable { triggerAttack(note: unknown, time: number, velocity: number): void; triggerRelease(...args: number[]): void }

/** The init patch with some parameters changed, by "module.parameter". */
function patch(changes: Record<string, number> = {}, edit?: (p: ModularPatchConfig) => void): ModularPatchConfig {
  const p = structuredClone(init);
  for (const [path, value] of Object.entries(changes)) {
    const [id, param] = path.split('.');
    p.modules.find((m) => m.id === id)!.parameters[param] = value;
  }
  edit?.(p);
  return p;
}
const withoutCable = (to: string) => (p: ModularPatchConfig) => {
  p.connections = p.connections.filter((c) => `${c.target.moduleId}.${c.target.portId}` !== to);
};
/** The oscillator runs straight to the output. */
const drone = () => patch({}, (p) => {
  p.connections = [{ id: 'd', source: { moduleId: 'vco1', portId: 'output' }, target: { moduleId: 'output1', portId: 'input' }, amount: 1 }];
});

const quietNoise = () => ({ ...synare, noise: { ...synare.noise, enabled: false }, envelope: { ...synare.envelope, sustain: 0.6 } });

const KINDS: Record<string, Kind> = {
  ModularSynth: {
    create: (modularSynth = init) => factory.createModularSynth({ id: 1, synthType: 'ModularSynth', modularSynth } as never) as unknown as Instance,
    attack: (s, t) => (s as unknown as Playable).triggerAttack(57, t, 1),
    release: (s, t) => (s as unknown as Playable).triggerRelease(57, t),
    configA: () => patch({ 'vcf1.cutoff': 300 }),
    configB: () => patch({ 'vcf1.cutoff': 6000 }),
    turn: (s) => s.set('vcf1.cutoff', 12000),
  },
  Synare: {
    create: (config = synare) => factory.createSynare({ id: 1, synthType: 'Synare', synare: config } as never) as unknown as Instance,
    attack: (s, t) => (s as unknown as Playable).triggerAttack('A3', t, 1),
    release: (s, t) => (s as unknown as Playable).triggerRelease(t),
    configA: quietNoise,
    configB: () => ({ ...quietNoise(), filter: { ...synare.filter, cutoff: 3000, envMod: 0 }, oscillator2: { enabled: true, detune: 7, mix: 0.8 } }),
    turn: (s) => s.set('osc2Mix', 1),
  },
};

type At = (time: number, act: () => void) => void;

/** Every node the context makes, with what still runs or is still cabled. */
interface Made { type: string; source: boolean; running: boolean; to: Set<unknown> }
function recordNodes(raw: OfflineAudioContext): Made[] {
  const made: Made[] = [];
  const makers = raw as unknown as Record<string, (...args: unknown[]) => AudioScheduledSourceNode>;
  for (const name of ['Oscillator', 'ConstantSource', 'BufferSource', 'Gain', 'BiquadFilter', 'WaveShaper', 'Delay',
    'StereoPanner', 'DynamicsCompressor', 'Convolver', 'ChannelSplitter', 'ChannelMerger', 'Analyser']) {
    const make = makers[`create${name}`].bind(raw);
    Object.defineProperty(raw, `create${name}`, { value: (...args: unknown[]) => {
      const node = make(...args);
      const entry: Made = { type: name, source: 'start' in node, running: false, to: new Set() };
      made.push(entry);
      const spy = (method: 'start' | 'stop' | 'connect' | 'disconnect', seen: (first: unknown) => void) => {
        const original = (node[method] as ((...a: unknown[]) => unknown) | undefined)?.bind(node);
        if (original) Object.defineProperty(node, method, { value: (...a: unknown[]) => { seen(a[0]); return original(...a); } });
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

/** Renders `seconds` of audio; asLive lets the instruments sleep, which they never do in an offline render (export). */
async function render(seconds: number, setup: (at: At, nodes: Made[]) => Instance[], asLive = false) {
  const raw = new OfflineAudioContext(1, Math.round(seconds * RATE), RATE);
  const nodes = recordNodes(raw);
  const ctx = new Tone.OfflineContext(raw);
  if (asLive) Object.defineProperty(ctx, 'isOffline', { value: false });
  const outer = Tone.getContext();
  Tone.setContext(ctx);
  audio.setDevilboxAudioContext(raw as never);
  try {
    const all = setup((time, act) => ctx.setTimeout(act, time), nodes);
    all.forEach((s) => Tone.connect(s.output, Tone.getDestination()));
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

describe.each(Object.keys(KINDS))('%s idle cost', (name) => {
  const kind = KINDS[name];

  it('renders 10 instances before the first note about as fast as none', async () => {
    const idle = async (count: number, seconds: number) =>
      (await render(seconds, () => Array.from({ length: count }, () => kind.create()), true)).ms;
    await idle(1, 0.2); // warm the module graph and the JIT
    const times = [];
    for (const count of [0, 1, 10]) times.push(await idle(count, 12));
    const [none, one, ten] = times;
    console.log(`[idle] ${name}: 0 / 1 / 10 instances ${none.toFixed(0)} / ${one.toFixed(0)} / ${ten.toFixed(0)} ms (12 s at 48 kHz)`);
    expect(ten).toBeLessThan(none + 100);
  }, 120000);

  // Not timed: this renderer goes on charging for sources that are stopped and disconnected, so its render time after
  // a tail says nothing about the graph. What the synth can answer for is that nothing runs and nothing is cabled.
  it('stops every source and uncables every node of a note after its tail', async () => {
    let mine: Made[] = [];
    let atNote = 0;
    await render(4, (at, nodes) => {
      Tone.getDestination(); // makes the context's own nodes, its clock signal among them
      const before = nodes.length;
      const s = kind.create();
      const idle = nodes.length;
      at(0.05, () => kind.attack(s, 0.1));
      at(0.15, () => kind.release(s, 0.2));
      at(3.9, () => { mine = nodes.slice(before); atNote = idle - before; });
      return [s];
    }, true);
    const running = mine.filter((n) => n.running).map((n) => n.type);
    await new Promise((resolve) => setTimeout(resolve, 1200)); // Tone uncables a stopped buffer source a second later
    expect(running).toEqual([]);
    expect(mine.length).toBeGreaterThan(atNote);
    expect(mine.slice(atNote).filter((n) => n.to.size > 0).map((n) => n.type)).toEqual([]);
  }, 120000);

  it('starts no sources while idle, also when it is edited', async () => {
    let made = -1;
    await render(0.1, (_at, nodes) => {
      const sources = () => nodes.filter((n) => n.source).length;
      const before = sources();
      const s = kind.create(kind.configA());
      s.applyConfig(kind.configB());
      kind.turn(s);
      made = sources() - before;
      return [s];
    }, true);
    expect(made).toBe(0);
  }, 120000);

  it('sounds a note after idle and stops after its release', async () => {
    const { rms } = await render(2.5, (at) => {
      const s = kind.create(kind.configA());
      at(0.95, () => kind.attack(s, 1));
      at(1.25, () => kind.release(s, 1.3));
      return [s];
    });
    expect(rms(0.1, 0.95)).toBeLessThan(1e-4);
    expect(rms(1.01, 1.15)).toBeGreaterThan(0.01);
    expect(rms(2.2, 2.5)).toBeLessThan(1e-4);
  }, 120000);

  // Offline, every timer runs before audio is rendered, so a silent first note proves that its graph was disposed.
  it('drops the graph after the tail, and an edit made while idle is heard on the next note', async () => {
    const second = (config: () => unknown, edit?: () => unknown) => render(3.5, (at) => {
      const s = kind.create(config());
      if (edit) {
        at(0.15, () => kind.attack(s, 0.2));
        at(0.35, () => kind.release(s, 0.4));
        at(2, () => s.applyConfig(edit()));
      }
      at(2.95, () => kind.attack(s, 3));
      return [s];
    }, true);
    const edited = await second(kind.configA, kind.configB);
    const freshB = await second(kind.configB);
    const freshA = await second(kind.configA);
    expect(edited.rms(0.21, 0.4)).toBeLessThan(1e-4);
    expect(edited.rms(3.01, 3.4)).toBeGreaterThan(0.01);
    expect(difference(edited.data, freshB.data, 2.9, 3.4)).toBeLessThan(1e-3);
    expect(difference(freshA.data, freshB.data, 2.9, 3.4)).toBeGreaterThan(0.02);
  }, 120000);

  it('hears a knob turned while idle on the next note, and one turned under a note at once', async () => {
    const note = (turnAt?: number) => render(1.5, (at) => {
      const s = kind.create(kind.configA());
      if (turnAt !== undefined) at(turnAt, () => kind.turn(s));
      at(0.45, () => kind.attack(s, 0.5));
      return [s];
    }, true);
    const plain = await note();
    // Time stands still while the timers run, so the edit under the note is heard from its start.
    for (const turnAt of [0.1, 0.8]) expect(difference(plain.data, (await note(turnAt)).data, 0.6, 1.4)).toBeGreaterThan(0.02);
  }, 120000);

  it('keeps a retriggered note alive through the tail of the one before', async () => {
    const { rms } = await render(3, (at) => {
      const s = kind.create(kind.configA());
      at(0.15, () => kind.attack(s, 0.2));
      at(0.25, () => kind.release(s, 0.3));
      at(0.35, () => kind.attack(s, 0.4));
      return [s];
    }, true);
    expect(rms(0.21, 0.3)).toBeGreaterThan(0.01);
    expect(rms(2.5, 3)).toBeGreaterThan(0.01); // still held
  }, 120000);

  it('can be disposed while a note sounds', async () => {
    const { rms } = await render(1.5, (at) => {
      const s = kind.create();
      at(0.15, () => kind.attack(s, 0.2));
      at(0.5, () => { s.dispose(); kind.release(s, 0.6); });
      return [s];
    }, true);
    expect(rms(1, 1.5)).toBeLessThan(1e-4);
  }, 120000);
});

describe('Synare drum hits', () => {
  it('go to sleep without a note off, as nothing sounds after the decay', async () => {
    const { rms } = await render(1, (at) => {
      const s = KINDS.Synare.create({ ...quietNoise(), envelope: { decay: 100, sustain: 0 } });
      at(0.15, () => KINDS.Synare.attack(s, 0.2));
      return [s];
    }, true);
    expect(rms(0.2, 0.3)).toBeLessThan(1e-4); // disposed by the timer, which runs before the audio does
  }, 120000);
});

describe('Modular Synth drones', () => {
  const { create, attack, release } = KINDS.ModularSynth;

  it('sound without a key and go on after a note', async () => {
    const { rms } = await render(3, (at) => {
      const s = create(drone());
      at(0.95, () => attack(s, 1));
      at(1.15, () => release(s, 1.2));
      return [s];
    }, true);
    expect(rms(0.1, 0.9)).toBeGreaterThan(0.01);
    expect(rms(2.5, 3)).toBeGreaterThan(0.01);
  }, 120000);

  it('start and stop with an edit of the cables or of an amplifier bias', async () => {
    const edits = async (...configs: ModularPatchConfig[]) => (await render(1.5, (at) => {
      const s = create(patch());
      configs.forEach((config, i) => at(0.1 + i * 0.1, () => s.applyConfig(config)));
      return [s];
    }, true)).rms(1, 1.5);
    expect(await edits(drone())).toBeGreaterThan(0.01);
    expect(await edits(patch({ 'vca1.bias': 0.5 }))).toBeGreaterThan(0.01);
    expect(await edits(drone(), patch())).toBeLessThan(1e-4);
  }, 120000);

  it('go to sleep once a cable edit has ended them', async () => {
    let made = 0;
    await render(5, (at, nodes) => {
      const s = create(drone());
      at(0.2, () => s.applyConfig(patch()));
      at(4, () => { made = -nodes.length; attack(s, 4); made += nodes.length; });
      return [s];
    }, true);
    expect(made).toBeGreaterThan(0); // the note had to build the graph again
  }, 120000);

  it('are told from patches that only a key can open, for every preset', async () => {
    for (const { key, patch: config } of presets) {
      // Offline a noted patch stays awake: hear what its graph gives before the key.
      const { rms } = await render(1.6, (at) => {
        const s = create(config);
        at(1.45, () => attack(s, 1.5));
        return [s];
      });
      expect([key, rms(0.2, 1.4) > 1e-5]).toEqual([key, soundsWithoutKey(config)]);
    }
  }, 300000);

  it('knows the patches that sound or stay closed without a key', () => {
    const cases: [string, ModularPatchConfig, boolean][] = [
      ['init', patch(), false],
      ['oscillator to output', drone(), true],
      ['amplifier with a bias', patch({ 'vca1.bias': 0.2 }), true],
      ['amplifier without a cable to open it', patch({}, withoutCable('vca1.cv')), false],
      ['nothing cabled to the output', patch({}, withoutCable('output1.input')), false],
      ['amplifier opened by an LFO', patch({}, (p) => {
        p.modules.push({ id: 'lfo', descriptorId: 'LFO', parameters: {} });
        p.connections.push({ id: 'x', source: { moduleId: 'lfo', portId: 'output' }, target: { moduleId: 'vca1', portId: 'cv' }, amount: 1 });
      }), true],
    ];
    for (const [what, config, sounds] of cases) expect([what, soundsWithoutKey(config)]).toEqual([what, sounds]);
  });
});

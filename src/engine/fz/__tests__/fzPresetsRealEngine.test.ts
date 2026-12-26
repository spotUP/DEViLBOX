// @vitest-environment node
/**
 * The eight Casio FZ presets were named after waves the chip did not have, and their Volume of 0.6 to 0.8 on a 0-255
 * control was silence (ledger FZ-PRESETS-SAME). The real synth class drives the real worklet and the shipped WASM.
 */
import { describe, expect, it, vi } from 'vitest';

vi.mock('@/utils/audio-context', () => ({
  getDevilboxAudioContext: () => ({ currentTime: 0, createGain: () => ({ connect: () => {}, gain: { value: 1 } }) }),
}));
import { startWorklet, stereoOutputs } from '@/engine/__tests__/workletHarness';
import { MAMEBaseSynth } from '@engine/mame/MAMEBaseSynth';
import { FZSynth } from '@engine/fz/FZSynth';
import { PS1SPUSynth } from '@engine/ps1spu/PS1SPUSynth';
import { ASCSynth } from '@engine/asc/ASCSynth';
import { SNKWaveSynth } from '@engine/snkwave/SNKWaveSynth';
import { instrumentOffsetDb } from '@engine/factories/volumeNormalization';
import '@engine/registry/sdk/mame';
import { CHIP_SYNTH_DEFS } from '@/constants/chipParameters';
import { MAME_CHIP_PRESETS } from '@/constants/mameChipPresets';

vi.spyOn(MAMEBaseSynth.prototype as unknown as { initSynth(): void }, 'initSynth').mockImplementation(() => {});
vi.spyOn(MAMEBaseSynth.prototype as unknown as { initialize(): Promise<void> }, 'initialize').mockResolvedValue();

const RATE = 48000;
const hz = (note: number) => 440 * 2 ** ((note - 69) / 12);
const rms = (s: Float32Array) => Math.sqrt(s.reduce((sum, v) => sum + v * v, 0) / s.length);
/** One sine cycle in 100 samples. */
const sineSample = () => Int16Array.from({ length: 100 }, (_, i) => Math.round(Math.sin((2 * Math.PI * i) / 100) * 32767)).buffer;

interface Played {
  triggerAttack(note: number, time?: number, velocity?: number): void;
  triggerRelease(): void;
  setParam(key: string, value: number): void;
  setFrequency(hz: number): void;
  initialize(): Promise<void>;
  heldNotes: Map<number, { wallTime: number }>;
}

async function start(chip = 'FZ', Synth: new () => object = FZSynth, type = 'MAMEFZPCM', rate = RATE) {
  const { proc, send } = await startWorklet('mame', chip, (js) => js.replaceAll('import.meta.url', '"file:///chip.js"'));
  const synth = Object.assign(new Synth(), {
    _isReady: true, workletNode: { port: { postMessage: (m: unknown) => { void send(m); } } },
  }) as unknown as Played;
  if (rate !== RATE) (proc.synth as { setSampleRate(r: number): void }).setSampleRate(rate); // as an init with that rate does
  if (chip === 'FZ') await synth.initialize(); // loads its default sample
  for (const p of CHIP_SYNTH_DEFS[type].parameters) synth.setParam(p.key, p.default); // as applyChipParameters does
  const render = (seconds: number): [Float32Array, Float32Array] => {
    const length = Math.ceil((seconds * RATE) / 128) * 128;
    const left = new Float32Array(length), right = new Float32Array(length);
    for (let i = 0; i < length; i += 128) {
      const out = stereoOutputs(1);
      proc.process([], out);
      left.set(out[0][0], i);
      right.set(out[0][1], i);
    }
    return [left, right];
  };
  const release = () => { synth.heldNotes.forEach((key) => { key.wallTime = 0; }); synth.triggerRelease(); }; // without the wall-clock gate time
  return { synth, render, release, send };
}

/** Share of the sound at one frequency (Hann window). */
function level(s: Float32Array, f: number, rate = RATE): number {
  let re = 0, im = 0;
  for (let i = 0; i < s.length; i++) {
    const w = s[i] * (1 - Math.cos((2 * Math.PI * i) / s.length));
    re += w * Math.cos((2 * Math.PI * f * i) / rate);
    im += w * Math.sin((2 * Math.PI * f * i) / rate);
  }
  return Math.hypot(re, im) / s.length;
}
/** Cents between the strongest frequency near `f` and `f` itself. */
function centsOff(s: Float32Array, f: number, rate = RATE): number {
  let best = 0, most = 0;
  for (let c = -60; c <= 60; c++) {
    const l = level(s, f * 2 ** (c / 1200), rate);
    if (l > most) { most = l; best = c; }
  }
  return best;
}

const PRESETS = MAME_CHIP_PRESETS.filter((p) => p.synthType === 'MAMEFZPCM');
const db = (x: number) => 20 * Math.log10(x);

async function playPreset(p: (typeof MAME_CHIP_PRESETS)[number], chip = 'FZ', Synth: new () => object = FZSynth, note = 60) {
  const { synth, render } = await start(chip, Synth, p.synthType);
  for (const [key, value] of Object.entries(p.parameters ?? {})) if (typeof value === 'number') synth.setParam(key, value);
  synth.triggerAttack(note, 0, 1);
  render(0.2);
  const sound = render(1)[0];
  const mean = sound.reduce((x, v) => x + v, 0) / sound.length;
  return { sound, level: db(rms(sound.map((v) => v - mean))) + instrumentOffsetDb(p.synthType!) + (p.volume ?? -12) };
}

/** Level of harmonics 1 to 40 of C-4, against the strongest. */
const spectrum = (s: Float32Array): number[] => {
  const all = Array.from({ length: 40 }, (_, i) => level(s, hz(60) * (i + 1)));
  const top = Math.max(...all);
  return all.map((v) => v / top);
};

describe('the Casio FZ presets', () => {
  it('are eight different sounds, each with the harmonics of its name', async () => {
    const tones = new Map<string, number[]>();
    for (const p of PRESETS) {
      const { sound, level: loud } = await playPreset(p);
      console.log(`[preset] ${p.name}: ${loud.toFixed(1)} dB, peak ${Math.max(...sound.map(Math.abs)).toFixed(3)}`);
      expect(loud, p.name).toBeGreaterThan(-60);
      tones.set(p.name!, spectrum(sound));
    }
    expect(tones.size).toBe(8);
    const all = [...tones];
    for (const [a, x] of all) for (const [b, y] of all) {
      if (a < b) expect(Math.max(...x.map((v, i) => Math.abs(v - y[i]))), `${a} and ${b}`).toBeGreaterThan(0.05);
    }
    const near = (name: string, h: number, value: number) => expect(tones.get(name)![h - 1], `${name} harmonic ${h}`).toBeCloseTo(value, 1);
    for (const h of [2, 3, 5]) near('FZ Sine Tone', h, 0);
    for (const h of [2, 3, 4, 5]) near('FZ Sawtooth Lead', h, 1 / h);
    for (const h of [2, 3, 4, 5]) near('FZ Square Buzz', h, h % 2 ? 1 / h : 0);
    for (const h of [2, 3, 5]) near('FZ Triangle Bass', h, h % 2 ? 1 / (h * h) : 0);
    near('FZ Pulse 25%', 4, 0); // a quarter pulse has no fourth harmonic
    near('FZ Pulse 25%', 2, 0.71);
  });

  it('are as loud as the presets of the other chips', async () => {
    const own: number[] = [], others: number[] = [];
    for (const p of PRESETS) own.push((await playPreset(p)).level);
    const family: Array<[string, new () => object, string]> = [['PS1SPU', PS1SPUSynth, 'MAMEPS1SPU'], ['ASC', ASCSynth, 'MAMEASC'], ['SNKWave', SNKWaveSynth, 'MAMESNKWave']];
    for (const [chip, Synth, type] of family) {
      for (const p of MAME_CHIP_PRESETS.filter((x) => x.synthType === type)) {
        const l = (await playPreset(p, chip, Synth)).level;
        console.log(`[level] ${p.name}: ${l.toFixed(1)}`);
        if (l > -60) others.push(l);
      }
    }
    const middle = others.sort((a, b) => a - b)[others.length >> 1];
    console.log(`[level] middle of the others ${middle.toFixed(1)}, own ${own.map((l) => l.toFixed(1)).join(' ')}`);
    for (const l of own) expect(Math.abs(l - middle)).toBeLessThan(3);
  }, 60_000);
});

describe('the waves of the Casio FZ', () => {
  const play = async (wave: number, note: number, after?: (s: Awaited<ReturnType<typeof start>>) => void) => {
    const s = await start();
    s.synth.setParam('wave', wave);
    s.synth.triggerAttack(note, 0, 1);
    s.render(0.1);
    after?.(s);
    return s.render(0.5)[0];
  };

  it.each([[24], [36], [60], [84], [96], [108]])('play key %i in tune', async (note) => {
    const off = centsOff(await play(3, note), hz(note));
    console.log(`[pitch] key ${note}: ${off} cents`);
    expect(Math.abs(off)).toBeLessThanOrEqual(3);
  });

  it('are all different, and change under a held note', async () => {
    const tones: number[][] = [];
    for (let wave = 1; wave <= 11; wave++) tones.push(spectrum(await play(wave, 60)));
    for (let a = 0; a < 11; a++) for (let b = 0; b < a; b++) {
      expect(Math.max(...tones[a].map((v, i) => Math.abs(v - tones[b][i]))), `${a + 1} and ${b + 1}`).toBeGreaterThan(0.05);
    }
    const turned = spectrum(await play(1, 60, (s) => s.synth.setParam('wave', 3)));
    expect(turned[1]).toBeCloseTo(0.5, 1);
  });

  it('follow the pitch bend', async () => {
    const bent = await play(3, 60, (s) => { void s.send({ type: 'pitchBend', value: 8192 }); });
    expect(Math.abs(centsOff(bent, hz(62)))).toBeLessThanOrEqual(3);
  });

  it('survive a sample that is loaded under a held note, and leave that sample whole', async () => {
    const s = await start();
    s.synth.setParam('wave', 3);
    s.synth.triggerAttack(60, 0, 1);
    s.render(0.1);
    await s.send({ type: 'loadSample', data: sineSample() });
    expect(Math.abs(centsOff(s.render(0.5)[0], hz(60)))).toBeLessThanOrEqual(3);
    s.release();
    s.render(0.1);
    s.synth.setParam('wave', 0);
    s.synth.triggerAttack(60, 0, 1);
    s.render(0.1);
    expect(Math.abs(centsOff(s.render(0.5)[0], 441))).toBeLessThanOrEqual(1); // sent without a rate of its own: 44100 Hz is C-4
  });
});

describe('the loaded sample of the Casio FZ', () => {
  /** The sound is this note: in tune within 2 cents, and most of its energy is there. */
  const expectNote = (sound: Float32Array, f: number, rate = RATE) => {
    const off = centsOff(sound, f, rate), share = level(sound, f, rate) / rms(sound);
    console.log(`[sample] ${f.toFixed(1)} Hz at ${rate}: ${off} cents, share ${share.toFixed(2)}`);
    expect(share).toBeGreaterThan(0.5); // 0.71 is a pure sine
    expect(Math.abs(off)).toBeLessThanOrEqual(2);
  };

  it.each([44100, 48000, 96000])('plays C-4 in tune at an output rate of %i Hz', async (rate) => {
    const { synth, render } = await start('FZ', FZSynth, 'MAMEFZPCM', rate);
    synth.triggerAttack(60, 0, 1);
    render(0.1);
    expectNote(render(1)[0], hz(60), rate);
  });

  it('plays the keys 24 to 119 in tune', async () => {
    for (const note of [24, 36, 48, 72, 84, 95, 96, 97, 108, 119]) {
      const { synth, render } = await start();
      synth.triggerAttack(note, 0, 1);
      render(0.1);
      expectNote(render(1)[0], hz(note));
    }
  });

  it('follows pitch bend and slides, up and down and back', async () => {
    const { synth, render, send } = await start();
    synth.triggerAttack(60, 0, 1);
    for (const [bend, note] of [[8192, 62], [-8192, 58], [0, 60]]) {
      await send({ type: 'pitchBend', value: bend });
      render(0.05);
      expectNote(render(0.5)[0], hz(note));
    }
    for (const note of [67, 53]) {
      synth.setFrequency(hz(note));
      render(0.05);
      expectNote(render(0.5)[0], hz(note));
    }
  });

  // 0.1 s at 500 Hz, then 0.1 s at 1500 Hz
  const twoTones = () => Int16Array.from({ length: 9600 }, (_, i) => Math.round(24000 * Math.sin((2 * Math.PI * (i < 4800 ? 500 : 1500) * i) / RATE))).buffer;
  it.each([['Off', 0, [500, 1500, 0]], ['Forward', 1, [500, 1500, 500]], ['Reverse', 2, [1500, 500, 1500]]] as const)('Loop %s holds for every note', async (_name, mode, tones) => {
    const { synth, render, release, send } = await start();
    await send({ type: 'loadSample', data: twoTones(), sampleRate: RATE, baseNote: 60 });
    synth.setParam('loop_mode', mode);
    for (let note = 0; note < 2; note++) {
      synth.triggerAttack(60, 0, 1);
      const heard = tones.map(() => {
        render(0.02);
        const part = render(0.056)[0];
        render(0.02);
        if (rms(part) < 1e-4) return 0;
        return level(part, 500) > level(part, 1500) ? 500 : 1500;
      });
      expect(heard, `note ${note + 1}`).toEqual(tones);
      release();
      render(0.1);
    }
  });
});

describe('the built-in waves', () => {
  // Digest of the output of public/mame/FZ.wasm at commit c96789b404
  it('sound sample for sample as before the loaded sample was put in tune', async () => {
    const { createHash } = await import('node:crypto');
    const digest = createHash('sha256');
    for (let wave = 1; wave <= 11; wave++) for (const note of [24, 60, 108]) {
      const { synth, render, release, send } = await start();
      synth.setParam('wave', wave);
      synth.setParam('loop_mode', wave % 3);
      synth.triggerAttack(note, 0, 1);
      digest.update(new Uint8Array(render(0.1)[0].buffer));
      await send({ type: 'pitchBend', value: 3000 });
      digest.update(new Uint8Array(render(0.1)[0].buffer));
      release();
      digest.update(new Uint8Array(render(0.05)[0].buffer));
    }
    const got = digest.digest('hex');
    console.log(`[digest] ${got}`);
    expect(got).toBe('03432683c1f2742a179d536421c113849c092ed90940b3fe01bcb4af27997fc2');
  });
});

// @vitest-environment node
/**
 * Controls that moved on the panel and changed nothing in the sound: pitch bend of the TIA and the KS0164, the KS0164
 * attack and release, the ZSG-2 attack and release, the Apple Sound Chip envelope, the TMS5220 chirp type, the ES5503 oscillator mode, the K054539 reverb. Each case drives the real synth class into its real worklet and shipped WASM.
 * The MSM5232 reverb, the SP0250 filter mix and the CZ-101 stereo width had no function on the chip and are gone from the panel.
 */
import { describe, expect, it, vi } from 'vitest';

vi.mock('@/utils/audio-context', () => ({
  getDevilboxAudioContext: () => ({ currentTime: 0, createGain: () => ({ connect: () => {}, gain: { value: 1 } }) }),
}));
import { startWorklet, stereoOutputs } from '@/engine/__tests__/workletHarness';
import { CHIP_SYNTH_DEFS, resolveChipParameters } from '@constants/chipParameters';
import { MAME_CHIP_PRESETS } from '@constants/mameChipPresets';
import { migrateAscEnvelope, migrateKs0164Release, migrateZsg2Envelope } from '@/lib/persistence/migrations';
import { MAMEBaseSynth } from '@engine/mame/MAMEBaseSynth';
import { ASCSynth } from '@engine/asc/ASCSynth';
import { CZ101Synth } from '@engine/cz101/CZ101Synth';
import { ES5503Synth } from '@engine/es5503/ES5503Synth';
import { K054539Synth } from '@engine/k054539/K054539Synth';
import { KS0164Synth } from '@engine/ks0164/KS0164Synth';
import { MSM5232Synth } from '@engine/msm5232/MSM5232Synth';
import { SP0250Synth } from '@engine/sp0250/SP0250Synth';
import { TIASynth } from '@engine/tia/TIASynth';
import { TMS5220Synth } from '@engine/tms5220/TMS5220Synth';
import { TMS5220_VOICE_PRESETS } from '@engine/tms5220/voicePresets';
import { ZSG2Synth } from '@engine/zsg2/ZSG2Synth';

const RATE = 48000;
const hz = (note: number) => 440 * 2 ** ((note - 69) / 12);
const cents = (a: number, b: number) => 1200 * Math.log2(a / b);
const rms = (s: Float32Array) => Math.sqrt(s.reduce((sum, v) => sum + v * v, 0) / s.length);

vi.spyOn(MAMEBaseSynth.prototype as unknown as { initSynth(): void }, 'initSynth').mockImplementation(() => {});

interface Played {
  triggerAttack(note: number, time?: number, velocity?: number): void;
  setFrequency(freq: number): void;
  setParam(key: string, value: number): void;
  setTextParam(key: string, value: string): void;
}

/** A ROM with one looped sine of 64 samples: descriptor (start, loop, end, flags, base note), then big-endian words. */
function ks0164Rom(): object {
  const length = 8192, start = 0x8100, end = start + length * 2;
  const data = new Uint8Array(end + 4);
  data.set([0, start >> 8, start & 255, 0, start >> 8, start & 255, end >> 16, (end >> 8) & 255, end & 255, 2, 60], 0x8000);
  const view = new DataView(data.buffer);
  for (let i = 0; i < length; i++) view.setInt16(start + i * 2, Math.round(20000 * Math.sin((2 * Math.PI * i) / 64)));
  return { type: 'loadROM', offset: 0, size: data.length, data: data.buffer };
}

async function start(chip: string, Synth: new () => object, setup: object[] = []) {
  const { proc, send } = await startWorklet('mame', chip, (js) => js.replaceAll('import.meta.url', '"file:///chip.js"'));
  for (const message of setup) await send(message);
  const synth = Object.assign(new Synth(), {
    _isReady: true, romLoaded: true, workletNode: { port: { postMessage: (m: unknown) => { void send(m); } } },
  }) as unknown as Played;
  const render = (samples = RATE / 4) => {
    const sound = new Float32Array(samples - (samples % 128));
    for (let i = 0; i < sound.length; i += 128) {
      const out = stereoOutputs(1);
      proc.process([], out);
      sound.set(out[0][0], i);
    }
    return sound;
  };
  const release = (note: number) => send({ type: 'noteOff', note });
  return { synth, render, release, chip: proc.synth as { setSampleRate?(rate: number): void } };
}

/** Pitch by autocorrelation: the first lag about as good as the best one. */
function pitch(sound: Float32Array): number {
  const s = sound.subarray(4000, 9300);
  const match: number[] = [];
  for (let lag = 40; lag < 1200; lag++) {
    let both = 0, a = 0, b = 0;
    for (let i = 0; i < 4000; i++) { both += s[i] * s[i + lag]; a += s[i] ** 2; b += s[i + lag] ** 2; }
    match[lag] = both / Math.sqrt(a * b || 1);
  }
  const best = Math.max(...match.slice(41, 1199));
  expect(best).toBeGreaterThan(0.5);
  let lag = 41;
  while (!(match[lag] > best * 0.97 && match[lag] >= match[lag - 1] && match[lag] >= match[lag + 1])) lag++;
  const [l, m, r] = [match[lag - 1], match[lag], match[lag + 1]];
  return RATE / (lag + (l - r) / (2 * (l - 2 * m + r) || 1));
}

describe('pitch bend', () => {
  it.each<[string, new () => object, object[]]>([['TIA', TIASynth, []], ['KS0164', KS0164Synth, [ks0164Rom()]]])('bends a held note of the %s up, down and back', async (chip, Synth, setup) => {
    const { synth, render } = await start(chip, Synth, setup);
    synth.triggerAttack(60, 0, 1);
    const rest = pitch(render());
    const moved = [2, -2, 0].map((semitones) => { synth.setFrequency(hz(60 + semitones)); return cents(pitch(render()), rest); });
    console.log(`[bend] ${chip} rest ${rest.toFixed(1)} Hz, cents ${moved.map((c) => c.toFixed(1)).join(' ')}`);
    expect(Math.abs(moved[0] - 200)).toBeLessThan(8);
    expect(Math.abs(moved[1] + 200)).toBeLessThan(8);
    expect(Math.abs(moved[2])).toBeLessThan(8);
  });
});

describe('KS0164 attack', () => {
  const play = async (attack: number) => {
    const { synth, render } = await start('KS0164', KS0164Synth, [ks0164Rom()]);
    synth.setParam('attack', attack);
    synth.triggerAttack(60, 0, 1);
    return render();
  };
  it('fades the note in over the time on the knob', async () => {
    const at = (s: Float32Array, ms: number) => rms(s.subarray((ms - 5) * 48, (ms + 5) * 48));
    const plain = await play(0), slow = await play(0.1);
    const parts = [10, 50, 90, 150].map((ms) => at(slow, ms) / at(plain, ms));
    console.log(`[attack] ${parts.map((p) => p.toFixed(3)).join(' ')}`);
    [0.1, 0.5, 0.9, 1].forEach((level, i) => expect(Math.abs(parts[i] - level)).toBeLessThan(0.03));
  });
  it('starts at 0: the sample begins at once, as it always did', async () => {
    expect(resolveChipParameters('MAMEKS0164', undefined).attack).toBe(0);
    const first = (await play(0)).subarray(0, 480);
    expect(rms(first)).toBeGreaterThan(0.001);
  });
});

describe('KS0164 release', () => {
  /** Samples from the note's end to the last sound. */
  const tail = async (release: number | undefined, rate = RATE) => {
    const { synth, render, release: off, chip } = await start('KS0164', KS0164Synth, [ks0164Rom()]);
    if (rate !== RATE) chip.setSampleRate!(rate);
    if (release !== undefined) synth.setParam('release', release);
    synth.triggerAttack(60, 0, 1);
    render(RATE / 10);
    await off(60);
    return render(RATE * 1.5).reduce((last, v, i) => (v !== 0 ? i + 1 : last), 0);
  };
  /** Before schema 34 the knob was the level lost per sample. Knob value and samples to silence, measured in the build of then. */
  const BEFORE = [[0.0001, 9999], [0.0005, 1999], [0.002, 499], [0.01, 99], [0.05, 19]];
  it('an old song is as long as it was, with its converted value', async () => {
    const now: number[] = [];
    for (const [knob] of BEFORE) now.push(await tail((migrateKs0164Release({ synthType: 'MAMEKS0164', parameters: { release: knob } })).parameters.release));
    console.log(`[release] samples ${now.join(' ')}`);
    expect(now).toEqual(BEFORE.map(([, samples]) => samples));
  });
  it('is a time in seconds at every output rate, and a higher knob is a longer release', async () => {
    const times: number[] = [];
    for (const seconds of [0.01, 0.1, 1]) {
      const [at48, at96] = [await tail(seconds) / 48000, await tail(seconds, 96000) / 96000];
      times.push(at48);
      expect(Math.abs(at48 / seconds - 1)).toBeLessThan(0.02);
      if (seconds < 0.5) expect(Math.abs(at96 / seconds - 1)).toBeLessThan(0.02);
    }
    console.log(`[release] ms ${times.map((t) => (t * 1000).toFixed(1)).join(' ')}`);
    expect(times).toEqual([...times].sort((a, b) => a - b));
  });
  it('the factory presets, and a chip that was sent nothing, end a note as fast as the presets always did', async () => {
    const presets = MAME_CHIP_PRESETS.filter((p) => p.synthType === 'MAMEKS0164');
    expect(presets.length).toBeGreaterThan(0);
    const lengths = [await tail(undefined)];
    for (const { parameters } of presets) lengths.push(await tail(resolveChipParameters('MAMEKS0164', parameters).release as number));
    for (const samples of lengths) expect(Math.abs(samples - 499)).toBeLessThanOrEqual(2);
  });
});

describe('ZSG-2 attack and release', () => {
  /** Made-up sample blocks, a square wave: the chip's own ROM is not needed. */
  const blocks = () => ({ type: 'loadROM', data: Uint32Array.from({ length: 0x10000 }, (_, i) => (i & 16 ? 0x7f7f7f0f : 0x81818101)).buffer });
  const play = async (params: Record<string, number>, rate = RATE) => {
    const chip = await start('ZSG2', ZSG2Synth, [blocks()]);
    if (rate !== RATE) chip.chip.setSampleRate!(rate);
    for (const [key, value] of Object.entries(params)) chip.synth.setParam(key, value);
    chip.synth.triggerAttack(60, 0, 1);
    return chip;
  };
  /** Samples from the note's end to the last sound. */
  const tail = async (params: Record<string, number>, rate?: number) => {
    const { render, release } = await play(params, rate);
    render(RATE / 10);
    await release(60);
    return render(RATE * 1.5).reduce((last, v, i) => (v !== 0 ? i + 1 : last), 0);
  };
  /** Before schema 36 the knob was the level lost per sample. Knob value and samples to silence, measured in the build of then. */
  const BEFORE = [[0.0001, 256], [0.0005, 256], [0.002, 256], [0.004, 246], [0.01, 99], [0.05, 19]];
  it('an old song ends its notes as fast as it did, with its converted value', async () => {
    const now: number[] = [];
    for (const [release] of BEFORE) now.push(await tail(migrateZsg2Envelope({ synthType: 'MAMEZSG2', parameters: { release } }).parameters));
    console.log(`[zsg2 release] samples ${now.join(' ')}`);
    now.forEach((samples, i) => expect(Math.abs(samples - BEFORE[i][1])).toBeLessThanOrEqual(4));
  });
  it('the release is a time in seconds at every output rate, and a higher knob is a longer release', async () => {
    const times: number[] = [];
    for (const release of [0.01, 0.1, 1]) {
      const [at48, at96] = [await tail({ release }) / 48000, await tail({ release }, 96000) / 96000];
      times.push(at48);
      expect(Math.abs(at48 / release - 1)).toBeLessThan(0.02);
      if (release < 0.5) expect(Math.abs(at96 / release - 1)).toBeLessThan(0.02);
    }
    console.log(`[zsg2 release] ms ${times.map((t) => (t * 1000).toFixed(1)).join(' ')}`);
    expect(times).toEqual([...times].sort((a, b) => a - b));
  });
  it('the attack fades the note in over the time on the knob', async () => {
    const at = (s: Float32Array, ms: number) => rms(s.subarray((ms - 5) * 48, (ms + 5) * 48));
    const [plain, slow] = [(await play({ attack: 0.0002 })).render(), (await play({ attack: 0.1 })).render()];
    const parts = [10, 50, 90, 150].map((ms) => at(slow, ms) / at(plain, ms));
    console.log(`[zsg2 attack] ${parts.map((p) => p.toFixed(3)).join(' ')}`);
    [0.1, 0.5, 0.9, 1].forEach((level, i) => expect(Math.abs(parts[i] - level)).toBeLessThan(0.03));
  });
  it('the factory presets, and a chip that was sent nothing, end a note as fast as they always did', async () => {
    const presets = MAME_CHIP_PRESETS.filter((p) => p.synthType === 'MAMEZSG2');
    expect(presets.length).toBeGreaterThan(0);
    const lengths = [await tail({})];
    for (const { parameters } of presets) lengths.push(await tail({ release: resolveChipParameters('MAMEZSG2', parameters).release as number }));
    for (const samples of lengths) expect(Math.abs(samples - 256)).toBeLessThanOrEqual(3);
  });
});

describe('Apple Sound Chip envelope', () => {
  const lastSound = (s: Float32Array) => s.reduce((last, v, i) => (v !== 0 ? i + 1 : last), 0);
  const play = async (params: Record<string, number>, rate = RATE) => {
    const chip = await start('ASC', ASCSynth);
    if (rate !== RATE) (chip.chip as { initialize?(rate: number): void }).initialize!(rate);
    for (const [key, value] of Object.entries(params)) chip.synth.setParam(key, value);
    chip.synth.triggerAttack(60, 0, 1);
    return chip;
  };
  /** Samples from the note's end to the last sound. */
  const tail = async (params: Record<string, number>, rate?: number) => {
    const { render, release } = await play(params, rate);
    render(4864);
    await release(60);
    return lastSound(render(RATE * 1.5));
  };
  const FAST = 1 / 4800;
  /** Samples a stage takes. Attack and decay: a note without sustain, so the sound ends with the decay. */
  const stage = async (key: string, value: number, rate?: number) =>
    key === 'release' ? tail({ release: value }, rate) : lastSound((await play({ sustain: 0, attack: FAST, decay: FAST, [key]: value }, rate)).render(RATE * 1.5));
  /** Before schema 37 the knobs were the level per sample. Knob value and samples of the stage, measured in the build of then. */
  const KNOBS = [0, 0.0001, 0.0005, 0.002, 0.01, 0.05, 0.1, 0.3, 1];
  const BEFORE: Record<string, number[]> = {
    attack: [10009, 10009, 2009, 510, 110, 29, 19, 19, 19],
    decay: [10009, 10009, 2009, 510, 110, 29, 19, 19, 19],
    release: [7999, 7999, 1599, 400, 80, 15, 7, 7, 7],
  };
  it.each(Object.keys(BEFORE))('the %s of an old song is as long as it was, with its converted value', async (key) => {
    const now: number[] = [];
    for (const knob of KNOBS) now.push(await stage(key, migrateAscEnvelope({ synthType: 'MAMEASC', parameters: { [key]: knob } }).parameters[key]));
    console.log(`[asc ${key}] samples ${now.join(' ')}`);
    now.forEach((samples, i) => expect(Math.abs(samples - BEFORE[key][i])).toBeLessThanOrEqual(1));
  });
  it.each(Object.keys(BEFORE))('a higher %s knob is a longer time, the same at every output rate', async (key) => {
    const times: number[] = [];
    for (const seconds of [0.002, 0.02, 0.2]) {
      const [at48, at96] = [await stage(key, seconds) / 48000, await stage(key, seconds, 96000) / 96000];
      times.push(at48);
      expect(Math.abs(at96 / at48 - 1)).toBeLessThan(0.06);
    }
    console.log(`[asc ${key}] ms ${times.map((t) => (t * 1000).toFixed(1)).join(' ')}`);
    expect(times[1] / times[0]).toBeGreaterThan(5);
    expect(times[2] / times[1]).toBeGreaterThan(5);
  });
  it('the panel start values and the eight built-in sounds end a note as fast as they always did', async () => {
    const { attack, decay, release } = resolveChipParameters('MAMEASC', undefined) as Record<string, number>;
    const lengths = [await tail({ attack, decay, release })];
    for (let program = 0; program < 8; program++) {
      const { chip, synth, render, release: off } = await start('ASC', ASCSynth);
      (chip as { programChange?(program: number): void }).programChange!(program);
      synth.triggerAttack(60, 0, 1);
      render(4864);
      await off(60);
      lengths.push(lastSound(render()));
    }
    console.log(`[asc start values and sounds] samples ${lengths.join(' ')}`);
    lengths.forEach((samples, i) => expect(Math.abs(samples - [7, 800, 199, 100, 350, 149, 900, 149, 850][i])).toBeLessThanOrEqual(1));
  });
});

describe('Apple Sound Chip waves', () => {
  /** Second and third harmonic against the first, of a held C-4 past its attack. */
  const harmonics = (sound: Float32Array) => {
    const level = (freq: number) => {
      let [re, im] = [0, 0];
      sound.forEach((v, i) => { re += v * Math.cos((2 * Math.PI * freq * i) / RATE); im += v * Math.sin((2 * Math.PI * freq * i) / RATE); });
      return Math.hypot(re, im);
    };
    return [2, 3].map((n) => level(hz(60) * n) / level(hz(60)));
  };
  const SHAPES: Record<string, number[]> = { Sine: [0, 0], Triangle: [0, 1 / 9], Saw: [1 / 2, 1 / 3], Square: [0, 1 / 3], 'Pulse 25%': [Math.SQRT1_2, 1 / 3] };
  const hear = async (choose: (chip: Awaited<ReturnType<typeof start>>) => void) => {
    const chip = await start('ASC', ASCSynth);
    choose(chip);
    chip.synth.setParam('sustain', 1);
    chip.synth.triggerAttack(60, 0, 1);
    chip.render(12800);
    return harmonics(chip.render(RATE / 2));
  };
  const near = (heard: number[], shape: number[]) => heard.forEach((v, i) => expect(Math.abs(v - shape[i])).toBeLessThan(0.04));

  it.each(Object.keys(SHAPES))('the panel choice %s plays that wave', async (label) => {
    const { value } = CHIP_SYNTH_DEFS.MAMEASC.parameters.find((p) => p.key === 'waveform')!.options!.find((o) => o.label === label)!;
    near(await hear(({ synth }) => synth.setParam('waveform', value)), SHAPES[label]);
  });
  it.each([['Flute', 'Sine'], ['Square Lead', 'Square']])('the program of the preset ASC %s plays the wave %s', async (preset, label) => {
    const program = MAME_CHIP_PRESETS.find((p) => p.name === `ASC ${preset}`)!.parameters!._program as number;
    near(await hear(({ chip }) => (chip as { programChange?(program: number): void }).programChange!(program)), SHAPES[label]);
  });
});

describe('TMS5220 excitation', () => {
  const sing = async (params: Record<string, number>) => {
    const { synth, render } = await start('TMS5220', TMS5220Synth);
    synth.setTextParam('vowelSequence', 'AA');
    synth.setParam('vowelLoopSingle', 1);
    for (const [key, value] of Object.entries(params)) synth.setParam(key, value);
    synth.triggerAttack(60, 0, 1);
    return render();
  };
  it('the chirp type changes the sound of the voice and not its pitch', async () => {
    const [toy, later, saved] = [await sing({ chirp_type: 0 }), await sing({ chirp_type: 1 }), await sing({ chirp_type: 2 })];
    const difference = rms(toy.map((v, i) => v - later[i])) / rms(toy);
    console.log(`[chirp] level ${rms(toy).toFixed(4)} ${rms(later).toFixed(4)} difference ${difference.toFixed(3)}`);
    expect(difference).toBeGreaterThan(0.1);
    expect(Math.abs(cents(pitch(later), pitch(toy)))).toBeLessThan(10);
    expect(saved).toEqual(later); // songs hold 2, the choice once named "TI99"
  });
  it('the pitch knob moves the voice: a lower index is a higher voice', async () => {
    const [low, middle, high] = [pitch(await sing({ pitch_index: 38 })), pitch(await sing({ pitch_index: 32 })), pitch(await sing({ pitch_index: 24 }))];
    console.log(`[pitch index] ${low.toFixed(1)} ${middle.toFixed(1)} ${high.toFixed(1)}`);
    expect(high).toBeGreaterThan(middle * 1.1);
    expect(low).toBeLessThan(middle / 1.1);
  });
  it('every voice preset picks a chirp the panel offers', () => {
    const offered = CHIP_SYNTH_DEFS.MAMETMS5220.parameters.find((p) => p.key === 'chirp_type')!.options!.map((o) => o.value);
    for (const preset of TMS5220_VOICE_PRESETS) expect(offered).toContain(preset.params.chirp_type ?? 0);
  });
});

describe('ES5503 oscillator mode', () => {
  const [FREE_RUN, ONE_SHOT, SYNC_AM, SWAP] = [0, 1, 2, 3];
  const play = async (mode: number, notes = [60]) => {
    const chip = await start('ES5503', ES5503Synth);
    chip.synth.setParam('osc_mode', mode);
    for (const note of notes) chip.synth.triggerAttack(note, 0, 1);
    return chip;
  };
  const difference = (a: Float32Array, b: Float32Array) => rms(a.map((v, i) => v - b[i])) / rms(b);

  it('one shot plays the wave once and stops', async () => {
    const [once, held] = [(await play(ONE_SHOT)).render(), (await play(FREE_RUN)).render()];
    const last = once.reduce((at, v, i) => (v !== 0 ? i : at), -1);
    console.log(`[one shot] sounds for ${last} samples, one cycle is ${(RATE / hz(60)).toFixed(0)}`);
    expect(Math.abs(last - RATE / hz(60))).toBeLessThan(10);
    expect(once.subarray(0, 150)).toEqual(held.subarray(0, 150));
    expect(rms(held.subarray(RATE / 8))).toBeGreaterThan(0.01);
  });
  it('sync and swap are two other sounds, and both hold as long as the note', async () => {
    const free = (await play(FREE_RUN)).render();
    for (const mode of [SYNC_AM, SWAP]) {
      const { render, release } = await play(mode);
      const sound = render();
      console.log(`[mode ${mode}] level ${rms(sound).toFixed(4)} of ${rms(free).toFixed(4)}, difference ${difference(sound, free).toFixed(3)}`);
      expect(difference(sound, free)).toBeGreaterThan(0.2);
      expect(rms(sound.subarray(RATE / 8))).toBeGreaterThan(0.01);
      await release(60);
      render(RATE);
      expect(rms(render())).toBe(0);
    }
  });
  it('no note hangs and no pair is left behind after more notes than the chip has pairs', async () => {
    const { synth, render, release } = await play(SWAP, Array.from({ length: 24 }, (_, i) => 48 + i));
    render();
    for (let i = 0; i < 24; i++) await release(48 + i);
    render(RATE);
    expect(rms(render())).toBe(0);
    synth.setParam('osc_mode', FREE_RUN);
    synth.triggerAttack(60, 0, 1);
    expect(difference(render(), (await play(FREE_RUN)).render())).toBeLessThan(0.01);
  });
});

describe('K054539 reverb', () => {
  const play = async (reverb: number) => {
    const { synth, render, release } = await start('K054539', K054539Synth, [{ type: 'loadROM', offset: 0, size: 4096, data: new ArrayBuffer(4096) }]);
    synth.setParam('reverb_enable', reverb);
    synth.triggerAttack(60, 0, 1);
    const held = render(RATE / 20);
    await release(60);
    return { held, tail: render(RATE / 2) };
  };
  it('repeats the note after it ends, and only when switched on', async () => {
    const [off, on] = [await play(0), await play(1)];
    const echo = on.tail.map((v, i) => v - off.tail[i]);
    console.log(`[reverb] echo ${rms(echo).toFixed(4)} from sample ${echo.findIndex((v) => v !== 0) + off.held.length}, dry note ${rms(off.held).toFixed(4)}`);
    expect(on.held).toEqual(off.held);
    expect(rms(echo.subarray(0, 9600))).toBeGreaterThan(rms(off.held) * 0.1);
    expect(rms(echo.subarray(RATE / 2 - 4800))).toBeLessThan(rms(off.held) * 0.01); // one echo, no feedback
  });
});

describe('controls the chip has no function for', () => {
  it('the CZ-101 has one voice output: it offers no stereo width, and a song that saved one still loads', () => {
    expect(CHIP_SYNTH_DEFS.CZ101.parameters.map((p) => p.key)).not.toContain('stereo_width');
    const posted: unknown[] = [];
    const synth = Object.assign(new CZ101Synth(), { _isReady: true, workletNode: { port: { postMessage: (m: unknown) => posted.push(m) } } }) as unknown as Played;
    synth.setParam('stereo_width', 0.7);
    expect(posted).toEqual([]);
  });
  it.each<[string, string, new () => object]>([['MAMEMSM5232', 'reverb', MSM5232Synth], ['MAMESP0250', 'filter_mix', SP0250Synth]])('%s offers no %s, and a song that saved one still loads', (type, key, Synth) => {
    expect(CHIP_SYNTH_DEFS[type].parameters.map((p) => p.key)).not.toContain(key);
    const posted: unknown[] = [];
    const synth = Object.assign(new Synth(), { _isReady: true, workletNode: { port: { postMessage: (m: unknown) => posted.push(m) } } }) as unknown as Played;
    synth.setParam(key, 0.7);
    expect(posted).toEqual([]);
    synth.setParam('volume', 0.7);
    expect(posted).toHaveLength(1);
  });
});

describe('the MSM5232 panel', () => {
  const play = async (knobs: Record<string, number>, notes = [60], release = false) => {
    const { synth, render, release: noteOff } = await start('MSM5232', MSM5232Synth);
    for (const [key, value] of Object.entries({ ...resolveChipParameters('MAMEMSM5232', {}), ...knobs })) synth.setParam(key, value);
    for (const note of notes) synth.triggerAttack(note, 0, 1);
    const held = render();
    if (!release) return held;
    for (const note of notes) await noteOff(note);
    return render();
  };
  const difference = (a: Float32Array, b: Float32Array) => rms(a.map((v, i) => v - b[i])) / Math.max(rms(a), rms(b));
  const both = { voice_assign: 3 }; // one key sounds in both groups
  const rows: [string, Record<string, number>, Record<string, number>][] = [
    ...[1, 2].flatMap((group) => [16, 8, 4, 2].flatMap((foot): [string, Record<string, number>, Record<string, number>][] => [
      [`group${group}_foot_${foot}`, both, { [`group${group}_foot_${foot}`]: 0 }],
      [`group${group}_level_${foot}`, both, { [`group${group}_level_${foot}`]: 0.2 }],
    ])),
    ['group2_attack_rate', { ...both, attack_rate: 0 }, { group2_attack_rate: 7 }],
    ['group2_decay_rate', { ...both, attack_rate: 0, arm_mode: 0, decay_rate: 0 }, { group2_decay_rate: 15 }],
    ['group2_arm_mode', { ...both, attack_rate: 0, decay_rate: 0 }, { group2_arm_mode: 0 }],
    ['group1_noise', both, { group1_noise: 1 }],
    ['group2_noise', both, { group2_noise: 1 }],
    ['solo_8', both, { solo_8: 1 }],
    ['solo_16', both, { solo_16: 1 }],
    ['voice_assign', {}, { voice_assign: 2 }],
  ];
  it('has a row here for every knob one group has', () => {
    const shared = ['volume', 'feet_mix', 'attack_rate', 'decay_rate', 'noise_enable', 'stereo_width', 'arm_mode'];
    expect(rows.map(([key]) => key).sort()).toEqual(CHIP_SYNTH_DEFS.MAMEMSM5232.parameters.map((p) => p.key).filter((key) => !shared.includes(key)).sort());
  });
  it.each(rows)('%s changes the sound', async (_key, base, change) => {
    expect(difference(await play(base), await play({ ...base, ...change }))).toBeGreaterThan(0.03);
  });
  it('switches feet to the same sound as the matching Feet Mix choice', async () => {
    const feet = { group1_foot_16: 0, group1_foot_4: 0, group1_foot_2: 0 };
    expect(difference(await play(feet), await play({ feet_mix: 2 }))).toBe(0);
  });
  it('falls silent on release when a key plays both groups', async () => {
    const tail = await play({ ...both, arm_mode: 0, solo_8: 1 }, [60, 64], true);
    expect(rms(tail.subarray(-4800))).toBeLessThan(0.02 * rms(await play(both, [60, 64])));
  });
});

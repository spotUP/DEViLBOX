// @vitest-environment node
/**
 * Five MAME chip synths played their default sound far from the note: C352 and YMF271 octaves too low, ICS2115 with
 * its 8-bit wave read as 16-bit, RF5C400 silent, and RolandSA below the hum of its idle parts. Each case drives the
 * real synth class into its real worklet and shipped WASM, and measures the sound that comes out.
 */
import { describe, expect, it, vi } from 'vitest';

vi.mock('@/utils/audio-context', () => ({
  getDevilboxAudioContext: () => ({ currentTime: 0, createGain: () => ({ connect: () => {}, gain: { value: 1 } }) }),
}));
import { startWorklet, stereoOutputs } from '@/engine/__tests__/workletHarness';
import { MAMEBaseSynth } from '@engine/mame/MAMEBaseSynth';
import { ASCSynth } from '@engine/asc/ASCSynth';
import { C352Synth } from '@engine/c352/C352Synth';
import { ICS2115Synth } from '@engine/ics2115/ICS2115Synth';
import { K054539Synth } from '@engine/k054539/K054539Synth';
import { RF5C400Synth } from '@engine/rf5c400/RF5C400Synth';
import { RolandSASynth } from '@engine/roland_sa/RolandSASynth';
import { SWP00Synth } from '@engine/swp00/SWP00Synth';
import { instrumentOffsetDb } from '@engine/factories/volumeNormalization';
import '@engine/registry/sdk/mame';
import { CHIP_SYNTH_DEFS } from '@/constants/chipParameters';
import { YMF271Synth } from '@engine/ymf271/YMF271Synth';

const RATE = 48000;
const hz = (note: number) => 440 * 2 ** ((note - 69) / 12);
const cents = (a: number, b: number) => 1200 * Math.log2(a / b);
const rms = (s: Float32Array) => Math.sqrt(s.reduce((sum, v) => sum + v * v, 0) / s.length);

vi.spyOn(MAMEBaseSynth.prototype as unknown as { initSynth(): void }, 'initSynth').mockImplementation(() => {});

interface Played { triggerAttack(note: number, time?: number, velocity?: number): void; triggerRelease(): void; setFrequency(freq: number): void }

async function start<T extends object>(chip: string, Synth: new () => T, setup: object[] = []) {
  const { proc, send } = await startWorklet('mame', chip, (js) => js.replaceAll('import.meta.url', '"file:///chip.js"'));
  for (const message of setup) await send(message);
  const synth = Object.assign(new Synth(), {
    _isReady: true, workletNode: { port: { postMessage: (m: unknown) => { void send(m); } } },
  }) as unknown as T & Played;
  const render = () => {
    const sound = new Float32Array(RATE / 2 - (RATE / 2) % 128);
    for (let i = 0; i < sound.length; i += 128) {
      const out = stereoOutputs(1);
      proc.process([], out);
      sound.set(out[0][0], i);
    }
    return sound;
  };
  return { synth, render, proc };
}

/** Without the wait for the minimum gate time, which runs on the wall clock. */
function release(synth: Played) {
  (synth as unknown as { heldNotes: Map<number, { wallTime: number }> }).heldNotes.forEach((key) => { key.wallTime = 0; });
  synth.triggerRelease();
}

/** The low partials only: high ones fold back between the samples and hide the period. */
function lowPass(sound: Float32Array): Float32Array {
  const s = sound.slice();
  for (let pass = 0; pass < 4; pass++) for (let i = 0, y = 0; i < s.length; i++) { y += 0.06 * (s[i] - y); s[i] = y; }
  return s.subarray(4000);
}
function matchAt(s: Float32Array, lag: number): number {
  let both = 0, a = 0, b = 0;
  for (let i = 0; i < 4000; i++) { both += s[i] * s[i + lag]; a += s[i] ** 2; b += s[i + lag] ** 2; }
  return both / Math.sqrt(a * b || 1);
}
const withoutOffset = (s: Float32Array) => { const mean = s.reduce((a, v) => a + v, 0) / s.length; return s.map((v) => v - mean); };

/** Pitch by autocorrelation: the first good period, then the same one 32 periods on for a fine reading. */
function pitch(sound: Float32Array): number {
  const s = withoutOffset(lowPass(sound));
  const match: number[] = [];
  for (let lag = 40; lag < 1200; lag++) match[lag] = matchAt(s, lag);
  const best = Math.max(...match.slice(41, 1199));
  expect(best).toBeGreaterThan(0.5);
  let lag = 41;
  while (lag < 1198 && !(match[lag] > best * 0.8 && match[lag] >= match[lag - 1] && match[lag] >= match[lag + 1])) lag++;
  let period = lag;
  for (const periods of [4, 32]) {
    if (period * periods + 4000 > s.length - lag) break;
    const middle = Math.round(period * periods), reach = Math.ceil(lag / 3);
    let far = middle;
    for (let l = middle - reach; l <= middle + reach; l++) if (matchAt(s, l) > matchAt(s, far)) far = l;
    period = far / periods;
  }
  return RATE / period;
}

const rom = (data: Uint8Array | Int16Array, more: object = { offset: 0 }) => ({ type: 'loadROM', data: data.buffer, size: data.byteLength, ...more });
const rolandRoms = (sample: (i: number) => number) => [0, 1, 2].map((romId) => rom(Int16Array.from({ length: 0x10000 }, (_, i) => sample(i)), { romId }));
// The PCM chips are silent until a ROM is loaded
const CHIPS: Array<[string, new () => object, object[]]> = [
  ['C352', C352Synth, [rom(new Uint8Array(4096))]],
  ['ICS2115', ICS2115Synth, [rom(new Uint8Array(4096))]],
  ['K054539', K054539Synth, [rom(new Uint8Array(4096))]],
  ['RF5C400', RF5C400Synth, [rom(new Uint8Array(4096))]],
  ['RolandSA', RolandSASynth, rolandRoms(() => 0)],
  ['YMF271', YMF271Synth, []],
];
const NOTES: Array<[string, number]> = [['C-3', 48], ['A-3', 57], ['E-4', 64], ['C-5', 72]];

describe('the default sound of a MAME chip synth', () => {
  describe.each(CHIPS)('%s', (chip, Synth, setup) => {
    it.each(NOTES)('plays %s in tune', async (_name, note) => {
      const { synth, render } = await start(chip, Synth, setup);
      synth.triggerAttack(note, 0, 1);
      expect(Math.abs(cents(pitch(render()), hz(note)))).toBeLessThan(5);
    });

    it('slides to the target note', async () => {
      const { synth, render } = await start(chip, Synth, setup);
      synth.triggerAttack(57, 0, 1);
      synth.setFrequency(hz(64));
      expect(Math.abs(cents(pitch(render()), hz(64)))).toBeLessThan(5);
    });
  });

  it('RF5C400 goes silent when its note is released', async () => {
    const { synth, render } = await start('RF5C400', RF5C400Synth, [rom(new Uint8Array(4096))]);
    synth.triggerAttack(57, 0, 1);
    const note = rms(render());
    expect(note).toBeGreaterThan(0);
    release(synth);
    render();
    expect(rms(render())).toBeLessThan(note / 1000);
  });

  it('RolandSA plays a note above its idle parts, a hard one above a soft one, and lets it go', async () => {
    const { synth, render } = await start('RolandSA', RolandSASynth, rolandRoms((i) => Math.round(20000 * Math.sin(2 * Math.PI * i / 16))));
    const idle = rms(withoutOffset(render()));
    synth.triggerAttack(57, 0, 0.2);
    const soft = rms(withoutOffset(render()));
    release(synth);
    render();
    expect(rms(withoutOffset(render()))).toBeLessThanOrEqual(idle * 2); // both are 0 when a silent voice adds nothing
    synth.triggerAttack(57, 0, 1);
    const hard = rms(withoutOffset(render()));
    expect(soft).toBeGreaterThan(idle * 5);
    expect(hard).toBeGreaterThan(soft * 2);
  });

  it('YMF271 detune raises the pitch at 3, lowers it at 7, and does nothing at 0 and 4', async () => {
    const detuned = async (detune: number) => {
      const { synth, render } = await start('YMF271', YMF271Synth);
      for (let op = 0; op < 4; op++) synth.setOperatorDetune(op, detune);
      synth.triggerAttack(57, 0, 1);
      return pitch(render());
    };
    const plain = await detuned(0);
    expect(await detuned(4)).toBe(plain);
    // Table step 4 at this note: 4 * 44100 / 2^20 = 0.17 Hz
    expect(Math.abs(await detuned(3) - plain - 0.17)).toBeLessThan(0.08);
    expect(Math.abs(await detuned(7) - plain + 0.17)).toBeLessThan(0.08);
  });
});

describe('the YMF271 panel', () => {
  const knobs = CHIP_SYNTH_DEFS.MAMEYMF271.parameters.map((p) => [p.key, p.min ?? 0, p.max ?? 1] as [string, number, number]);
  // The order of YMF271Param in the C++
  const order = ['volume', 'algorithm', 'feedback', 'waveform', 'tl', 'ar', 'd1r', 'd2r', 'rr', 'd1l', 'multiple', 'detune', 'lfo_freq', 'lfo_wave', 'pms', 'ams'];

  it.each(knobs)('%s sets the value it shows at the bottom, in the middle and at the top', async (key, min, max) => {
    const { synth, proc } = await start('YMF271', YMF271Synth);
    const chip = (proc as unknown as { synth: { getParameter(id: number): number } }).synth;
    const middle = key === 'volume' ? 0.5 : Math.floor((min + max) / 2);
    for (const shown of [max, middle, min]) {
      synth.setParam(key, shown);
      expect(chip.getParameter(order.indexOf(key))).toBe(shown);
    }
  });
});

/** `cycles` square waves in `length` samples. */
const square = (length: number, cycles: number, high: number, low: number) => (i: number) => (Math.floor(i * cycles * 2 / length) % 2 ? low : high);
type ChipCalls = Record<string, (...args: Array<number | boolean>) => void>;
const chipOf = (proc: unknown) => (proc as { synth: ChipCalls }).synth;

// Two cycles where the default wave has one, at the very start of the ROM, and voice 0 set to play them
const ROM_VOICES: Array<[string, new () => object, Uint8Array | Int16Array, (chip: ChipCalls) => void, number]> = [
  ['C352', C352Synth, Uint8Array.from({ length: 4096 }, (_, i) => square(16, 2, 100, 156)(i)),
    (chip) => chip.configureVoice(0, 0, 0, 15, 0, 0, 2), 2 * hz(57)],
  ['ICS2115', ICS2115Synth, Uint8Array.from({ length: 4096 }, (_, i) => square(512, 2, 100, 156)(i)),
    (chip) => { for (const [reg, value] of [[2, 0], [3, 0], [4, 0x20], [5, 0], [0x11, 0]]) chip.writeRegister(0, reg, value); }, 2 * hz(57)],
  ['RF5C400', RF5C400Synth, Int16Array.from({ length: 4096 }, (_, i) => square(1024, 4, 0x4000, 0)(i)),
    (chip) => { for (const [reg, value] of [[0, 0], [1, 0], [3, 1023], [4, 0], [5, 1024]]) chip.writeRegister(0x400 + reg, value); }, 2 * hz(57)],
  // This chip plays a sample of its own at one step per output sample for A-4
  ['K054539', K054539Synth, Uint8Array.from({ length: 4096 }, (_, i) => (i === 512 ? 0x80 : square(512, 2, 100, 156)(i))),
    (chip) => chip.configureChannel(0, 0, 0, 0, true, false), RATE / 512],
];

describe('a ROM loaded into a PCM chip', () => {
  it.each(ROM_VOICES)('%s plays the first bytes of the ROM as they are in the file', async (chip, Synth, data, configure, expected) => {
    const { synth, render, proc } = await start(chip, Synth, [rom(data.slice())]);
    configure(chipOf(proc));
    synth.triggerAttack(57, 0, 1);
    expect(Math.abs(cents(pitch(render()), expected))).toBeLessThan(10);
  });

  it.each(ROM_VOICES)('%s keeps a voice on its own sample when the ROM is loaded after it', async (chip, Synth, data, configure, expected) => {
    const { synth, render, proc } = await start(chip, Synth);
    configure(chipOf(proc));
    const { port } = (synth as unknown as { workletNode: { port: { postMessage(m: unknown): void } } }).workletNode;
    port.postMessage(rom(data.slice()));
    await new Promise((done) => setTimeout(done, 0));
    synth.triggerAttack(57, 0, 1);
    expect(Math.abs(cents(pitch(render()), expected))).toBeLessThan(10);
  });
});

const SWP00_ROM = [rom(Int16Array.from({ length: 0x10000 }, (_, i) => Math.round(20000 * Math.sin(2 * Math.PI * i / 128))))];

describe('SWP00 with a ROM', () => {
  // C-4 plays the ROM at 44100 samples a second
  it.each([48, 57, 64, 72])('plays note %i in tune', async (note) => {
    const { synth, render } = await start('SWP00', SWP00Synth, SWP00_ROM);
    synth.triggerAttack(note, 0, 1);
    expect(Math.abs(cents(pitch(render()), 44100 / 128 * 2 ** ((note - 60) / 12)))).toBeLessThan(5);
  });
});

describe('note velocity', () => {
  const chips: typeof CHIPS = [...CHIPS.filter(([chip]) => chip !== 'RolandSA'), ['SWP00', SWP00Synth, SWP00_ROM]];
  const level = async (chip: string, Synth: new () => object, setup: object[], velocity: number) => {
    const { synth, render } = await start(chip, Synth, setup);
    synth.triggerAttack(57, 0, velocity);
    return rms(withoutOffset(render()));
  };
  const db = (value: number) => 20 * Math.log10(value);

  it.each(chips)('%s plays a harder key louder', async (chip, Synth, setup) => {
    const soft = await level(chip, Synth, setup, 0.2), middle = await level(chip, Synth, setup, 0.6), hard = await level(chip, Synth, setup, 1);
    expect(soft).toBeGreaterThan(0);
    expect(middle).toBeGreaterThan(soft * 1.2);
    expect(hard).toBeGreaterThan(middle * 1.2);
  });

  it('RF5C400 is about as loud as the other PCM chips', async () => {
    const heard: Record<string, number> = {};
    for (const [chip, Synth, setup] of chips) heard[chip] = db(await level(chip, Synth, setup, 1)) + instrumentOffsetDb(`MAME${chip}`);
    const others = ['C352', 'ICS2115', 'K054539'].map((chip) => heard[chip]);
    const middle = others.reduce((a, b) => a + b, 0) / others.length;
    expect(Math.abs(heard.RF5C400 - middle), JSON.stringify(heard)).toBeLessThan(4);
  });
});

describe('note off', () => {
  const chips: typeof CHIPS = [...CHIPS.filter(([chip]) => chip !== 'RolandSA'), ['ASC', ASCSynth, []]];

  it.each(chips)('%s releases the voice that plays the note and keeps the other', async (chip, Synth, setup) => {
    const alone = await start(chip, Synth, setup);
    alone.synth.triggerAttack(48, 0, 1);
    alone.render();
    const { synth, render } = await start(chip, Synth, setup);
    synth.triggerAttack(48, 0, 1);
    synth.triggerAttack(64, 0, 1);
    release(synth);
    render();
    const left = withoutOffset(render()), wanted = withoutOffset(alone.render());
    expect(rms(wanted)).toBeGreaterThan(0);
    expect(Math.abs(cents(pitch(left), pitch(wanted)))).toBeLessThan(5);
    expect(Math.abs(rms(left) / rms(wanted) - 1)).toBeLessThan(0.05);
  });
});

describe('a knob set before the note', () => {
  it('YMF271 Total Level holds for the next note', async () => {
    const { synth, render } = await start('YMF271', YMF271Synth);
    synth.setParam('tl', 8);
    synth.triggerAttack(57, 0, 1);
    const loud = rms(withoutOffset(render()));
    release(synth);
    render();
    synth.setParam('tl', 60);
    synth.triggerAttack(57, 0, 1);
    expect(rms(withoutOffset(render()))).toBeLessThan(loud / 8);
  });

  it('YMF271 starts at the Total Level the panel shows', async () => {
    const { proc } = await start('YMF271', YMF271Synth);
    const shown = CHIP_SYNTH_DEFS.MAMEYMF271.parameters.find((p) => p.key === 'tl')?.default;
    expect((proc as unknown as { synth: { getParameter(id: number): number } }).synth.getParameter(4)).toBe(shown);
  });

  it('SWP00 Cutoff holds for the next note', async () => {
    const level = async (cutoff: number) => {
      const { synth, render } = await start('SWP00', SWP00Synth, SWP00_ROM);
      synth.setParam('filter_cutoff', cutoff);
      synth.triggerAttack(84, 0, 1);
      return rms(withoutOffset(render()));
    };
    // The knob moves the low byte of the filter value only, so the change is small
    expect(Math.abs(await level(0) / await level(1) - 1)).toBeGreaterThan(0.01);
  });
});

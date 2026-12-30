/**
 * EFFECT-CHAIN-COST 2026-12-30: parts that hand every sample through unchanged at their present setting were rendered
 * all the same: EQ bands at 0 dB, the separation matrix at 100 %, the voice delay of every channel strip at 0 s, a unity
 * gain in front of every filter. They are out of the path now and join when they are asked for. The sound must be the
 * same samples at rest and after they have joined, and the switch itself must not click.
 */
import { beforeAll, describe, expect, it } from 'vitest';
import { installRealWebAudio } from '@/test/audio/realWebAudio';
import { EFFECT_RAMP_TIME } from '../tone/SynthParameterUpdates';
import { countChromePull, installChromePullCensus } from '@/test/audio/chromePullCensus';

let Tone: typeof import('tone');
let createEq3Bands: typeof import('../factories/eq3Bands')['createEq3Bands'];
let createFilterEffect: typeof import('../factories/dbGainFilter')['createFilterEffect'];
let Separation: typeof import('../StereoSeparationNode');
let getSendBusManager: typeof import('../SendBusManager')['getSendBusManager'];
let RestingDelay: typeof import('../tone/RestingDelay')['RestingDelay'];

beforeAll(async () => {
  installRealWebAudio();
  installChromePullCensus();
  Tone = await import('tone');
  ({ createEq3Bands } = await import('../factories/eq3Bands'));
  ({ createFilterEffect } = await import('../factories/dbGainFilter'));
  Separation = await import('../StereoSeparationNode');
  ({ getSendBusManager } = await import('../SendBusManager'));
  ({ RestingDelay } = await import('../tone/RestingDelay'));
}, 300_000);

const RATE = 48000;
/** A joined part adds what it changes to a wire; the sum rounds in the last bit of a sample (-130 dB). */
const LAST_BIT = 3.2e-7;
type Node = import('tone').ToneAudioNode;
interface Part { input: Node; output: Node }
type Move<P> = [at: number, does: (part: P) => void];
interface Rendered { out: Float32Array[]; kinds: string[] }

/** Noise, or a sine for hearing clicks, through a part while `moves` are made. `kinds`: what Chrome would render at rest. */
async function render<P>(make: () => P, ends: (part: P) => Part, moves: Move<P>[] = [], signal: 'noise' | 'sine' = 'noise'): Promise<Rendered> {
  const raw = new OfflineAudioContext(2, RATE, RATE);
  const outer = Tone.getContext();
  Tone.setContext(new Tone.Context({ context: raw as unknown as AudioContext, lookAhead: 0 }));
  try {
    const part = make();
    const { input, output } = ends(part);
    const buffer = raw.createBuffer(2, RATE, RATE);
    let seed = 5;
    for (const c of [0, 1]) buffer.getChannelData(c).forEach((_, i, d) => {
      seed = (seed * 16807) % 2147483647;
      d[i] = signal === 'noise' ? seed / 2147483647 - 0.5 : 0.5 * Math.sin((2 * Math.PI * 200 * i) / RATE + c);
    });
    const source = new AudioBufferSourceNode(raw, { buffer });
    source.start();
    Tone.connect(source, input);
    Tone.connect(output, raw.destination);
    const kinds = countChromePull(raw).byMaker.flatMap(([maker, n]) => Array.from({ length: n }, () => maker.split(' ')[0]));
    for (const [at, does] of moves) void raw.suspend(at).then(() => { does(part); return raw.resume(); });
    const audio = await raw.startRendering();
    return { out: [audio.getChannelData(0).slice(), audio.getChannelData(1).slice()], kinds };
  } finally {
    Tone.setContext(outer);
  }
}

function largestDifference(a: Rendered, b: Rendered): number {
  let largest = 0, peak = 0;
  a.out.forEach((d, c) => d.forEach((v, i) => { largest = Math.max(largest, Math.abs(v - b.out[c][i])); peak = Math.max(peak, Math.abs(v)); }));
  expect(peak).toBeGreaterThan(0.1);
  return largest;
}
const count = (r: Rendered, kind: string) => r.kinds.filter((k) => k === kind).length;

const EQ = { low: 0, mid: 0, high: 2, lowFrequency: 300, highFrequency: 9000 };
type Bands = import('tone').BiquadFilter[];
/** All three bands always in the path, as before. */
const everyBand = () => {
  const input = new Tone.Gain(1);
  const bands: Bands = [
    new Tone.BiquadFilter({ type: 'peaking', frequency: 300, gain: 0, Q: 0.5 }),
    new Tone.BiquadFilter({ type: 'peaking', frequency: Math.sqrt(300 * 9000), gain: 0, Q: 0.7 }),
    new Tone.BiquadFilter({ type: 'peaking', frequency: 9000, gain: 2, Q: 0.5 }),
  ];
  input.chain(...bands);
  return { input: input as Node, output: bands[2] as Node, bands };
};
const eqInUse = () => {
  const eq = createEq3Bands(EQ);
  return { input: eq as Node, output: eq as Node, bands: (eq as unknown as { _eq3Filters: Bands })._eq3Filters };
};

describe('an EQ band at 0 dB', () => {
  it('is not rendered, and the sound is the same samples', async () => {
    const before = await render(everyBand, (p) => p);
    const now = await render(eqInUse, (p) => p);
    expect(count(before, 'BiquadFilter')).toBe(3);
    expect(count(now, 'BiquadFilter')).toBe(1);
    expect(largestDifference(before, now)).toBe(0);
  });

  it('joins without a jump when a knob turns it up, the way the parameter engine moves it', async () => {
    const moves: Move<{ bands: Bands }>[] = [
      [0.2, (p) => p.bands[1].gain.rampTo(9, EFFECT_RAMP_TIME)],
      [0.3, (p) => p.bands[1].frequency.rampTo(700, EFFECT_RAMP_TIME)],
      [0.4, (p) => p.bands[0].gain.rampTo(-6, EFFECT_RAMP_TIME)],
      [0.6, (p) => p.bands[1].gain.rampTo(0, EFFECT_RAMP_TIME)],
      [0.8, (p) => p.bands[1].gain.rampTo(4, EFFECT_RAMP_TIME)],
    ];
    const difference = largestDifference(await render(everyBand, (p) => p, moves), await render(eqInUse, (p) => p, moves));
    console.info(`EQ bands joining: largest difference ${difference}`);
    // -60 dB, as for a turned mix knob (plainCrossFadeSoundsTheSame): a band that joins has no past samples to work on, so
    // the first milliseconds of its first ramp differ a little. Every later move is the same samples.
    expect(difference).toBeLessThan(1e-3);
  });

  it('set at once instead of ramped, differs for a moment only (nothing in the app does this)', async () => {
    const moves: Move<{ bands: Bands }>[] = [[0.4, (p) => { p.bands[0].gain.value = -6; }]];
    const before = await render(everyBand, (p) => p, moves), now = await render(eqInUse, (p) => p, moves);
    const tail = (r: Rendered) => ({ ...r, out: r.out.map((d) => d.slice(0.45 * RATE)) });
    console.info(`EQ band set at once: largest difference ${largestDifference(before, now)}`);
    expect(largestDifference(tail(before), tail(now))).toBeLessThan(1e-6);
  });

  it('an EQ with every band at 0 is a wire', async () => {
    const flat = await render(() => createEq3Bands({ ...EQ, high: 0 }), (eq) => ({ input: eq, output: eq }));
    expect(count(flat, 'BiquadFilter')).toBe(0);
    expect(largestDifference(flat, await render(() => new Tone.Gain(1), (g) => ({ input: g, output: g })))).toBe(0);
  });
});

describe('the filter effect', () => {
  const series = (n: number) => {
    const input = new Tone.Gain(1);
    const output = new Tone.Gain(1);
    Tone.connectSeries(input, ...Array.from({ length: n }, () => new Tone.BiquadFilter({ type: 'lowpass', frequency: 900, Q: 2, gain: 0 })), output);
    return { input: input as Node, output: output as Node };
  };
  it.each([[-12, 1], [-48, 3]])('at %i dB has one gain less and the same samples', async (rolloff, stages) => {
    const before = await render(() => series(stages), (p) => p);
    const now = await render(() => createFilterEffect({ type: 'lowpass', frequency: 900, Q: 2, rolloff }), (f) => f);
    expect(count(before, 'Gain') - count(now, 'Gain')).toBe(1);
    expect(largestDifference(before, now)).toBe(0);
  });
  it('keeps its input when the rolloff changes', async () => {
    const make = () => createFilterEffect({ type: 'lowpass', frequency: 900, Q: 2, rolloff: -12 });
    const changed = await render(make, (f) => f, [[0.3, (f) => f.setRolloff(-48)], [0.6, (f) => f.setRolloff(-12)]]);
    const still = await render(make, (f) => f);
    const window = (r: Rendered, from: number, to: number) => ({ ...r, out: r.out.map((d) => d.slice(from * RATE, to * RATE)) });
    expect(largestDifference(window(changed, 0.3, 0.6), window(still, 0.3, 0.6))).toBeGreaterThan(0.01);
    expect(largestDifference(window(changed, 0.7, 1), window(still, 0.7, 1))).toBeLessThan(1e-6);
  });
});

describe('the separation matrix at 100 %', () => {
  /** The matrix always in the path, as before. */
  const matrix = () => {
    const raw = Tone.getContext().rawContext;
    const input = new Tone.Gain(1);
    input.channelCount = 2;
    input.channelCountMode = 'explicit';
    const output = new Tone.Gain(1);
    const split = raw.createChannelSplitter(2);
    const merge = raw.createChannelMerger(2);
    const [ll, lr, rl, rr] = Array.from({ length: 4 }, () => raw.createGain());
    Tone.connect(input, split);
    split.connect(ll, 0); split.connect(lr, 0); split.connect(rl, 1); split.connect(rr, 1);
    ll.connect(merge, 0, 0); rl.connect(merge, 0, 0); lr.connect(merge, 0, 1); rr.connect(merge, 0, 1);
    Tone.connect(merge, output);
    const setSeparation = (percent: number) => {
      const g = Separation.computeStereoGains(percent);
      ll.gain.value = g.gainLL; rr.gain.value = g.gainRR; lr.gain.value = g.gainLR; rl.gain.value = g.gainRL;
    };
    setSeparation(100);
    return { input: input as Node, output: output as Node, setSeparation };
  };
  const real = () => {
    const node = new Separation.StereoSeparationNode();
    return { input: node.inputTone as Node, output: node.outputTone as Node, setSeparation: (p: number) => node.setSeparation(p) };
  };
  it('is not rendered, and joins and leaves with the same sound as if it had always been there', async () => {
    const rest = await render(real, (p) => p);
    expect(count(rest, 'ChannelSplitter')).toBe(0);
    expect(count(rest, 'Gain')).toBe(2);
    const moves: Move<{ setSeparation(p: number): void }>[] =
      [[0.2, (p) => p.setSeparation(20)], [0.4, (p) => p.setSeparation(180)], [0.6, (p) => p.setSeparation(100)], [0.8, (p) => p.setSeparation(0)]];
    expect(largestDifference(await render(matrix, (p) => p), rest)).toBe(0);
    expect(largestDifference(await render(matrix, (p) => p, moves), await render(real, (p) => p, moves))).toBeLessThan(LAST_BIT);
  });
});

describe('the voice delay of a channel strip', () => {
  const resting = (seconds: number) => () => {
    const input = new Tone.Gain(1), output = new Tone.Gain(1);
    return { input: input as Node, output: output as Node, hold: new RestingDelay(input, output, seconds, 1) };
  };
  const toneDelay = (seconds: number) => () => {
    const input = new Tone.Gain(1), output = new Tone.Gain(1);
    input.chain(new Tone.Delay({ delayTime: seconds, maxDelay: 1 }), output);
    return { input: input as Node, output: output as Node };
  };
  it('at 0 s is a wire, and set before the sound starts it is a plain delay', async () => {
    const rest = await render(resting(0), (p) => p);
    expect(count(rest, 'Delay')).toBe(0);
    expect(largestDifference(await render(toneDelay(0), (p) => p), rest)).toBe(0);
    expect(largestDifference(await render(toneDelay(0.1), (p) => p), await render(resting(0.1), (p) => p))).toBeLessThan(LAST_BIT);
  });

  it('comes in and leaves without a click, and holds the sound back in between', async () => {
    const moves: Move<{ hold: InstanceType<typeof RestingDelay> }>[] =
      [[0.2, (p) => { p.hold.delayTime.value = 0.1; }], [0.6, (p) => { p.hold.delayTime.value = 0; }]];
    const moved = (await render(resting(0), (p) => p, moves, 'sine')).out[0];
    const dry = (await render(resting(0), (p) => p, [], 'sine')).out[0];
    const step = (d: Float32Array) => d.reduce((most, v, i) => (i ? Math.max(most, Math.abs(v - d[i - 1])) : 0), 0);
    // The sine's own largest step, and what a 5 ms fade adds to it. A hard switch steps up to 0.5.
    expect(step(moved)).toBeLessThan(step(dry) * 1.2 + 0.5 / (0.005 * RATE));
    const at = (d: Float32Array, seconds: number) => d[Math.round(seconds * RATE)];
    // The direct sound plays on until the delayed one is there.
    expect(at(moved, 0.25)).toBeCloseTo(at(dry, 0.25), 5);
    for (const t of [0.4, 0.5]) expect(at(moved, t)).toBeCloseTo(at(dry, t - 0.1), 5);
    for (const t of [0.75, 0.9]) expect(at(moved, t)).toBe(at(dry, t));
  });
});

describe('nothing clicks or drops out when a part comes back in while a song plays', () => {
  type Live = Part & { away(): void; back(): void };
  const PARTS: Record<string, () => Live> = {
    'an EQ band': () => {
      const eq = eqInUse();
      return { ...eq, away: () => { eq.bands[1].gain.rampTo(6, EFFECT_RAMP_TIME); }, back: () => { eq.bands[1].gain.rampTo(0, EFFECT_RAMP_TIME); } };
    },
    'the separation, one step of its knob': () => {
      const node = new Separation.StereoSeparationNode();
      return { input: node.inputTone, output: node.outputTone, away: () => node.setSeparation(99), back: () => node.setSeparation(100) };
    },
    'the strip delay': () => {
      const input = new Tone.Gain(1), output = new Tone.Gain(1), hold = new RestingDelay(input, output, 0, 1);
      return { input, output, away: () => { hold.delayTime.value = 0.05125; }, back: () => { hold.delayTime.value = 0; } };
    },
    'a send': () => {
      const input = new Tone.Gain(1), output = new Tone.Gain(1);
      const sends = getSendBusManager();
      sends.init(output);
      input.connect(output);
      sends.attachSource('strip', 0, input);
      return { input, output, away: () => sends.setSendLevel(0, 0, 0.5), back: () => sends.setSendLevel(0, 0, 0) };
    },
  };
  // A click is a jump between two samples. The sine alone bends by A*w^2 a sample; a cut at 0.5 bends by up to 0.5, a
  // 5 ms fade by 0.5 / 240 = 0.002 at its corners. Gap: no 2.7 ms block may be quiet (200 Hz: half a wave is 2.5 ms).
  const bend = (d: Float32Array) => { let most = 0; for (let i = 9600; i < d.length; i++) most = Math.max(most, Math.abs(d[i] - 2 * d[i - 1] + d[i - 2])); return most; };
  const quietest = (d: Float32Array) => { let least = 1; for (let i = 9600; i + 256 <= d.length; i += 128) { let peak = 0; for (let k = i; k < i + 256; k++) peak = Math.max(peak, Math.abs(d[k])); least = Math.min(least, peak); } return least; };

  it.each(Object.keys(PARTS))('%s', async (name) => {
    const still = await render(PARTS[name], (p) => p, [], 'sine');
    const moved = await render(PARTS[name], (p) => p, [[0.3, (p) => p.away()], [0.6, (p) => p.back()], [0.8, (p) => p.away()]], 'sine');
    expect(largestDifference(still, moved), 'the move is heard').toBeGreaterThan(1e-3);
    moved.out.forEach((d, c) => {
      console.info(`${name}, ${c ? 'right' : 'left'}: bend ${bend(d).toFixed(5)} (still ${bend(still.out[c]).toFixed(5)}), quietest block ${quietest(d).toFixed(3)}`);
      expect(bend(d)).toBeLessThan(0.01);
      expect(quietest(d)).toBeGreaterThan(0.3);
    });
  });
});

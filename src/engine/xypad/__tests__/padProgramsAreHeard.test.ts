/**
 * "Most effects do nothing" and "the glitch break preset silences the music" (owner, 2026-12-23).
 *
 * Every pad program and every factory preset, rendered offline through the shipped nodes: each must
 * make the change its label promises along X and along Y, echoes and clouds must play on top of the
 * music at its full level, everything else in its place, and nothing may fall silent while music plays.
 */
import { describe, it, expect, beforeAll, vi } from 'vitest';
import { renderPads, padSlot, RATE, type Lane } from './padRig';
import { drumLoop, lowpass, rmsDb, sine } from '@/test/audio/masterChainRig';
import { PAD_PROGRAMS, type PadSlot } from '@/lib/xypad/padPrograms';
import { DEFAULT_PAD_SETS, DEFAULT_PAD_SLOTS } from '@/stores/useXyPadStore';

type Sound = Float32Array;
type Spot = readonly [x: number, y: number];
const SPOTS: Spot[] = [[0, 0], [1, 0], [0, 1], [1, 1], [0.5, 0.5]];
const TOUCH = 1.5;
const CEILING = 0.89;
const key = (name: string, x: number, y: number): string => `${name} ${x},${y}`;
const s = (seconds: number): number => Math.round(seconds * RATE);

const minus = (a: Sound, b: Sound, shift = 0): Sound => a.map((v, i) => v - (b[i - shift] ?? 0)) as Sound;
const high = (a: Sound): Sound => minus(a, lowpass(a, 1000));
/** The quietest 100 ms. */
const quietest = (a: Sound, from: number, to: number): number => {
  let low = Infinity;
  for (let i = s(from); i + s(0.1) <= s(to); i += s(0.1)) low = Math.min(low, rmsDb(a, i, i + s(0.1)));
  return low;
};
const peak = (a: Sound): number => a.reduce((top, v) => Math.max(top, Math.abs(v)), 0);
/** Level of one frequency, in dB. */
const tone = (a: Sound, hz: number, from: number, to: number): number => {
  let re = 0, im = 0;
  for (let i = s(from); i < s(to); i++) { const ph = (2 * Math.PI * hz * i) / RATE; re += a[i] * Math.cos(ph); im += a[i] * Math.sin(ph); }
  return 20 * Math.log10((2 * Math.hypot(re, im)) / (s(to) - s(from)) + 1e-12);
};

const music = drumLoop(4);
const quiet = music.map((v) => v * 0.25) as Sound;
const SETS = [...DEFAULT_PAD_SETS, { name: 'First slots', slots: DEFAULT_PAD_SLOTS }];

/** Renders lanes of [name, slots, spot], at most 30 to a context, into `into`. */
async function render(jobs: [string, PadSlot[], Spot][], sound: Sound, touch: number, into: Map<string, Sound>): Promise<void> {
  for (let at = 0; at < jobs.length; at += 30) {
    const part = jobs.slice(at, at + 30);
    const lanes: Lane[] = part.map(([, slots, [x, y]]) => ({ slots, x, y }));
    const { out, errors } = await renderPads(lanes, sound, touch);
    expect(errors).toEqual([]);
    part.forEach(([name, , [x, y]], i) => into.set(key(name, x, y), out[i]));
  }
}

const drums = new Map<string, Sound>();
beforeAll(async () => {
  await render(PAD_PROGRAMS.flatMap((p) => SPOTS.map((spot): [string, PadSlot[], Spot] => [p.id, [padSlot(p.id)], spot])), music, TOUCH, drums);
}, 300_000);
const at = (id: string, x: number, y: number): Sound => drums.get(key(id, x, y))!;

describe('every pad program', () => {
  const from = s(TOUCH + 0.1);

  it.each(PAD_PROGRAMS.map((p) => p.id))('%s is heard, moves with X and with Y, and stays under the ceiling', (id) => {
    expect(rmsDb(minus(at(id, 0.5, 0.5), music), from), 'against the music').toBeGreaterThan(-45);
    expect(rmsDb(minus(at(id, 0, 1), at(id, 1, 1)), from), 'X').toBeGreaterThan(-45);
    const side = id === 'dubEcho' ? 0 : 1; // at 800 ms its three heads take up to 2.4 s: no repeat comes round in this rendering
    expect(rmsDb(minus(at(id, side, 0), at(id, side, 1)), from), 'Y').toBeGreaterThan(-45);
    for (const [x, y] of SPOTS) {
      expect(peak(at(id, x, y).subarray(from))).toBeLessThanOrEqual(CEILING + 1e-4);
      if (id === 'tapeStop' && y === 1) continue; // a stopped tape is silent: that is the promise
      if (id === 'highPass' && x === 1) continue; // nothing of a kick is left above 8 kHz
      expect(quietest(at(id, x, y), TOUCH + 0.1, 4), `${x},${y}`).toBeGreaterThan(-50);
    }
  });

  it('low pass takes the highs, high pass takes the lows, resonance does not jump in level', () => {
    expect(rmsDb(high(at('lowPass', 0, 0)), from)).toBeLessThan(rmsDb(high(at('lowPass', 1, 0)), from) - 5);
    // The peak is turned down as it grows (lift), so the top of Y is a colour and not a louder filter.
    expect(Math.abs(rmsDb(at('lowPass', 0, 1), from) - rmsDb(at('lowPass', 0, 0), from))).toBeLessThan(4);
    // And it is a resonance: the cutoff (80 Hz) grows against what lies an octave under it.
    const grows = (hz: number): number => tone(at('lowPass', 0, 1), hz, TOUCH + 0.1, 4) - tone(at('lowPass', 0, 0), hz, TOUCH + 0.1, 4);
    expect(grows(80) - grows(40)).toBeGreaterThan(6);
    expect(rmsDb(lowpass(at('highPass', 1, 0), 200), from)).toBeLessThan(rmsDb(lowpass(music, 200), from) - 40);
  });

  it('loops the length in beats that the label names', () => {
    for (const [id, beats] of [['stutter', 0.125], ['loopRoll', 0.5], ['reverse', 0.5]] as const) {
      const out = at(id, 0, 0);
      const len = s(beats / 2); // 120 beats per minute
      expect(rmsDb(minus(out, out, len), s(TOUCH + 0.1) + len), id).toBeLessThan(-50);
      expect(rmsDb(minus(out, out, len >> 1), s(TOUCH + 0.1) + len), id).toBeGreaterThan(-35);
    }
  });

  it('stops the tape in the time the label names', () => {
    expect(rmsDb(at('tapeStop', 1, 1), s(TOUCH + 0.25))).toBeLessThan(-80);
    expect(rmsDb(at('tapeStop', 0, 1), s(TOUCH + 0.25), s(TOUCH + 1))).toBeGreaterThan(-30);
    expect(rmsDb(at('tapeStop', 0, 1), s(TOUCH + 2.2))).toBeLessThan(-80);
  });

  it('crushes more with fewer bits, and dirt does not turn the music down', () => {
    // Against the music through the program's own low pass (7 kHz, one Web Audio stage, Q 0.5 dB), so
    // that what is measured is the crushing and not that filter's phase.
    const w = (2 * Math.PI * 7000) / RATE, alpha = Math.sin(w) / (2 * Math.pow(10, 0.5 / 20)), a0 = 1 + alpha;
    const b0 = (1 - Math.cos(w)) / 2 / a0, a1 = (-2 * Math.cos(w)) / a0, a2 = (1 - alpha) / a0;
    const soft = new Float32Array(music.length);
    for (let i = 2; i < music.length; i++) soft[i] = b0 * (music[i] + 2 * music[i - 1] + music[i - 2]) - a1 * soft[i - 1] - a2 * soft[i - 2];
    const crushed = (x: number): number => rmsDb(minus(at('bitCrusher', x, 1), soft), from);
    expect(crushed(1)).toBeGreaterThan(crushed(0) + 3);
    for (const [x, y] of SPOTS) expect(rmsDb(at('tapeDirt', x, y), from)).toBeGreaterThan(rmsDb(music, from) - 5);
  });

  it('moves a tone to the pitch the label names', async () => {
    const hz = 1000;
    const out = new Map<string, Sound>();
    const corners: Spot[] = [[0, 0], [1, 0], [0, 1], [1, 1]];
    await render(['frequencyShifter', 'halfSpeed', 'ringModulator', 'grainCloud', 'tapeDirt'].flatMap((id) =>
      corners.map((spot): [string, PadSlot[], Spot] => [id, [padSlot(id)], spot])), sine(hz, -20, 4), TOUCH, out);
    const loudest = (id: string, x: number, y: number, choices: number[]): number => {
      const levels = choices.map((f) => tone(out.get(key(id, x, y))!, f, 3, 4));
      return choices[levels.indexOf(Math.max(...levels))];
    };
    const choices = [250, 500, 1000, 1500, 2000, 3000, 5000];
    expect(loudest('frequencyShifter', 0, 1, choices), 'shift down').toBe(500);
    expect(loudest('frequencyShifter', 1, 1, choices), 'shift up').toBe(1500);
    expect(loudest('halfSpeed', 1, 1, choices)).toBe(500);
    expect([3000, 5000]).toContain(loudest('ringModulator', 1, 1, choices));
    // The cloud lies over the tone: an octave down at the bottom, an octave up at the top.
    const cloud = (y: number, f: number): number => tone(out.get(key('grainCloud', 1, y))!, f, 3, 3.1);
    expect(cloud(0, 500)).toBeGreaterThan(cloud(1, 500) + 10);
    expect(cloud(1, 2000)).toBeGreaterThan(cloud(0, 2000) + 10);
    // Wow bends the pitch: less of the tone stays exactly where it was.
    expect(tone(out.get(key('tapeDirt', 0, 0))!, hz, 2, 4)).toBeGreaterThan(tone(out.get(key('tapeDirt', 1, 0))!, hz, 2, 4) + 1);
  }, 120_000);
});

describe('what plays on top of the music and what replaces it', () => {
  // One hit, 20 ms of noise, one second in: what follows it is the effect's own.
  const hit = new Float32Array(RATE * 4);
  for (let i = 0, seed = 1; i < s(0.02); i++) { seed = (seed * 16807) % 2147483647; hit[s(1) + i] = (seed / 2147483647 - 0.5) * 0.4; }
  /** How much of the hit itself is in the output: 1 = at full level, once. */
  const share = (a: Sound): number => {
    let ab = 0, bb = 0;
    for (let i = s(1); i < s(1.02); i++) { ab += a[i] * hit[i]; bb += hit[i] * hit[i]; }
    return ab / bb;
  };
  const out = new Map<string, Sound>();
  // Bank programs and pad synths are sound sources, not effects on the music: the drum test above and xyPadWorklet.test.ts hear them.
  // The pump is a worklet of the pad too, but an effect.
  const effects = PAD_PROGRAMS.filter((p) => !p.worklet || p.worklet === 'xy-pad-pump');
  const adding = effects.filter((p) => p.adds).map((p) => p.id).filter((id) => id !== 'tapeEcho');
  beforeAll(async () => {
    const jobs = adding.flatMap((id) => ([[0, 1], [1, 1], [0.5, 0.5]] as Spot[]).map((spot): [string, PadSlot[], Spot] => [id, [padSlot(id)], spot]));
    jobs.push(['filter then echo', [padSlot('lowPass'), padSlot('dubEcho')], [0, 0.5]]);
    jobs.push(['echo then echo', [padSlot('dubEcho'), padSlot('springReverb')], [0.5, 0.5]]);
    jobs.push(['half depth', [padSlot('dubEcho', 0.5)], [0.5, 0.5]]);
    jobs.push(['half filter', [padSlot('lowPass', 0.5)], [0, 0]]);
    await render(jobs, hit, 0.5, out);
    // The dub echo takes its wow rate and its reverb from Math.random, so two echoes are never the same
    // echo: 0.5 to 1 dB apart on this hit. Depth is measured on one echo, built twice from the same draws.
    for (const [name, depth] of [['one echo', 1], ['one echo at half depth', 0.5], ['one echo again', 1]] as const) {
      let seed = 1;
      const dice = vi.spyOn(Math, 'random').mockImplementation(() => (seed = (seed * 16807) % 2147483647) / 2147483647);
      try { await render([[name, [padSlot('dubEcho', depth)], [0.5, 0.5]]], hit, 0.5, out); } finally { dice.mockRestore(); }
    }
  }, 180_000);
  const of = (name: string, x: number, y: number): Sound => out.get(key(name, x, y))!;

  it('says so in the table: echoes, reverb and cloud add, the rest replace', () => {
    expect(PAD_PROGRAMS.filter((p) => p.worklet && !p.looper && !effects.includes(p)).every((p) => p.adds)).toBe(true);
    expect(effects.filter((p) => p.adds).map((p) => p.id)).toEqual(['tapeEcho', 'dubEcho', 'springReverb', 'grainCloud', 'cloudsGranular', 'cloudsStretch', 'cloudsDelay', 'cloudsSpectral',
      'beatDelay', 'reverseDelay', 'singleEcho', 'brokenEcho', 'delayReverb', 'hallReverb', 'plateReverb', 'shimmerReverb']);
  });

  it.each(adding)('%s keeps the music at full level, once, and plays on after it', (id) => {
    for (const [x, y] of [[0, 1], [1, 1], [0.5, 0.5]] as Spot[]) {
      expect(share(of(id, x, y)), `${x},${y}`).toBeGreaterThan(0.85);
      expect(share(of(id, x, y)), `${x},${y}`).toBeLessThan(1.15);
      // Short grains may all miss one single hit; the drum test above hears them.
      if (id !== 'grainCloud' || x > 0) expect(rmsDb(of(id, x, y), s(1.03), s(2.5)), `${x},${y}`).toBeGreaterThan(-60);
    }
  });

  it('repeats later with a longer delay time and rings longer with more decay', () => {
    const early = (x: number): number => rmsDb(of('dubEcho', x, 1), s(1.03), s(1.2));
    expect(early(0)).toBeGreaterThan(early(1) + 10);
    const late = (x: number): number => rmsDb(of('springReverb', x, 1), s(2), s(3));
    expect(late(1)).toBeGreaterThan(late(0) + 10);
  });

  it('keeps a filter in front of an echo filtering, and two echoes at one times the music', () => {
    expect(share(of('filter then echo', 0, 0.5))).toBeLessThan(0.1);
    expect(share(of('echo then echo', 0.5, 0.5))).toBeGreaterThan(0.85);
    expect(share(of('echo then echo', 0.5, 0.5))).toBeLessThan(1.15);
  });

  it('turns the echo down with Depth and not the music; a filter at half Depth lets half through', () => {
    expect(share(of('half depth', 0.5, 0.5))).toBeGreaterThan(0.85);
    const tail = (name: string): number => rmsDb(of(name, 0.5, 0.5), s(1.03), s(2.5));
    console.log(`DEPTH two echoes ${(tail('dubEcho') - tail('half depth')).toFixed(2)} dB, one echo ${(tail('one echo') - tail('one echo at half depth')).toFixed(2)} dB,` +
      ` the same echo twice ${(tail('one echo') - tail('one echo again')).toFixed(2)} dB, two echoes at one depth ${(tail('dubEcho') - tail('one echo')).toFixed(2)} dB`);
    expect(tail('one echo') - tail('one echo again')).toBeCloseTo(0, 2);
    // Half the depth is half the echo: 6.02 dB, within 0.05.
    expect(tail('one echo') - tail('one echo at half depth')).toBeCloseTo(6.02, 1);
    expect(share(of('half filter', 0, 0))).toBeCloseTo(0.5, 1);
  });
});

describe('every factory preset', () => {
  const lanes = SETS.flatMap((set) => SPOTS.map((spot): [string, PadSlot[], Spot] => [set.name, set.slots, spot]));
  it.each([
    ['music', music, TOUCH],
    ['quiet music', quiet, TOUCH],
    ['music touched as it starts', music, 0.02],
  ] as const)('never falls silent: %s', async (_name, sound, touch) => {
    const out = new Map<string, Sound>();
    await render(lanes, sound, touch, out);
    const level = rmsDb(sound, s(touch + 0.1));
    for (const [name, , [x, y]] of lanes) {
      const played = out.get(key(name, x, y))!;
      const where = `${key(name, x, y)}`;
      expect(rmsDb(played, s(touch + 0.1)), where).toBeGreaterThan(level - 10);
      expect(quietest(played, touch + 0.1, 4), where).toBeGreaterThan(level - 25);
      expect(rmsDb(minus(played, sound), s(touch + 0.1)), `${where} against the music`).toBeGreaterThan(level - 25);
      expect(peak(played.subarray(s(touch + 0.1))), where).toBeLessThanOrEqual(CEILING + 1e-4);
    }
  }, 120_000);
});

/**
 * EFFECT-CHAIN-COST 2026-12-30: the dry/wet mix of every Tone effect ran a constant source, a wave shaper, a panner and
 * a splitter to work out two gains that stand still. The effects now carry the two gains themselves
 * (effects/plainCrossFade.ts). The sound must be the same, standing still and while the knob or a lane moves it.
 */
import { beforeAll, describe, expect, it } from 'vitest';
import { installRealWebAudio } from '@/test/audio/realWebAudio';
import { countChromePull, installChromePullCensus } from '@/test/audio/chromePullCensus';

let Tone: typeof import('tone');
let plain: typeof import('../plainCrossFade');
let createEffect: typeof import('@engine/factories/EffectFactory')['createEffect'];

beforeAll(async () => {
  installRealWebAudio();
  installChromePullCensus();
  Tone = await import('tone');
  plain = await import('../plainCrossFade');
  ({ createEffect } = await import('@engine/factories/EffectFactory'));
}, 300_000);

const RATE = 48000;
const SECONDS = 1;
type Wet = InstanceType<typeof import('tone').Signal>;
type Move = { at: number; does: (wet: Wet) => void };
type Render = [Float32Array, Float32Array];

function steps(ctx: OfflineAudioContext): AudioBufferSourceNode {
  const buffer = ctx.createBuffer(2, RATE * SECONDS, RATE);
  let seed = 11;
  for (const c of [0, 1]) buffer.getChannelData(c).forEach((_, i, d) => { seed = (seed * 16807) % 2147483647; d[i] = seed / 2147483647 - 0.5; });
  const source = new AudioBufferSourceNode(ctx, { buffer });
  source.start();
  return source;
}

/** Noise through a distortion, with Tone's own mix or the plain one, and `moves` made while it renders. */
async function render(usePlain: boolean, wet: number, moves: Move[] = []): Promise<Render> {
  const raw = new OfflineAudioContext(2, RATE * SECONDS, RATE);
  const outer = Tone.getContext();
  // Not Tone.OfflineContext: its clock stands at 0 when the graph is moved from outside, so every move would come too late.
  Tone.setContext(new Tone.Context({ context: raw as unknown as AudioContext, lookAhead: 0 }));
  try {
    const effect = new Tone.Distortion({ distortion: 0.6, wet });
    if (usePlain) expect(plain.withPlainCrossFade(effect)).toBe(true);
    Tone.connect(steps(raw), effect);
    Tone.connect(effect, raw.destination);
    for (const { at, does } of moves) void raw.suspend(at).then(() => { does(effect.wet as unknown as Wet); return raw.resume(); });
    const out = await raw.startRendering();
    return [out.getChannelData(0).slice(), out.getChannelData(1).slice()];
  } finally {
    Tone.setContext(outer);
  }
}

function differenceDb(a: Render, b: Render): number {
  let largest = 0, peak = 0;
  for (const c of [0, 1] as const) for (let i = 0; i < a[c].length; i++) {
    largest = Math.max(largest, Math.abs(a[c][i] - b[c][i]));
    peak = Math.max(peak, Math.abs(a[c][i]));
  }
  expect(peak).toBeGreaterThan(0.1);
  return 20 * Math.log10(largest / peak);
}

/** The last bit of a 32-bit sample: the panner and the plain gain round in another order. */
const LAST_BIT_DB = -130;

const MOVES: Record<string, Move[]> = {
  'a knob turn (rampTo)': [{ at: 0.2, does: (w) => w.rampTo(0.9, 0.05) }, { at: 0.22, does: (w) => w.rampTo(0.1, 0.05) }],
  'a value set at once': [{ at: 0.3, does: (w) => { w.value = 0; } }, { at: 0.6, does: (w) => { w.value = 1; } }],
  'a lane that schedules rows ahead': [0.1, 0.2, 0.3].map((at, i) => ({
    at,
    does: (w: Wet) => {
      const t = at + 0.15;
      w.cancelAndHoldAtTime(t);
      w.setValueAtTime(i * 0.3, t);
      if (i === 1) w.exponentialRampToValueAtTime(0.9, t + 0.1); else w.linearRampToValueAtTime(i * 0.3 + 0.3, t + 0.1);
    },
  })),
  'a dub throw (up at once, down later)': [{ at: 0.1, does: (w) => { w.cancelScheduledValues(0.1); w.rampTo(1, 0.01, 0.1); w.rampTo(0, 0.1, 0.4); } }],
  'a value that approaches its target': [{ at: 0.1, does: (w) => { w.setTargetAtTime(0.8, 0.1, 0.05); } }],
};

describe('the plain dry/wet mix', () => {
  it.each([0, 0.15, 0.3, 0.5, 0.6, 1])('standing at %f sounds like the crossfade of Tone', async (wet) => {
    const db = differenceDb(await render(false, wet), await render(true, wet));
    console.info(`mix standing at ${wet}: largest difference ${db.toFixed(1)} dB`);
    expect(db).toBeLessThan(LAST_BIT_DB);
  });

  it.each(Object.entries(MOVES))('moved by %s sounds like the crossfade of Tone', async (name, moves) => {
    const tones = await render(false, 0.3, moves);
    expect(differenceDb(tones, await render(false, 0.3)), 'the move is heard at all').toBeGreaterThan(-20);
    const db = differenceDb(tones, await render(true, 0.3, moves));
    console.info(`mix moved by ${name}: largest difference ${db.toFixed(1)} dB`);
    expect(db).toBeLessThan(-60);
  });

  it('keeps reading back what was written, ramps included', async () => {
    const effect = new Tone.Distortion({ wet: 0.4 });
    plain.withPlainCrossFade(effect);
    expect(effect.wet.value).toBeCloseTo(0.4, 6);
    effect.wet.value = 0.7;
    expect(effect.wet.value).toBeCloseTo(0.7, 6);
  });

  it('gives the control back to Tone when a signal drives the mix', async () => {
    const drive = (w: Wet) => { new Tone.Signal(0.8).connect(w); };
    const moves = [{ at: 0.25, does: drive }];
    expect(differenceDb(await render(false, 0.3, moves), await render(true, 0.3, moves))).toBeLessThan(LAST_BIT_DB);
  });

  it('is what the effect factory builds: no constant source, shaper, panner or splitter for a mix that stands still', async () => {
    const ctx = new OfflineAudioContext(2, RATE, RATE);
    Tone.setContext(new Tone.Context({ context: ctx as unknown as AudioContext }));
    const effect = await createEffect({ id: 'x', category: 'tonejs', type: 'FeedbackDelay', enabled: true, wet: 30, parameters: { time: 0.1, feedback: 0.2 } } as never) as InstanceType<typeof Tone.FeedbackDelay>;
    Tone.connect(effect, ctx.destination);
    const kinds = countChromePull(ctx).byMaker.map(([maker]) => maker.split(' ')[0]);
    expect(kinds).toContain('Gain');
    for (const kind of ['ConstantSource', 'WaveShaper', 'StereoPanner', 'ChannelSplitter']) expect(kinds, kind).not.toContain(kind);
  });
});

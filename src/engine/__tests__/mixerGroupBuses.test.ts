/**
 * The mixer's audio graph, rendered offline: strips, groups, sends, eight
 * inserts and delay compensation on the real nodes.
 */
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type { EffectConfig } from '@typedefs/instrument';
import { installRealWebAudio } from '@/test/audio/realWebAudio';
import { setDevilboxAudioContext } from '@/utils/audio-context';

/** Effects a test can predict: a gain, and a pure delay that calls itself a Limiter. */
vi.mock('../factories/EffectFactory', async (original) => ({
  ...(await original<object>()),
  createEffect: async (fx: EffectConfig) => {
    const T = await import('tone');
    const p = fx.parameters as Record<string, number>;
    // Later ones load faster, as a WASM effect in front of a plain one does.
    await new Promise((r) => setTimeout(r, p.loadMs ?? 0));
    if (fx.type === 'Limiter') return new T.Delay({ delayTime: p.lookahead / 1000, maxDelay: 1 });
    return p.clip ? new T.WaveShaper((x: number) => Math.max(-p.clip, Math.min(p.clip, x)), 4097) : new T.Gain(p.gain);
  },
}));

const SR = 48000;
let Tone: typeof import('tone');
let routing: typeof import('../tone/ChannelRouting');
let sends: ReturnType<typeof import('../SendBusManager').getSendBusManager>;
let inserts: ReturnType<typeof import('../ChannelEffectsManager').getChannelEffectsManager>;
let getChannelFilterManager: typeof import('../ChannelFilterManager').getChannelFilterManager;
let Groups: typeof import('../MixerGroupBuses').MixerGroupBuses;

beforeAll(async () => {
  installRealWebAudio();
  Tone = await import('tone');
  routing = await import('../tone/ChannelRouting');
  sends = (await import('../SendBusManager')).getSendBusManager();
  inserts = (await import('../ChannelEffectsManager')).getChannelEffectsManager();
  ({ getChannelFilterManager } = await import('../ChannelFilterManager'));
  Groups = (await import('../MixerGroupBuses')).MixerGroupBuses;
}, 60000);

function rig() {
  const offline = new OfflineAudioContext(2, SR, SR);
  Tone.setContext(new Tone.Context(offline as unknown as AudioContext));
  setDevilboxAudioContext(offline as unknown as AudioContext);
  // The channel filters are kept per channel; the last rig's belong to its context.
  getChannelFilterManager().disposeAll();
  inserts.disposeAll();
  const master = new Tone.Gain(1);
  const masterInput = new Tone.Gain(1);
  masterInput.connect(master);
  master.connect(offline.destination as unknown as AudioNode);
  sends.init(master);
  const ctx = {
    masterInput, sampleDelaySec: () => 0, channelOutputs: new Map(), channelMuteStates: new Map(),
  } as unknown as import('../tone/ChannelRouting').ChannelRoutingContext;
  const groups = new Groups(master);
  return {
    ctx, groups,
    /** A 1 kHz tone from 0.1 s into a channel's strip (its high-pass takes a constant away). */
    play(ch: number, level: number) {
      const s = offline.createBufferSource();
      const tone = offline.createBuffer(1, SR, SR);
      tone.getChannelData(0).forEach((_, i, d) => { d[i] = level * Math.sin((2 * Math.PI * 1000 * i) / SR); });
      s.buffer = tone;
      Tone.connect(s as unknown as AudioNode, routing.getChannelOutput(ctx, ch) as import('tone').InputNode);
      s.start(0.1);
    },
    render: async () => (await offline.startRendering()).getChannelData(0),
  };
}

/** Peak over the last 0.2 s, when every ramp has ended. */
const peak = (out: Float32Array): number => out.slice(-SR / 5).reduce((m, v) => Math.max(m, Math.abs(v)), 0);

const fx = (id: string, parameters: Record<string, number>, type = 'Gain'): EffectConfig =>
  ({ id, category: 'tonejs', type, enabled: true, wet: 100, parameters }) as unknown as EffectConfig;
const group = (over: object = {}) => ({ id: 1, name: 'Group 1', volume: 1, pan: 0, muted: false, soloed: false, insertEffects: [], ...over });
const free = { muted: false, soloed: false, outputGroup: null };
const member = { ...free, outputGroup: 1 };

describe('mixer audio graph', () => {
  beforeEach(() => { inserts.disposeAll(); });

  it('a channel goes through its group to the master, at the group\'s level', async () => {
    const direct = rig();
    direct.play(0, 0.5);
    const alone = peak(await direct.render());
    inserts.disposeAll();
    const r = rig();
    r.groups.sync([group({ volume: 0.5 })], [member], false, new Map());
    routing.setChannelBaseDestination(r.ctx, 0, r.groups.stripInput(1));
    r.play(0, 0.5);
    expect(alone).toBeGreaterThan(0.1);
    expect(peak(await r.render()) / alone).toBeCloseTo(0.5, 2);
  });

  it('a solo on another channel closes the group; a solo inside it keeps it open', async () => {
    for (const [channels, open] of [[[member, { ...free, soloed: true }], false], [[{ ...member, soloed: true }, free], true]] as const) {
      const r = rig();
      r.groups.sync([group()], channels, true, new Map());
      routing.setChannelBaseDestination(r.ctx, 0, r.groups.stripInput(1));
      r.play(0, 0.5);
      expect(peak(await r.render()) > 0.1).toBe(open);
      inserts.disposeAll();
    }
  });

  it('eight inserts run in the order they were added, whichever loads first; a ninth is refused', async () => {
    const r = rig();
    r.play(0, 0.1);
    // x 4 then clip at 0.2 gives 0.2 (then x 1); clip first would give 0.4.
    const chain = [fx('a', { gain: 4, loadMs: 40 }), fx('b', { clip: 0.2 }), ...Array.from({ length: 6 }, (_, i) => fx(`c${i}`, { gain: 1 }))];
    await Promise.all([...chain, fx('ninth', { gain: 0 })].map((c) => inserts.addEffect(0, c)));
    expect(inserts.getEffects(0)).toHaveLength(8);
    const out = peak(await r.render());
    inserts.disposeAll();
    const ref = rig();
    ref.play(0, 0.2);
    // The strip's filters round the clipped tone's peak a little; the wrong order is 2.
    expect(out / peak(await ref.render())).toBeCloseTo(1, 0.8);
  });

  it('a send level set before the channel exists is heard, on the sixth bus too', async () => {
    const dry = rig();
    dry.play(0, 0.2);
    const alone = peak(await dry.render());
    inserts.disposeAll();
    const r = rig();
    sends.setSendLevel(0, 5, 0.5);
    r.play(0, 0.2);
    const out = peak(await r.render());
    sends.setSendLevel(0, 5, 0);
    expect(out / alone).toBeCloseTo(1.5, 2);
  });

  it('delay compensation makes a late channel and an on-time one arrive in the same sample', async () => {
    const { computeAlignment } = await import('@/lib/mixer/mixerRouting');
    const late = fx('late', { lookahead: 20 }, 'Limiter');
    const strip = { ...free, sendLevels: [0, 0, 0, 0, 0, 0] };
    /** Sample at which one channel, played alone, starts to be heard. */
    const onset = async (ch: number, delayCompensation: boolean): Promise<number> => {
      const r = rig();
      const a = computeAlignment({ channels: [{ ...strip, insertEffects: [late] }, { ...strip, insertEffects: [] }], groups: [], sendBuses: [], delayCompensation }, SR);
      a.channels.forEach((s, c) => routing.setChannelAlignment(r.ctx, c, s));
      r.play(ch, 0.5);
      await inserts.addEffect(0, late);
      const out = await r.render();
      return out.findIndex((v) => Math.abs(v) > 0.05);
    };
    const steps = async (on: boolean): Promise<number> => (await onset(0, on)) - (await onset(1, on));
    expect(await steps(false)).toBe(960);
    expect(await steps(true)).toBe(0);
  });
});

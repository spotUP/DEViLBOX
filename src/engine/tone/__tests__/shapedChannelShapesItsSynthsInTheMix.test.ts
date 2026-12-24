/**
 * SAMPLER-FX-SHAPE-SYNTH-MIX (2026-12-24): a dub shape on a channel shaped the channel's samples in the main mix, but its
 * synths only in the dub send. Synths play through the channel strip, and nothing between the strip and the mix had a shape.
 *
 * Real strips, real slot builder, real shape stages. Channel 1 plays samples at 3 kHz (engine stand-in) and a synth at
 * 5 kHz (its strip). The expected drop is the response of ONE filter, so a sound shaped twice fails too.
 */
import { describe, it, expect, vi, beforeAll, beforeEach } from 'vitest';
import { installRealWebAudio, realDelay } from '@/test/audio/realWebAudio';
import { setDevilboxAudioContext } from '@/utils/audio-context';

type Insert = { input: AudioNode; output: AudioNode } | null;
type Routing = typeof import('../ChannelRouting');
type Strips = import('../ChannelRouting').ChannelRoutingContext;

const rig = vi.hoisted(() => ({ routing: null as unknown, strips: null as unknown, inserts: [] as unknown[] }));
const routing = () => rig.routing as Routing;
vi.mock('@/engine/ToneEngine', () => ({ getToneEngine: () => ({
  masterEffectsInput: null,
  setChannelStripDestination: (ch: number, d: never) => (rig.routing as Routing).setChannelStripDestination(rig.strips as Strips, ch, d),
  setChannelStripDubTap: (ch: number, n: never) => (rig.routing as Routing).setChannelStripDubTap(rig.strips as Strips, ch, n),
  setChannelStripInsert: (ch: number, insert: Insert) => {
    rig.inserts.push(insert);
    (rig.routing as Routing).setChannelStripInsert(rig.strips as Strips, ch, insert);
  },
}) }));
vi.mock('@/hooks/drumpad/useMIDIPadRouting', () => ({ getDrumPadEngine: () => null }));

const SR = 48000;
const SAMPLES_HZ = 3000, SYNTH_HZ = 5000;

function levelDb(x: Float32Array, hz: number, from: number, to: number): number {
  let re = 0, im = 0;
  const [first, last] = [Math.round(from * SR), Math.round(to * SR)];
  for (let i = first; i < last; i++) { const ph = 2 * Math.PI * hz * i / SR; re += x[i] * Math.cos(ph); im += x[i] * Math.sin(ph); }
  return 20 * Math.log10(2 * Math.hypot(re, im) / (last - first) + 1e-12);
}

async function shape(kind: string, value: number) {
  const { useMixerStore } = await import('@stores/useMixerStore');
  useMixerStore.setState((s) => ({ channels: s.channels.map((c, i) => (i === 0 ? { ...c, dubShape: kind, dubShapeValue: value } : c)) }) as never);
}

async function song() {
  const Tone = await import('tone');
  const { getChannelFilterManager } = await import('../../ChannelFilterManager');
  const { getChannelEffectsManager } = await import('../../ChannelEffectsManager');
  const { getSendBusManager } = await import('../../SendBusManager');
  const cre = await import('../ChannelRoutedEffects');
  const { registerSidechainResolver } = await import('../MasterEffectsChain');
  const ctx = new OfflineAudioContext(2, SR, SR);
  Tone.setContext(ctx as never);
  setDevilboxAudioContext(ctx as unknown as AudioContext);
  getChannelFilterManager().disposeAll();
  getChannelEffectsManager().disposeAll(); // chains of the song before live in its own audio context

  // Left: the mix. Right: what the dub bus or a sidechain key gets.
  const merger = ctx.createChannelMerger(2);
  merger.connect(ctx.destination);
  const mono = (input: number) => {
    const g = ctx.createGain();
    g.channelCount = 1; g.channelCountMode = 'explicit';
    g.connect(merger, 0, input);
    return g;
  };
  const masterIn = new Tone.Gain(1);
  const postFx = new Tone.Gain(1);
  masterIn.connect(postFx);
  Tone.connect(postFx as never, mono(0) as never);
  const probe = mono(1);
  registerSidechainResolver(() => null, () => masterIn, () => postFx);
  getSendBusManager().init(postFx);
  rig.strips = { masterInput: masterIn, sampleDelaySec: () => 0, channelOutputs: new Map(), channelMuteStates: new Map() };
  rig.inserts.length = 0;

  const synth = ctx.createOscillator();
  synth.frequency.value = SYNTH_HZ;
  const level = ctx.createGain();
  level.gain.value = 0.25;
  synth.connect(level);
  synth.start();
  const joinStrip = () => Tone.connect(level as never, routing().getChannelOutput(rig.strips as Strips, 0) as never);
  joinStrip();

  const outputs = Array.from({ length: 1 + 16 + 32 }, () => ctx.createGain());
  Tone.connect(outputs[0] as never, masterIn as never);
  const samples = ctx.createOscillator();
  samples.frequency.value = SAMPLES_HZ;
  const voice = ctx.createGain();
  voice.gain.value = 0.25;
  samples.connect(voice);
  samples.start();
  const slots = new Map<number, number>();
  let copied = false;
  const route = () => {
    voice.disconnect();
    const held = [...slots].filter(([, mask]) => mask & 1);
    if (held.length === 0) voice.connect(outputs[0]);
    for (const [slot] of held) voice.connect(outputs[slot + 1]);
    if (copied) voice.connect(outputs[17]);
  };
  route();
  const worklet = {
    numberOfOutputs: outputs.length,
    port: { postMessage(m: { cmd?: string }) {
      if (m.cmd === 'dubChannelEnable') copied = true; else if (m.cmd === 'dubChannelDisable') copied = false;
      route();
    } },
    connect(d: AudioNode, o = 0) { outputs[o].connect(d); },
    disconnect(d: AudioNode, o = 0) { outputs[o].disconnect(d); },
  };
  cre.registerDubOutputBase(worklet as never, 17);
  const engine = {
    isAvailable: () => true, maxIsolationSlots: () => 16, supportsInstrumentSlots: () => true,
    getWorkletNode: () => worklet, getAudioContext: () => ctx,
    addIsolation(slot: number, mask: number) { slots.set(slot, mask); route(); },
    updateIsolationMask(slot: number, mask: number) { slots.set(slot, mask); route(); },
    removeIsolation(slot: number) { slots.delete(slot); route(); },
  };
  cre.registerIsolationEngineResolver(async () => engine as never, 'classic');
  const mgr = new cre.ChannelRoutedEffectsManager(masterIn);

  let nodes = 0;
  for (const name of ['createGain', 'createBiquadFilter', 'createWaveShaper', 'createDelay', 'createOscillator'] as const) {
    const make = ctx[name].bind(ctx) as () => AudioNode;
    (ctx as unknown as Record<string, unknown>)[name] = (...a: unknown[]) => { nodes++; return (make as (...x: unknown[]) => AudioNode)(...a); };
  }
  await mgr.rebuild(new Map(), engine as never, new Map(), undefined, []);
  const set = async (kind: string, value: number) => { await shape(kind, value); mgr.applyChannelShape(0); await realDelay(200); };
  return {
    mgr, probe, set, joinStrip, nodes: () => nodes,
    async send() {
      const bus = { drySpringBusNode: ctx.createGain(), getSidPerChannelFx: () => null, getWholeMixFx: () => null, setWholeMixShape() {} };
      mgr.setupDubBusWiring(probe, bus as never);
      mgr.setChannelDubSend(0, 1);
      await realDelay(150);
    },
    /** Levels in the last 0.4 s of the song, `during` having run at 0.4 s. */
    async render(during?: () => Promise<void>) {
      await realDelay(150);
      if (during) void ctx.suspend(0.4).then(async () => { await during(); await ctx.resume(); });
      const out = await ctx.startRendering();
      const at = (from: number, to: number) => ({
        samples: levelDb(out.getChannelData(0), SAMPLES_HZ, from, to), synth: levelDb(out.getChannelData(0), SYNTH_HZ, from, to),
        sentSynth: levelDb(out.getChannelData(1), SYNTH_HZ, from, to), side: levelDb(out.getChannelData(1), SAMPLES_HZ, from, to),
      });
      return { ...at(0.6, 1), before: at(0.2, 0.4) };
    },
  };
}

/** What one low-pass of the shape's kind does to a tone. */
function onceDb(hz: number, cutoff: number): number {
  const f = new OfflineAudioContext(1, 1, SR).createBiquadFilter();
  f.type = 'lowpass'; f.Q.value = 0.707; f.frequency.value = cutoff;
  const mag = new Float32Array(1);
  f.getFrequencyResponse(new Float32Array([hz]), mag, new Float32Array(1));
  return 20 * Math.log10(mag[0]);
}
const near = (got: number, want: number, what: string) =>
  expect(Math.abs(got - want), `${what}: ${got.toFixed(1)} dB, want ${want.toFixed(1)}`).toBeLessThan(1);

describe('a dub shape shapes the synths of its channel in the main mix', () => {
  let plain: Awaited<ReturnType<Awaited<ReturnType<typeof song>>['render']>>;
  beforeAll(async () => {
    installRealWebAudio();
    rig.routing = await import('../ChannelRouting');
    await import('@/engine/registry/effects');
    await shape('off', 0);
    plain = await (await song()).render();
    expect(plain.synth).toBeGreaterThan(-20);
    expect(plain.samples).toBeGreaterThan(-20);
  }, 60000);
  beforeEach(async () => { await shape('off', 0); });

  it('samples and synth of the channel are each shaped once', async () => {
    const s = await song();
    await s.set('lpf', 1500);
    const r = await s.render();
    console.log(`SYNTH plain ${plain.synth.toFixed(1)} shaped ${r.synth.toFixed(1)} one filter ${onceDb(SYNTH_HZ, 1500).toFixed(1)}`);
    near(r.samples, plain.samples + onceDb(SAMPLES_HZ, 1500), 'samples');
    near(r.synth, plain.synth + onceDb(SYNTH_HZ, 1500), 'synth');
  }, 60000);

  it('an open dub send: the synth is shaped once in the mix and once in the send', async () => {
    const open = await song();
    await open.send();
    const sent = (await open.render()).sentSynth;
    expect(sent).toBeGreaterThan(-40);
    const s = await song();
    await s.send();
    await s.set('lpf', 1500);
    const r = await s.render();
    near(r.sentSynth, sent + onceDb(SYNTH_HZ, 1500), 'send');
    near(r.synth, plain.synth + onceDb(SYNTH_HZ, 1500), 'mix');
  }, 60000);

  it('a sidechain key on the same channel changes nothing', async () => {
    const s = await song();
    await s.mgr.addSidechainTap(0, s.probe);
    await s.set('lpf', 1500);
    const r = await s.render();
    near(r.synth, plain.synth + onceDb(SYNTH_HZ, 1500), 'synth');
    expect(r.side, 'the key still hears the channel').toBeGreaterThan(-60);
  }, 60000);

  it('kind and value changed, and Off, while the song plays', async () => {
    const s = await song();
    await s.set('hpf', 20);
    const r = await s.render(async () => { await s.set('lpf', 3000); await s.set('lpf', 1500); });
    near(r.before.synth, plain.synth, 'high-pass at 20 Hz');
    near(r.synth, plain.synth + onceDb(SYNTH_HZ, 1500), 'low-pass');

    const off = await song();
    await off.set('lpf', 1500);
    const o = await off.render(() => off.set('off', 0));
    near(o.before.synth, plain.synth + onceDb(SYNTH_HZ, 1500), 'shaped');
    near(o.synth, plain.synth, 'plain again');
    expect(rig.inserts).toHaveLength(2);
    expect(rig.inserts[1], 'the stage is out of the strip').toBeNull();
  }, 60000);

  it('Off and on again at once keeps the shape', async () => {
    const s = await song();
    await s.set('lpf', 1500);
    await shape('off', 0);
    s.mgr.applyChannelShape(0);
    await s.set('lpf', 1500);
    near((await s.render()).synth, plain.synth + onceDb(SYNTH_HZ, 1500), 'synth');
  }, 60000);

  it('song change: a rebuilt strip keeps the shape, and a song without shapes drops it', async () => {
    const s = await song();
    await s.set('lpf', 1500);
    routing().disposeChannelOutputs(rig.strips as Strips);
    s.joinStrip();
    near((await s.render()).synth, plain.synth + onceDb(SYNTH_HZ, 1500), 'rebuilt strip');

    const next = await song();
    await next.set('lpf', 1500);
    routing().disposeChannelOutputs(rig.strips as Strips);
    await next.set('off', 0);
    next.joinStrip();
    near((await next.render()).synth, plain.synth, 'next song');
    expect(rig.inserts.at(-1)).toBeNull();
  }, 60000);

  it('the strip moved to another destination plays there through the shape, and only there', async () => {
    const Tone = await import('tone');
    const s = await song();
    await s.set('lpf', 1500);
    routing().setChannelStripDestination(rig.strips as Strips, 0, new Tone.Gain(1));
    expect((await s.render()).synth, 'nothing is left on the mix').toBeLessThan(-90);
    const back = await song();
    await back.set('lpf', 1500);
    routing().setChannelStripDestination(rig.strips as Strips, 0, new Tone.Gain(1));
    routing().setChannelStripDestination(rig.strips as Strips, 0, null);
    near((await back.render()).synth, plain.synth + onceDb(SYNTH_HZ, 1500), 'back on the mix');
  }, 60000);

  it('a strip rebuilt after its destination changed plays only at the new one', async () => {
    const Tone = await import('tone');
    const s = await song();
    await s.set('lpf', 1500);
    routing().disposeChannelOutputs(rig.strips as Strips);
    routing().setChannelStripDestination(rig.strips as Strips, 0, new Tone.Gain(1));
    s.joinStrip();
    expect((await s.render()).synth, 'nothing is left on the mix').toBeLessThan(-90);
  }, 60000);

  it('a song without shapes makes no audio node for them', async () => {
    const s = await song();
    const before = s.nodes();
    for (let ch = 0; ch < 8; ch++) s.mgr.applyChannelShape(ch);
    await realDelay(150);
    const none = s.nodes() - before;
    await s.set('lpf', 1500);
    console.log(`NODES song ${before}, all shapes off +${none}, one shape +${s.nodes() - before - none}`);
    expect(none).toBe(0);
    expect(rig.inserts.filter(Boolean)).toHaveLength(1);
  }, 60000);
});

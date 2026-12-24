/**
 * SAMPLER-FX-LIMITS (2026-12-24): a channel that is a sidechain key, has a dub shape or an open dub send played its
 * instrument effects dry, a keyed channel with inserts played twice (wet and dry), and its dub send carried the channel
 * without its effects. The rule: a channel leaves the main mix through one slot, and all of these hang on that slot.
 *
 * Real audio nodes, real slot builder. The engine stand-in renders two voices: channel 1 / instrument 1 at 3 kHz and
 * channel 2 / instrument 2 at 100 Hz. The effect is a low-pass at 300 Hz, so 3 kHz in the output is a dry channel 1.
 */
import { describe, it, expect, vi, beforeAll, beforeEach } from 'vitest';
import { installRealWebAudio, realDelay } from '@/test/audio/realWebAudio';
import type { EffectConfig } from '@typedefs/instrument';
import type { InstrumentEffectGroup, SlotInstruments } from '../ChannelRoutedEffects';

/** Where the channel strip (the channel's Tone synths) plays its dub send. */
const strip = vi.hoisted(() => ({ taps: new Map<number, AudioNode | null>() }));
vi.mock('@/engine/ToneEngine', () => ({ getToneEngine: () => ({
  setChannelStripDubTap(ch: number, node: AudioNode | null) { strip.taps.set(ch, node); },
  setChannelStripInsert() {}, masterEffectsInput: null }) }));
vi.mock('@/hooks/drumpad/useMIDIPadRouting', () => ({ getDrumPadEngine: () => null }));

const SR = 48000;
const LOWPASS = { id: 'lp', category: 'tonejs', type: 'Filter', enabled: true, wet: 100,
  parameters: { type: 'lowpass', frequency: 300, rolloff: -24, Q: 0.7, gain: 0 } } as unknown as EffectConfig;
const INSTRUMENT_1: InstrumentEffectGroup[] = [{ ids: [1], effects: [LOWPASS], effectIds: ['lp'], channelMask: 1 }];
const INSERTS = new Map([[0, [LOWPASS]]]);

function levelDb(x: Float32Array, hz: number): number {
  let re = 0, im = 0;
  for (let i = SR / 4; i < x.length; i++) { const ph = 2 * Math.PI * hz * i / SR; re += x[i] * Math.cos(ph); im += x[i] * Math.sin(ph); }
  return 20 * Math.log10(2 * Math.hypot(re, im) / (x.length - SR / 4) + 1e-12);
}

const HIGHPASS = { ...LOWPASS, id: 'hp', parameters: { type: 'highpass', frequency: 20, rolloff: -12, Q: 0.7, gain: 0 } } as unknown as EffectConfig;
/** One master effect aimed at channels 1 and 2: they share a slot. */
const onBoth = (effect: EffectConfig) => new Map([[0, [effect]], [1, [effect]]]);

async function song(inserts: Map<number, EffectConfig[]>, instruments: InstrumentEffectGroup[], maxSlots = 16, routed = new Map<number, EffectConfig[]>()) {
  strip.taps.clear(); // taps of an earlier song live in another context
  const Tone = await import('tone');
  const ctx = new OfflineAudioContext(2, SR / 2, SR);
  Tone.setContext(ctx as never);
  const cre = await import('../ChannelRoutedEffects');
  const { registerSidechainResolver } = await import('../MasterEffectsChain');
  const { registerScheduleWasmEffectRebuild } = await import('@stores/storeAccess');

  // Left: the mix. Right: what the key or the dub bus gets.
  const merger = ctx.createChannelMerger(2);
  merger.connect(ctx.destination);
  const masterIn = new Tone.Gain(1);
  const postFx = new Tone.Gain(1);
  masterIn.connect(postFx);
  const mono = ctx.createGain();
  mono.channelCount = 1; mono.channelCountMode = 'explicit';
  Tone.connect(postFx as never, mono as never);
  mono.connect(merger, 0, 0);
  const probe = ctx.createGain();
  probe.channelCount = 1; probe.channelCountMode = 'explicit';
  probe.connect(merger, 0, 1);
  registerSidechainResolver(() => null, () => masterIn, () => postFx);

  const outputs = Array.from({ length: 1 + maxSlots + 32 }, () => ctx.createGain());
  Tone.connect(outputs[0] as never, masterIn as never);
  const slots = new Map<number, { mask: number; instruments?: SlotInstruments }>();
  const copies = new Set<number>();
  const voices = [[3000, 1], [100, 2]].map(([hz, id]) => {
    const osc = ctx.createOscillator(); osc.frequency.value = hz;
    const g = ctx.createGain(); g.gain.value = 0.25;
    osc.connect(g); osc.start();
    return { g, id };
  });
  const route = () => voices.forEach(({ g, id }, ch) => {
    g.disconnect();
    const held = [...slots].filter(([, s]) => (s.mask & (1 << ch)) !== 0
      && (!s.instruments?.only || s.instruments.only.includes(id)) && !s.instruments?.without?.includes(id));
    // As the worklet does: any slot on the channel mutes it (or that instrument of it) in the main mix.
    if (held.length === 0) g.connect(outputs[0]);
    for (const [slot] of held) g.connect(outputs[slot + 1]);
    if (copies.has(ch)) g.connect(outputs[1 + maxSlots + ch]);
  });
  route();
  const worklet = {
    numberOfOutputs: outputs.length,
    port: { postMessage(m: { cmd?: string; channel?: number; channelIndex?: number; val?: { channel?: number; channelIndex?: number } }) {
      const ch = m.channel ?? m.channelIndex ?? m.val?.channel ?? m.val?.channelIndex;
      if (ch === undefined) return;
      if (m.cmd === 'dubChannelEnable') copies.add(ch); else if (m.cmd === 'dubChannelDisable') copies.delete(ch);
      route();
    } },
    connect(d: AudioNode, o = 0) { outputs[o].connect(d); },
    disconnect(d: AudioNode, o = 0) { outputs[o].disconnect(d); },
  };
  cre.registerDubOutputBase(worklet as never, 1 + maxSlots);
  const engine = {
    isAvailable: () => true, maxIsolationSlots: () => maxSlots, supportsInstrumentSlots: () => true,
    getWorkletNode: () => worklet, getAudioContext: () => ctx,
    addIsolation(slot: number, mask: number, i?: SlotInstruments) { slots.set(slot, { mask, instruments: i }); route(); },
    updateIsolationMask(slot: number, mask: number) { const s = slots.get(slot); if (s) { s.mask = mask; route(); } },
    removeIsolation(slot: number) { slots.delete(slot); route(); },
  };
  cre.registerIsolationEngineResolver(async () => engine as never, 'classic');
  const mgr = new cre.ChannelRoutedEffectsManager(masterIn);
  let rebuilds = 0;
  const rebuild = () => mgr.rebuild(inserts, engine as never, routed, undefined, instruments);
  registerScheduleWasmEffectRebuild(() => { rebuilds++; void rebuild(); });
  await rebuild();
  return {
    mgr, ctx, probe, slots, copies, rebuild, rebuilds: () => rebuilds,
    /** Open channel 1's dub send, with the per-channel chain that carries its dub shape. */
    async send() {
      const bus = { drySpringBusNode: ctx.createGain(), getSidPerChannelFx: () => null, getWholeMixFx: () => null, setWholeMixShape() {} };
      mgr.setupDubBusWiring(probe, bus as never);
      mgr.setChannelDubSend(0, 1);
      await realDelay(150);
    },
    async render() {
      await realDelay(150);
      const tap = strip.taps.get(0);
      if (tap) { const synth = ctx.createOscillator(); synth.frequency.value = 5000; synth.connect(tap); synth.start(); }
      const out = await ctx.startRendering();
      const [mix, side] = [out.getChannelData(0), out.getChannelData(1)];
      return { ch1: levelDb(mix, 3000), ch2: levelDb(mix, 100), side: levelDb(side, 3000), synth: levelDb(side, 5000) };
    },
  };
}

const DRY_DB = 20 * Math.log10(0.25);
const CUT = DRY_DB - 25;
const HEARD = DRY_DB - 1.5;

describe('a channel that is a key, shaped or sent keeps its effects', () => {
  beforeAll(() => { installRealWebAudio(); });
  beforeEach(async () => {
    await import('@/engine/registry/effects');
    const { useMixerStore } = await import('@stores/useMixerStore');
    useMixerStore.setState((s) => ({ channels: s.channels.map((c) => ({ ...c, dubShape: 'off', dubShapeValue: 0, dubSend: 0 })) }) as never);
  });

  it('sidechain key turned on while the song plays: the instrument effect stays, one rebuild', async () => {
    const s = await song(new Map(), INSTRUMENT_1);
    await s.mgr.addSidechainTap(0, s.probe);
    const r = await s.render();
    expect(r.ch1).toBeLessThan(CUT);
    expect(r.ch2).toBeGreaterThan(HEARD);
    expect(s.rebuilds()).toBe(1);
  }, 60000);

  it('sidechain key on a channel with inserts: the channel is not also played dry, and the key still gets it', async () => {
    const s = await song(INSERTS, []);
    await s.mgr.addSidechainTap(0, s.probe);
    expect([...s.slots.values()].filter((v) => v.mask & 1).length, 'one slot holds the channel').toBe(1);
    const r = await s.render();
    expect(r.ch1).toBeLessThan(CUT);
    expect(r.side).toBeGreaterThan(HEARD);
  }, 60000);

  it('a removed key leaves the channel in the mix', async () => {
    const s = await song(new Map([[1, [LOWPASS]]]), []);
    await s.mgr.addSidechainTap(1, s.probe);
    s.mgr.removeSidechainTap(1, s.probe);
    expect((await s.render()).ch2).toBeGreaterThan(HEARD);
  }, 60000);

  it('dub shape: the instrument effect stays and the shape is in the same slot', async () => {
    const s = await song(new Map(), INSTRUMENT_1);
    const { useMixerStore } = await import('@stores/useMixerStore');
    useMixerStore.setState((st) => ({ channels: st.channels.map((c, i) => (i === 0 ? { ...c, dubShape: 'hpf', dubShapeValue: 20 } : c)) }) as never);
    s.mgr.applyChannelShape(0);
    await realDelay(150);
    expect(s.mgr.getSlotForChannel(0)?.shapeStage?.kind).toBe('hpf');
    expect((await s.render()).ch1).toBeLessThan(CUT);
    expect(s.rebuilds()).toBe(1);
  }, 60000);

  it.each([['inserts', INSERTS, []], ['instrument effects', new Map(), INSTRUMENT_1]] as const)('dub send carries the %s', async (_n, inserts, groups) => {
    const dry = await song(new Map(), []);
    dry.mgr.setupDubBusWiring(dry.probe);
    dry.mgr.setChannelDubSend(0, 1);
    const reference = (await dry.render()).side;
    expect(reference).toBeGreaterThan(DRY_DB - 12);

    const s = await song(inserts as Map<number, EffectConfig[]>, groups as InstrumentEffectGroup[]);
    s.mgr.setupDubBusWiring(s.probe);
    s.mgr.setChannelDubSend(0, 1);
    await realDelay(150);
    expect(s.copies.has(0), 'the engine does not render the channel a second time').toBe(false);
    const r = await s.render();
    expect(r.side).toBeLessThan(reference - 20);
    expect(r.ch1).toBeLessThan(CUT);
  }, 60000);

  it('a dub send goes back to the engine output when the inserts go', async () => {
    const inserts = new Map(INSERTS);
    const s = await song(inserts, []);
    s.mgr.setupDubBusWiring(s.probe);
    s.mgr.setChannelDubSend(0, 1);
    await realDelay(150);
    inserts.clear();
    await s.rebuild();
    expect(s.copies.has(0)).toBe(true);
    expect((await s.render()).side).toBeGreaterThan(DRY_DB - 12);
  }, 60000);

  it('no free output: one message names the channel', async () => {
    const { notify } = await import('@stores/useNotificationStore');
    const said = vi.spyOn(notify, 'warning').mockImplementation(() => undefined as never);
    const s = await song(new Map([[0, [LOWPASS]], [1, [{ ...LOWPASS, id: 'lp2' }]]]), [], 1);
    await s.rebuild();
    expect(said).toHaveBeenCalledTimes(1);
    expect(said.mock.calls[0][0]).toContain('channel 2.');
    said.mockClear();
    await song(new Map([[0, [LOWPASS]]]), INSTRUMENT_1, 1);
    expect(said.mock.calls.map((c) => c[0]).join(), 'a dropped instrument effect counts too').toContain('channel 1.');
    said.mockRestore();
  }, 60000);

  const shape = async (kind: string, value: number) => {
    const { useMixerStore } = await import('@stores/useMixerStore');
    useMixerStore.setState((st) => ({ channels: st.channels.map((c, i) => (i === 0 ? { ...c, dubShape: kind, dubShapeValue: value } : c)) }) as never);
  };
  const warnings = async () => {
    const { notify } = await import('@stores/useNotificationStore');
    const spy = vi.spyOn(notify, 'warning').mockImplementation(() => undefined as never);
    return { spy, texts: () => spy.mock.calls.map((c) => String(c[0])) };
  };

  it('one master effect on several channels: the dub send of one of them carries its instrument effect', async () => {
    const dry = await song(new Map(), []);
    await dry.send();
    const reference = (await dry.render()).side;
    expect(reference).toBeGreaterThan(DRY_DB - 12);

    const s = await song(new Map(), INSTRUMENT_1, 16, onBoth(HIGHPASS));
    await s.send();
    const r = await s.render();
    expect(r.side).toBeLessThan(reference - 20);
    expect(r.ch1).toBeLessThan(CUT);
    expect(r.ch2).toBeGreaterThan(HEARD);
    const shared = await (await song(new Map(), [], 16, onBoth(HIGHPASS))).render();
    expect(Math.abs(r.ch2 - shared.ch2), 'channel 2 is as loud as without the instrument effect').toBeLessThan(0.5);
    expect(s.rebuilds()).toBe(1);
  }, 60000);

  it('one master effect on several channels: the dub shape of one of them is heard in the mix, on that channel only', async () => {
    const s = await song(new Map(), [], 16, onBoth(HIGHPASS));
    await shape('lpf', 300);
    s.mgr.applyChannelShape(0);
    await realDelay(150);
    const r = await s.render();
    expect(r.ch1).toBeLessThan(DRY_DB - 15);
    expect(r.ch2).toBeGreaterThan(HEARD);
    expect(s.rebuilds()).toBe(1);
  }, 60000);

  it('a channel moved out of the shared slot still plays through the master effect', async () => {
    await shape('hpf', 40);
    const s = await song(new Map(), [], 16, onBoth(LOWPASS));
    expect([...s.slots.values()].filter((v) => v.mask & 1), 'one slot holds the channel').toHaveLength(1);
    const r = await s.render();
    expect(r.ch1).toBeLessThan(CUT);
    expect(r.ch2).toBeGreaterThan(HEARD);
  }, 60000);

  it('no free output for a dub send: said once per song, and the mix keeps the effects', async () => {
    const { spy, texts } = await warnings();
    const s = await song(new Map(), INSTRUMENT_1, 3, onBoth(HIGHPASS));
    await s.send();
    await s.rebuild();
    expect(texts()).toEqual([expect.stringMatching(/dub send .* channel 1\.$/)]);
    s.mgr.forgetCentredSlotPans(); // a new song
    await s.rebuild();
    expect(texts()).toHaveLength(2);
    expect((await s.render()).ch1).toBeLessThan(CUT);
    spy.mockRestore();
  }, 60000);

  it('no free output for a dub shape: said once per song', async () => {
    const { spy, texts } = await warnings();
    const s = await song(new Map([[1, [LOWPASS]]]), [], 1);
    await shape('lpf', 300);
    s.mgr.applyChannelShape(0);
    await realDelay(150);
    await s.rebuild();
    expect(texts()).toEqual([expect.stringMatching(/dub shape .* channel 1\.$/)]);
    spy.mockRestore();
  }, 60000);

  it('a synth on a shaped channel with its own slot is shaped in the dub send, and plain again with the shape off', async () => {
    const synthLevel = async (kinds: string[]) => {
      await shape('off', 0);
      const s = await song(new Map(), INSTRUMENT_1);
      await s.send();
      for (const kind of kinds) { await shape(kind, 300); s.mgr.applyChannelShape(0); await realDelay(150); }
      return (await s.render()).synth;
    };
    const plain = await synthLevel([]);
    expect(plain).toBeGreaterThan(-30);
    expect(await synthLevel(['lpf'])).toBeLessThan(plain - 15);
    expect(Math.abs(await synthLevel(['lpf', 'off']) - plain)).toBeLessThan(1);
  }, 60000);

  it('a dub send stored in the song reaches the synths of the channel when the player starts', async () => {
    const { useMixerStore } = await import('@stores/useMixerStore');
    useMixerStore.setState((st) => ({ channels: st.channels.map((c, i) => (i === 0 ? { ...c, dubSend: 1 } : c)) }) as never);
    const s = await song(new Map(), []);
    s.mgr.setupDubBusWiring(s.probe);
    await s.mgr.rebuildDubConnections();
    expect((await s.render()).synth).toBeGreaterThan(-30);
  }, 60000);

  it('a song without instrument effects or shapes gets no extra slot or strip stage', async () => {
    const s = await song(INSERTS, [], 16, onBoth(HIGHPASS));
    let nodes = 0;
    for (const name of ['createGain', 'createBiquadFilter', 'createWaveShaper', 'createDelay', 'createOscillator'] as const) {
      const make = s.ctx[name].bind(s.ctx) as () => AudioNode;
      (s.ctx as unknown as Record<string, unknown>)[name] = (...a: unknown[]) => { nodes++; return (make as (...x: unknown[]) => AudioNode)(...a); };
    }
    await s.send();
    await s.rebuild();
    console.log(`NODES ${nodes} SLOTS ${s.slots.size}`);
    expect(s.slots.size).toBe(2);
    expect(s.rebuilds()).toBe(0);
  }, 60000);
});

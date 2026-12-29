/**
 * The real nodes of the X/Y effect pad: registry effects, the beat looper and the limiter.
 * XyPadEngine takes these through its `deps`; tests give it plain nodes.
 */
import { addWorkletModule } from '@engine/audio/loadOnce';
import * as Tone from 'tone';
import { endWorklet } from '../audio/endWorklet';
import { installIdleGate } from '../audio/idleGate';
import { createEffect } from '../factories/EffectFactory';
import { tellEffectNotLoaded } from '../factories/effectLoadNotice';
import { getDefaultEffectParameters } from '../factories/effectDefaultParameters';
import { applyEffectParametersDiff, setEffectWet } from '../tone/EffectParameterEngine';
import { FilterEffect } from '../factories/dbGainFilter';
import { PAD_LFO_STEPS, beatsTo, looperSettings, padLfoAt, type PadBankState, type PadProgram } from '../../lib/xypad/padPrograms';
import type { EffectConfig } from '../../types/instrument/effects';
import { SpaceEchoEffect } from '../effects/SpaceEchoEffect';
import { PAD_TAIL_SECONDS, padEchoSeconds, type PadBanks, type PadSlotNode, type XyPadDeps } from './XyPadEngine';

const workletReady = new WeakMap<BaseAudioContext, Promise<void>>();

function ensurePadWorklet(ctx: AudioContext): Promise<void> {
  let ready = workletReady.get(ctx);
  if (!ready) {
    const base = (import.meta as { env?: { BASE_URL?: string } }).env?.BASE_URL ?? '/';
    // The idle gate first: it is what makes endWorklet stop a dropped processor.
    ready = installIdleGate(ctx).then(() => addWorkletModule(ctx, `${base}worklets/xy-pad.worklet.js`));
    ready.catch(() => { workletReady.delete(ctx); });
    workletReady.set(ctx, ready);
  }
  return ready;
}

function createLooperNode(ctx: AudioContext, program: PadProgram, recordFeed: AudioNode): PadSlotNode {
  const node = new AudioWorkletNode(ctx, 'xy-beat-looper', { numberOfInputs: 2, numberOfOutputs: 1, outputChannelCount: [2] });
  recordFeed.connect(node, 0, 1);
  return {
    input: node,
    output: node,
    apply(values, bpm, on) {
      node.port.postMessage({ type: 'set', on, ...looperSettings(program, values, bpm) });
    },
    dispose() {
      try { recordFeed.disconnect(node, 0, 1); } catch { /* not connected */ }
      endWorklet(node);
    },
  };
}

/** A bank program, a pad synth or the pump: one processor of the pad's worklet file, told the program's fields and the two axis values by name. */
function createWorkletSlot(ctx: AudioContext, program: PadProgram, key: number): PadSlotNode {
  const node = new AudioWorkletNode(ctx, program.worklet!, { numberOfInputs: 1, numberOfOutputs: 1, outputChannelCount: [2], processorOptions: { key } });
  return {
    input: node,
    output: node,
    apply(pad, bpm, on) {
      const values = { ...pad };
      for (const axis of [program.x, program.y]) if (axis.param in values) values[axis.param] = beatsTo(axis, values[axis.param], bpm);
      node.port.postMessage({ type: 'set', on, bpm, ...program.parameters, ...values });
    },
    dispose() { endWorklet(node); },
  };
}

/** Two nodes side by side in one slot (the looper with a synth over it). */
function beside(ctx: AudioContext, a: PadSlotNode, b: PadSlotNode): PadSlotNode {
  const input = ctx.createGain();
  const output = ctx.createGain();
  for (const part of [a, b]) {
    input.connect(part.input as AudioNode);
    (part.output as AudioNode).connect(output);
  }
  return {
    input,
    output,
    apply(values, bpm, on) { a.apply(values, bpm, on); b.apply(values, bpm, on); },
    dispose() { a.dispose(); b.dispose(); input.disconnect(); output.disconnect(); },
  };
}

function createBanks(ctx: AudioContext, key: number): PadBanks {
  const node = new AudioWorkletNode(ctx, 'xy-pad-banks', { numberOfInputs: 1, numberOfOutputs: 1, outputChannelCount: [2], processorOptions: { key } });
  return {
    node,
    key,
    post: (message) => node.port.postMessage(message),
    onStates(listener) {
      node.port.onmessage = (e: MessageEvent<{ type?: string; states?: PadBankState[] }>) => {
        if (e.data?.type === 'banks' && e.data.states) listener(e.data.states);
      };
    },
    dispose: () => endWorklet(node),
  };
}

async function buildEffect(id: string, type: EffectConfig['type'], parameters: PadProgram['parameters'], wet: number): Promise<Tone.ToneAudioNode> {
  const config: EffectConfig = {
    id,
    category: 'tonejs',
    type,
    enabled: true,
    wet: 100,
    parameters: { ...getDefaultEffectParameters(type), ...parameters },
  };
  const node = await createEffect(config).catch((err: unknown) => {
    tellEffectNotLoaded(type);
    throw err;
  }) as Tone.ToneAudioNode;
  setEffectWet(node, wet);
  return node;
}

/**
 * The pad's own sweep: a wave of the program's shape, looped in step with the song, onto the effect's
 * cutoff in cents. It runs from the touch to the release, so a turn starts where the hand came down.
 */
function createPadLfo(target: Tone.ToneAudioNode, lfo: NonNullable<PadProgram['lfo']>): { set(on: boolean, hz: number): void; dispose(): void } {
  if (!(target instanceof FilterEffect)) throw new Error('Only a filter has a cutoff to sweep');
  const ctx = target.context.rawContext as BaseAudioContext;
  const PER = 256; // samples per length of the speed axis
  const lengths = lfo.shape === 'random' ? PAD_LFO_STEPS.random : 1;
  const buffer = ctx.createBuffer(1, PER * lengths, ctx.sampleRate);
  const wave = buffer.getChannelData(0);
  for (let i = 0; i < wave.length; i++) wave[i] = padLfoAt(lfo.shape, i / wave.length);
  // An edge of the wave takes some milliseconds: a cutoff that jumps in one sample is a click.
  const slew = ctx.createBiquadFilter();
  slew.type = 'lowpass';
  slew.frequency.value = 40;
  slew.Q.value = -3;
  const depth = ctx.createGain();
  depth.gain.value = lfo.octaves * 600; // half the width to each side, in cents
  slew.connect(depth);
  let source: AudioBufferSourceNode | null = null;
  return {
    set(on, hz) {
      const rate = (hz * PER) / ctx.sampleRate;
      if (on && !source) {
        source = ctx.createBufferSource();
        source.buffer = buffer;
        source.loop = true;
        source.playbackRate.value = rate;
        source.connect(slew);
        // At every touch: the filter's stages are new ones after a change of rolloff.
        depth.disconnect();
        for (const detune of target.detunes()) Tone.connect(depth, detune);
        source.start();
      } else if (!on && source) {
        source.stop();
        source = null;
      }
      source?.playbackRate.setTargetAtTime(rate, ctx.currentTime, 0.01);
    },
    dispose() {
      try { source?.stop(); } catch { /* never started */ }
      slew.disconnect();
      depth.disconnect();
    },
  };
}

/**
 * A looper program with an effect behind the looper: the `then` effect as an effect slot of its own,
 * fed by the looper and told the `then.` values without the prefix.
 */
async function createLooperThen(ctx: AudioContext, program: PadProgram, recordFeed: AudioNode): Promise<PadSlotNode> {
  const then = program.then!;
  const strip = (axis: PadProgram['x']): PadProgram['x'] => ({ ...axis, param: axis.param.replace(/^then\./, '') });
  const effect = await createEffectNode(
    { ...program, looper: undefined, effectType: then.effectType, parameters: then.parameters, then: undefined, x: strip(program.x), y: strip(program.y) },
    then.wet ?? 1);
  const looper = createLooperNode(ctx, program, recordFeed);
  Tone.connect(looper.output as AudioNode, effect.input as Tone.ToneAudioNode);
  return {
    input: looper.input,
    output: effect.output,
    apply(values, bpm, on) {
      looper.apply(values, bpm, on);
      effect.apply(Object.fromEntries(Object.entries(values).filter(([key]) => key.startsWith('then.')).map(([key, value]) => [key.slice(5), value])), bpm, on);
    },
    dispose() { looper.dispose(); effect.dispose(); },
  };
}

async function createEffectNode(program: PadProgram, wet = program.wet ?? 1): Promise<PadSlotNode> {
  const type = program.effectType as EffectConfig['type'];
  const node = await buildEffect(`xy-pad-${program.id}`, type, program.parameters, wet);
  // The program's second effect, behind the first.
  const thenType = program.then?.effectType as EffectConfig['type'];
  const second = program.then
    ? await buildEffect(`xy-pad-${program.id}-then`, thenType, program.then.parameters, program.then.wet ?? 1).catch((err: unknown) => { node.dispose(); throw err; })
    : null;
  if (second) node.connect(second);
  const tail = second ?? node;
  const sweep = program.lfo ? createPadLfo(node, program.lfo) : null;
  let last: Record<string, number> = {};
  let wasOn = false;
  let silentFrom = 0;
  // A low pass behind an effect whose highs fizz.
  const soften = program.soften ? new Tone.Filter({ type: 'lowpass', frequency: program.soften, rolloff: -12, Q: 0.5 }) : null;
  if (soften) tail.connect(soften);
  return {
    input: node,
    output: soften ?? tail,
    apply(pad, bpm, on) {
      // A length in beats becomes the effect's own time or speed at the tempo.
      const values = { ...pad };
      for (const axis of [program.x, program.y]) if (axis.param in values) values[axis.param] = beatsTo(axis, values[axis.param], bpm);
      // An echo behind the effect whose time is on neither axis still keeps the beat.
      if (thenType === 'SpaceEcho' && !('then.rate' in values)) values['then.rate'] = padEchoSeconds(bpm) * 1000;
      const now = node.context.currentTime;
      if (wasOn && !on) silentFrom = now + PAD_TAIL_SECONDS;
      const fromRest = on && !wasOn && now >= silentFrom;
      wasOn = on;
      sweep?.set(on, values['lfo.rate'] ?? 1);
      const changed: Record<string, number> = {};
      const changedThen: Record<string, number> = {};
      for (const [key, value] of Object.entries(values)) {
        if (last[key] === value) continue;
        if (key === 'wet') setEffectWet(node, value / 100);
        else if (key === 'then.wet') { if (second) setEffectWet(second, value / 100); }
        else if (key === 'level' || key === 'lfo.rate') continue; // the slot's loudness, the engine's; an effect's own `level` is not meant
        else if (key.startsWith('then.')) changedThen[key.slice(5)] = value;
        else changed[key] = value;
      }
      if (second && Object.keys(changedThen).length > 0) applyEffectParametersDiff(second, thenType, changedThen);
      last = values;
      // Pressed with an empty tape: straight to the delay time under the finger. The slow tape glide
      // is for a move while it sounds.
      if (fromRest && node instanceof SpaceEchoEffect && 'rate' in changed) {
        node.setRate(changed.rate);
        delete changed.rate;
      }
      if (Object.keys(changed).length > 0) applyEffectParametersDiff(node, type, changed);
    },
    dispose() { sweep?.dispose(); node.dispose(); second?.dispose(); soften?.dispose(); },
  };
}

/** Call once before the engine is built: loads the pad's worklet file. */
export async function realPadDeps(onError: (message: string) => void): Promise<XyPadDeps> {
  const ctx = Tone.getContext().rawContext as AudioContext;
  await ensurePadWorklet(ctx);
  // The bank memory is kept in the worklet under this number. It starts at 0 with every call, so the
  // app's one pad finds its banks again after it was closed; pads that share these deps get one each.
  let bankKeys = 0;
  return {
    ctx,
    createSlotNode: async (program, recordFeed, banks) => {
      const own = program.worklet ? createWorkletSlot(ctx, program, banks?.key ?? 0) : null;
      if (program.looper && program.then) return createLooperThen(ctx, program, recordFeed);
      if (program.looper) return own ? beside(ctx, createLooperNode(ctx, program, recordFeed), own) : createLooperNode(ctx, program, recordFeed);
      return own ?? createEffectNode(program);
    },
    createBanks: () => createBanks(ctx, bankKeys++),
    createLimiter() {
      const node = new AudioWorkletNode(ctx, 'xy-pad-limiter', { numberOfInputs: 1, numberOfOutputs: 1, outputChannelCount: [2] });
      return { node, dispose: () => endWorklet(node) };
    },
    createSum() {
      const node = new AudioWorkletNode(ctx, 'xy-pad-sum', { numberOfInputs: 2, numberOfOutputs: 1, outputChannelCount: [2] });
      return { node, dispose: () => endWorklet(node) };
    },
    createSpace() {
      const node = new AudioWorkletNode(ctx, 'xy-pad-space', { numberOfInputs: 2, numberOfOutputs: 1, outputChannelCount: [2] });
      return { node, setSeconds: (seconds) => node.port.postMessage({ type: 'set', seconds }), dispose: () => endWorklet(node) };
    },
    onError,
  };
}

/**
 * The real nodes of the X/Y effect pad: registry effects, the beat looper and the limiter.
 * XyPadEngine takes these through its `deps`; tests give it plain nodes.
 */
import * as Tone from 'tone';
import { endWorklet } from '../audio/endWorklet';
import { installIdleGate } from '../audio/idleGate';
import { createEffect } from '../factories/EffectFactory';
import { getDefaultEffectParameters } from '../factories/effectDefaultParameters';
import { applyEffectParametersDiff, setEffectWet } from '../tone/EffectParameterEngine';
import { looperSettings, type PadProgram } from '../../lib/xypad/padPrograms';
import type { EffectConfig } from '../../types/instrument/effects';
import type { PadSlotNode, XyPadDeps } from './XyPadEngine';

const workletReady = new WeakMap<BaseAudioContext, Promise<void>>();

function ensurePadWorklet(ctx: AudioContext): Promise<void> {
  let ready = workletReady.get(ctx);
  if (!ready) {
    const base = (import.meta as { env?: { BASE_URL?: string } }).env?.BASE_URL ?? '/';
    // The idle gate first: it is what makes endWorklet stop a dropped processor.
    ready = installIdleGate(ctx).then(() => ctx.audioWorklet.addModule(`${base}worklets/xy-pad.worklet.js`));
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

async function createEffectNode(program: PadProgram): Promise<PadSlotNode> {
  const type = program.effectType as EffectConfig['type'];
  const config: EffectConfig = {
    id: `xy-pad-${program.id}`,
    category: 'tonejs',
    type,
    enabled: true,
    wet: 100,
    parameters: { ...getDefaultEffectParameters(type), ...program.parameters },
  };
  const node = await createEffect(config) as Tone.ToneAudioNode;
  setEffectWet(node, 1);
  let last: Record<string, number> = {};
  return {
    input: node,
    output: node,
    apply(values) {
      const changed: Record<string, number> = {};
      for (const [key, value] of Object.entries(values)) {
        if (last[key] === value) continue;
        if (key === 'wet') setEffectWet(node, value / 100);
        else changed[key] = value;
      }
      last = values;
      if (Object.keys(changed).length > 0) applyEffectParametersDiff(node, type, changed);
    },
    dispose() { node.dispose(); },
  };
}

/** Call once before the engine is built: loads the pad's worklet file. */
export async function realPadDeps(onError: (message: string) => void): Promise<XyPadDeps> {
  const ctx = Tone.getContext().rawContext as AudioContext;
  await ensurePadWorklet(ctx);
  return {
    ctx,
    createSlotNode: async (program, recordFeed) =>
      program.looper ? createLooperNode(ctx, program, recordFeed) : createEffectNode(program),
    createLimiter() {
      const node = new AudioWorkletNode(ctx, 'xy-pad-limiter', { numberOfInputs: 1, numberOfOutputs: 1, outputChannelCount: [2] });
      return { node, dispose: () => endWorklet(node) };
    },
    onError,
  };
}

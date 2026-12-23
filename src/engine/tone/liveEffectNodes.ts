/**
 * Finds the live nodes and scope taps of an effect from its id, wherever it
 * runs: master chain, isolation slot, instrument chain, or a mixer chain
 * (channel, group, send). One effect can run in several of them at once.
 */
import type * as Tone from 'tone';
import { getNativeAudioNode } from '@utils/audio-context';
import { tapWhileRead } from '../audio/signalPresence';
import { getChannelEffectsManager } from '../ChannelEffectsManager';
import { getChannelRoutedEffectsManager } from './ChannelRoutedEffects';

export type EffectAnalysers = { pre: AnalyserNode; post: AnalyserNode };

/** The effect itself, not the factory's gain compensation around it. */
const unwrap = (node: Tone.ToneAudioNode): Tone.ToneAudioNode =>
  (node as { _innerEffect?: Tone.ToneAudioNode })._innerEffect ?? node;

/** Copies in the isolation slots and the mixer chains; no other chain keeps analysers for these. */
function routedNodes(effectId: string): Tone.ToneAudioNode[] {
  return [
    ...(getChannelRoutedEffectsManager()?.getSlotEffectNodes(effectId) ?? []),
    ...getChannelEffectsManager().getEffectNodes(effectId),
  ];
}

/** Every live node of an effect. ToneEngine hands in those of its master and instrument chains: importing the chains
 *  here would put this file in the store's import cycle. */
export function getLiveEffectNodes(
  effectId: string, master: Tone.ToneAudioNode | undefined, instrumentNodes: readonly Tone.ToneAudioNode[],
): Tone.ToneAudioNode[] {
  return [...(master ? [master] : []), ...routedNodes(effectId), ...instrumentNodes].map(unwrap);
}

type Scope = EffectAnalysers & { nodes: readonly Tone.ToneAudioNode[]; read: () => void; untap: () => void };
// Keyed by the first tapped node, so a scope goes with the effect it listens to.
const scopes = new WeakMap<object, Scope>();

/** Pre/post analysers of an effect in a slot or mixer chain, or null. Ask again per frame: they only listen while read. */
export function getRoutedEffectAnalysers(effectId: string, instrumentNodes: readonly Tone.ToneAudioNode[]): EffectAnalysers | null {
  if (routedNodes(effectId).length === 0) return null;

  const nodes = getLiveEffectNodes(effectId, undefined, instrumentNodes);
  let scope = scopes.get(nodes[0]);
  if (!scope || scope.nodes.length !== nodes.length || nodes.some((n, i) => n !== scope!.nodes[i])) {
    scope?.untap();
    const ends = nodes.flatMap((n) => {
      const input = n.input ? getNativeAudioNode(n.input) : null;
      const output = n.output ? getNativeAudioNode(n.output) : null;
      return input && output ? [{ input, output }] : [];
    });
    if (ends.length === 0) return null;
    const [pre, post] = [0, 1].map(() => {
      const analyser = ends[0].input.context.createAnalyser();
      analyser.fftSize = 2048;
      analyser.smoothingTimeConstant = 0.8;
      return analyser;
    });
    scope = { nodes, pre, post, ...tapWhileRead(ends.flatMap(({ input, output }) => [[input, pre], [output, post]] as const)) };
    scopes.set(nodes[0], scope);
  }
  scope.read();
  return scope;
}

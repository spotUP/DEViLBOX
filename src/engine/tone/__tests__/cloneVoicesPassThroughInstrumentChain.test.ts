/**
 * Per-voice clones (Sampler/Player on tracker channels) pass through the
 * instrument effect chain.
 *
 * triggerNoteAttack plays a new Tone.Player clone per note. The clone is not
 * the instrument instance, so the instance's effect chain never heard it and
 * every effect added in the instrument panel was silent (2026-12-16). Clones
 * now feed a per-channel chain input whose chain output is the voice source.
 */
import { describe, it, expect, vi } from 'vitest';

const { Gain } = vi.hoisted(() => {
  class Gain {
    targets: unknown[] = [];
    connect = (d: unknown) => { this.targets.push(d); };
    disconnect = (d?: unknown) => { this.targets = d === undefined ? [] : this.targets.filter((t) => t !== d); };
    dispose = () => {};
  }
  return { Gain };
});
vi.mock('tone', () => ({
  Gain,
  getContext: () => ({ rawContext: { createAnalyser: () => ({}) } }),
}));
vi.mock('@typedefs/synth', () => ({ isDevilboxSynth: () => false }));
vi.mock('@utils/audio-context', () => ({ getNativeAudioNode: () => null }));
vi.mock('../../audio/signalPresence', () => ({ tapWhileSounding: () => () => {}, tapWhileRead: () => ({ read: () => {}, untap: () => {} }) }));
vi.mock('../../InstrumentFactory', () => ({ InstrumentFactory: { createEffect: async () => new Gain() } }));
vi.mock('../../InstrumentAnalyser', () => ({ InstrumentAnalyser: class {} }));
vi.mock('../../ChannelFilterManager', () => ({ getChannelFilterManager: () => ({ getInput: () => ({}), getOutput: () => ({}) }) }));
vi.mock('../connectAudio', () => ({ connectAudio: (s: { connect: (d: unknown) => void }, d: unknown) => s.connect(d) }));

import { cloneChainInput, rebuildInstrumentEffects, type InstrumentEffectsContext } from '../InstrumentEffectsChain';
import type { VoiceState } from '../ChannelRouting';
import type { EffectConfig } from '@typedefs/instrument';

type FakeGain = InstanceType<typeof Gain>;
const key = (id: number, ch: number) => (id << 16) | (ch < 0 ? 0xffff : ch);
const channelFromKey = (k: number) => ((k & 0xffff) === 0xffff ? -1 : k & 0xffff);
const reverb = [{ id: 'fx1', type: 'Reverb', enabled: true }] as unknown as EffectConfig[];
const settle = () => new Promise((r) => setTimeout(r, 0));

describe('per-voice clone on a tracker channel', () => {
  it('reaches its voice gain through the instrument effect chain', async () => {
    const sampler = new Gain();
    const masterInput = new Gain();
    const clone = new Gain();
    const v = { instrument: clone, nodes: { gain: new Gain() } } as unknown as VoiceState;
    const chains = new Map<number, { effects: FakeGain[]; output: FakeGain }>();
    const c = {
      instruments: new Map([[key(6, -1), sampler]]),
      instrumentEffectChains: chains,
      instrumentEffectNodes: new Map(),
      instrumentAnalysers: new Map(),
      activeVoices: new Map([[1, [v]]]),
      masterInput,
      getInstrumentOutputDestination: () => masterInput,
      channelFromKey,
    } as unknown as InstrumentEffectsContext;

    // What ToneEngine.voiceSource does for a clone.
    const input = cloneChainInput(c, key(6, 1), sampler, reverb) as unknown as FakeGain;
    clone.connect(input);
    v.chainInput = input as never;
    await settle();

    const chain = chains.get(key(6, 1))!;
    expect(chain.effects).toHaveLength(1);
    expect(input.targets).toContain(chain.effects[0]);
    expect(chain.effects[0].targets).toContain(chain.output);
    expect(chain.output.targets).toContain(v.nodes.gain);
    expect(chain.output.targets).not.toContain(masterInput);
    expect(v.nodes.source).toBe(chain.output);
    // Same owner: the input is reused, not rebuilt per note.
    expect(cloneChainInput(c, key(6, 1), sampler, reverb)).toBe(input);

    // A panel edit (rebuild) reaches the clone chain too.
    await rebuildInstrumentEffects(c, 6, [...reverb, { id: 'fx2', type: 'Delay', enabled: true } as unknown as EffectConfig]);
    const rebuilt = chains.get(key(6, 1))!;
    expect(rebuilt).not.toBe(chain);
    expect(rebuilt.effects).toHaveLength(2);
    expect(input.targets).toContain(rebuilt.effects[0]);
    expect(input.targets).not.toContain(chain.effects[0]);
    expect(v.nodes.source).toBe(rebuilt.output);
  });
});

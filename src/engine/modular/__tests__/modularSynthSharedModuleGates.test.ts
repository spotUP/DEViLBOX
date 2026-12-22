/**
 * Shared modules (arpeggiator, sample and hold) never heard of a played note, so an arpeggiator in a patch
 * did not move.
 */
import { describe, it, expect, beforeAll, afterEach, vi } from 'vitest';
import { installRealWebAudio } from '@/test/audio/realWebAudio';
import { setDevilboxAudioContext } from '@/utils/audio-context';
import { MODULAR_INIT_PATCH } from '@/constants/modularPresets';
import type { ModuleInstance, ModularPatchConfig } from '@/types/modular';
import type { ModularSynth } from '../ModularSynth';
import type { ModularVoice } from '../ModularVoice';

const RATE = 48000;
let ctx: OfflineAudioContext;

beforeAll(() => { installRealWebAudio(); });
afterEach(() => { vi.useRealTimers(); });

const moduleOf = (synth: ModularSynth, id: string): ModuleInstance =>
  (synth as unknown as { graph: { wake(): { voices: ModularVoice[] } } }).graph.wake().voices[0].getModule(id)!;

/** Init patch with a sine oscillator, edited. */
function patch(edit: (p: ModularPatchConfig) => void = () => {}): ModularPatchConfig {
  const p = structuredClone(MODULAR_INIT_PATCH);
  p.modules.find((m) => m.id === 'vco1')!.parameters.waveform = 0;
  edit(p);
  return p;
}

async function build(config: ModularPatchConfig, seconds = 1): Promise<ModularSynth> {
  ctx = new OfflineAudioContext(1, RATE * seconds, RATE);
  setDevilboxAudioContext(ctx as unknown as AudioContext);
  const { ModularSynth } = await import('../ModularSynth');
  const synth = new ModularSynth(config);
  synth.output.connect(ctx.destination);
  return synth;
}

describe('note gates of shared modules', () => {
  const withArp = (polyphony: number) => patch((p) => {
    p.polyphony = polyphony;
    p.modules.push({ id: 'arp', descriptorId: 'Arpeggiator', parameters: { rate: 0.5 } });
  });
  const cvOf = (synth: ModularSynth): number =>
    (moduleOf(synth, 'arp').ports.get('cv')!.node as ConstantSourceNode).offset.value;
  /** Every CV value the arpeggiator gives in the next `steps` of 1 beat at most, in octaves. */
  const run = (synth: ModularSynth): number[] => {
    const seen = new Set<number>();
    for (let i = 0; i < 40; i++) { vi.advanceTimersByTime(125); seen.add(Math.round(cvOf(synth) * 12)); }
    return [...seen].sort((a, b) => a - b);
  };

  it.each([1, 4])('the arpeggiator steps through the held notes with %i voice(s)', async (polyphony) => {
    const synth = await build(withArp(polyphony));
    vi.useFakeTimers();
    synth.triggerAttack(60, 0, 0.5);
    synth.triggerAttack(64, 0, 0.5);
    synth.triggerAttack(67, 0, 0.5);
    run(synth); // past the first partial round
    // Semitones from the last key, which the oscillator already plays.
    expect(run(synth)).toEqual([-7, -3, 0]);
    synth.triggerRelease(64);
    vi.advanceTimersByTime(4000);
    expect(run(synth)).toEqual([-7, 0]);
    synth.triggerRelease(60);
    synth.triggerRelease(67);
    expect(vi.getTimerCount()).toBeLessThanOrEqual(1); // the step timer is gone; a gate-off may be left
    synth.dispose();
  });

  it('stopping the song stops the arpeggiator, also for keys whose voice was taken', async () => {
    const synth = await build(withArp(1));
    vi.useFakeTimers();
    synth.triggerAttack(60, 0);
    synth.triggerAttack(64, 0);
    expect(vi.getTimerCount()).toBe(1);
    synth.releaseAll();
    expect(vi.getTimerCount()).toBe(0);
    synth.dispose();
  });

  it('sample and hold takes a new value on each note', async () => {
    const synth = await build(patch((p) => { p.modules.push({ id: 'sh', descriptorId: 'SampleHold', parameters: {} }); }));
    const gateOn = vi.spyOn(moduleOf(synth, 'sh'), 'gateOn');
    synth.triggerAttack(60, 0);
    expect(gateOn).toHaveBeenCalledOnce();
  });
});

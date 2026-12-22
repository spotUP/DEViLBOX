/**
 * MODULARSYNTH-EDITS-SILENT: a knob, cable or module edit in the modular editor reached the store only; the sounding
 * synth kept the old patch. applyConfig brings the live graph to the edited patch and touches only what changed.
 * Real Web Audio on a never-rendered offline context (no device is opened).
 */
import { describe, it, expect, beforeAll, vi } from 'vitest';
import { installRealWebAudio } from '@/test/audio/realWebAudio';
import { setDevilboxAudioContext } from '@/utils/audio-context';
import { MODULAR_INIT_PATCH } from '@/constants/modularPresets';
import type { ModuleInstance, ModularPatchConfig } from '@/types/modular';
import type { ModularSynth } from '../ModularSynth';
import type { ModularVoice } from '../ModularVoice';

beforeAll(() => {
  installRealWebAudio();
  setDevilboxAudioContext(new OfflineAudioContext(2, 48000, 48000) as unknown as AudioContext);
});

const live = (synth: ModularSynth) => (synth as unknown as { graph: { wake(): { voices: ModularVoice[] } } }).graph.wake().voices;
const moduleOf = (synth: ModularSynth, id: string, voice = 0): ModuleInstance => live(synth)[voice].getModule(id)!;

/** The store hands out frozen objects; the engine must never write to them. */
function frozen(patch: ModularPatchConfig): ModularPatchConfig {
  const freeze = (o: object): void => {
    Object.values(o).forEach((v) => { if (v && typeof v === 'object') freeze(v); });
    Object.freeze(o);
  };
  freeze(patch);
  return patch;
}

function edited(edit: (p: ModularPatchConfig) => void, from: ModularPatchConfig = MODULAR_INIT_PATCH): ModularPatchConfig {
  const patch = structuredClone(from);
  edit(patch);
  return frozen(patch);
}

const withLfo = edited((p) => {
  p.modules.push({ id: 'lfo1', descriptorId: 'LFO', parameters: { rate: 2 } });
  p.connections.push({
    id: 'cLfo', amount: 1,
    source: { moduleId: 'lfo1', portId: 'output' }, target: { moduleId: 'vcf1', portId: 'cutoff' },
  });
});

async function build(patch: ModularPatchConfig): Promise<ModularSynth> {
  const { ModularSynth } = await import('../ModularSynth');
  return new ModularSynth(patch);
}

describe('ModularSynth patch edits reach the sounding synth', () => {
  it('a cutoff knob moves the live filter of every voice and keeps the held note', async () => {
    const start = edited((p) => { p.polyphony = 2; });
    const synth = await build(start);
    synth.triggerAttack(60, 0);
    const [first, second] = live(synth);
    const filter = moduleOf(synth, 'vcf1');
    synth.applyConfig(edited((p) => { p.modules[1].parameters.cutoff = 500; }, start));
    expect(moduleOf(synth, 'vcf1')).toBe(filter);
    expect([0, 1].map((v) => moduleOf(synth, 'vcf1', v).getParam('cutoff'))).toEqual([500, 500]);
    expect(live(synth)).toEqual([first, second]);
    expect(first.isActive).toBe(true);
    synth.dispose();
  });

  it('a knob of a shared module (LFO rate) moves too, by applyConfig and by set', async () => {
    const synth = await build(withLfo);
    synth.applyConfig(edited((p) => { p.modules.at(-1)!.parameters.rate = 7; }, withLfo));
    expect(moduleOf(synth, 'lfo1').getParam('rate')).toBe(7);
    synth.set('lfo1.rate', 9);
    expect(moduleOf(synth, 'lfo1').getParam('rate')).toBe(9);
    synth.dispose();
  });

  it('moving a module or the camera does no engine work', async () => {
    const synth = await build(edited(() => {}));
    const setParam = vi.spyOn(moduleOf(synth, 'vcf1'), 'setParam');
    const disconnect = vi.spyOn(moduleOf(synth, 'vco1').ports.get('output')!.node!, 'disconnect');
    synth.applyConfig(edited((p) => {
      p.modules[1].position = { x: 1, y: 2 };
      p.camera = { x: 5, y: 5, zoom: 2 };
      p.viewMode = 'canvas';
    }));
    expect(setParam).not.toHaveBeenCalled();
    expect(disconnect).not.toHaveBeenCalled();
    synth.dispose();
  });

  it('adding and removing modules and cables rewires the live graph', async () => {
    const synth = await build(edited(() => {}));
    const filter = moduleOf(synth, 'vcf1');
    const vcoOut = moduleOf(synth, 'vco1').ports.get('output')!.node!;

    synth.applyConfig(withLfo);
    const lfo = moduleOf(synth, 'lfo1');
    expect(lfo.getParam('rate')).toBe(2);
    expect(moduleOf(synth, 'vcf1')).toBe(filter);

    const lfoDispose = vi.spyOn(lfo, 'dispose');
    synth.applyConfig(edited(() => {}));
    expect(lfoDispose).toHaveBeenCalledOnce();
    expect(moduleOf(synth, 'lfo1')).toBeUndefined();

    const connect = vi.spyOn(vcoOut, 'connect');
    const disconnect = vi.spyOn(vcoOut, 'disconnect');
    synth.applyConfig(edited((p) => { p.connections = p.connections.filter((c) => c.id !== 'conn1'); }));
    expect(disconnect).toHaveBeenCalled();
    expect(connect).not.toHaveBeenCalled();
    synth.applyConfig(edited(() => {}));
    expect(connect).toHaveBeenCalledOnce();
    synth.dispose();
  });

  it('a new voice count rebuilds the voices and frees the shared modules', async () => {
    const synth = await build(withLfo);
    const lfoDispose = vi.spyOn(moduleOf(synth, 'lfo1'), 'dispose');
    synth.applyConfig(edited((p) => { p.polyphony = 4; }, withLfo));
    expect(live(synth)).toHaveLength(4);
    expect(lfoDispose).toHaveBeenCalledOnce();
    synth.dispose();
  });
});

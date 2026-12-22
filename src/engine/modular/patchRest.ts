/**
 * When a modular patch is silent: which patches sound without a key (drones), and how long a patch can still sound
 * after its last key. Read from the cables and parameters, so the synth knows it without running the graph.
 */
import type { ModularModuleInstance, ModularPatchConfig } from '../../types/modular';
import { echoTailSeconds } from '../tone/sleepingGraph';

/** Inputs whose signal a module passes on; control inputs (cv, sidechain, modulator) are left out. */
const AUDIO_INPUTS = ['input', 'in1', 'in2', 'in3', 'in4', 'carrier'];
const MARGIN = 0.2;
/** Largest delay time of the Delay module, which a cable on its time can reach. */
const MAX_DELAY = 2;

const param = (module: ModularModuleInstance, id: string, fallback: number) => module.parameters[id] ?? fallback;
const byId = (patch: ModularPatchConfig, id: string) => patch.modules.find((m) => m.id === id);
/** Cables into a module, optionally only into the ports given. A cable turned to zero carries nothing. */
const cablesInto = (patch: ModularPatchConfig, id: string, ports?: string[]) =>
  patch.connections.filter((c) => c.target.moduleId === id && c.amount !== 0 && (!ports || ports.includes(c.target.portId)));

/** True when the patch sounds without a key. Unknown modules count as sounding, so a doubt keeps the patch awake. */
export function soundsWithoutKey(patch: ModularPatchConfig): boolean {
  const visiting = new Set<string>();
  const fed = (id: string, ports: string[]) =>
    cablesInto(patch, id, ports).some((c) => sounds(c.source.moduleId, c.source.portId));
  const sounds = (id: string, port: string): boolean => {
    const module = byId(patch, id);
    if (!module || visiting.has(id)) return false; // a loop brings no sound of its own
    visiting.add(id);
    const result = ((): boolean => {
      switch (module.descriptorId) {
        case 'ADSR': return false; // closed without a key, whatever its gate input says
        case 'MIDIIn':
        case 'Arpeggiator': return port !== 'gate'; // pitch and velocity keep their last value
        case 'VCA': return fed(id, ['input']) && (param(module, 'bias', 0) !== 0 || fed(id, ['cv']));
        case 'Waveshaper': // tube and bit curves and a bias turn silence into a constant level
          return param(module, 'bias', 0) !== 0 || [2, 5].includes(Math.floor(param(module, 'curve', 0))) || fed(id, AUDIO_INPUTS);
        case 'VCF':
        case 'Delay':
        case 'Reverb':
        case 'Mixer':
        case 'Compressor':
        case 'RingModulator':
        case 'Output': return fed(id, AUDIO_INPUTS);
        default: return true;
      }
    })();
    visiting.delete(id);
    return result;
  };
  return patch.modules.some((m) => m.descriptorId === 'Output' && sounds(m.id, 'output'));
}

/** True when an audio cable leads back to its own module: how long that rings cannot be told from the patch. */
function hasAudioLoop(patch: ModularPatchConfig): boolean {
  const reaches = (from: string, goal: string, seen: Set<string>): boolean =>
    cablesInto(patch, from, AUDIO_INPUTS).some(({ source: { moduleId } }) => {
      if (moduleId === goal) return true;
      if (seen.has(moduleId)) return false;
      seen.add(moduleId);
      return reaches(moduleId, goal, seen);
    });
  return patch.modules.some((m) => reaches(m.id, m.id, new Set()));
}

/** Seconds a module can go on after its input or key has ended. */
function moduleTail(patch: ModularPatchConfig, module: ModularModuleInstance): number {
  const cabled = (...ports: string[]) => cablesInto(patch, module.id, ports).length > 0;
  switch (module.descriptorId) {
    case 'Delay':
      return cabled('feedback') ? Infinity
        : echoTailSeconds(cabled('time') ? MAX_DELAY : param(module, 'time', 0.25), param(module, 'feedback', 0.3));
    case 'Reverb': {
      const { size, decay } = module.parameters;
      const loop = 0.047 * (size === undefined ? 1 : 0.5 + 1.5 * size);
      return 0.2 * param(module, 'predelay', 0) + echoTailSeconds(loop, decay === undefined ? 0.7 : 0.3 + 0.65 * decay);
    }
    case 'VCF': { // a resonant filter rings 80 dB down in 9.2 time constants of Q / (pi f)
      const resonance = cabled('resonance') ? 30 : param(module, 'resonance', 1);
      const cutoff = cabled('cutoff') ? 20 : Math.max(20, param(module, 'cutoff', 1000));
      return (9.2 * Math.max(0.7, 10 ** (resonance / 20))) / (Math.PI * cutoff);
    }
    default: return 0;
  }
}

/** Seconds the patch can still sound after its last key is released; Infinity for a drone. */
export function patchTailSeconds(patch: ModularPatchConfig): number {
  if (soundsWithoutKey(patch) || hasAudioLoop(patch)) return Infinity;
  const release = Math.max(0, ...patch.modules.filter((m) => m.descriptorId === 'ADSR').map((m) => param(m, 'release', 0.3)));
  return patch.modules.reduce((sum, m) => sum + moduleTail(patch, m), release + MARGIN);
}

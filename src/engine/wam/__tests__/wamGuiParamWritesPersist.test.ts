/**
 * WAM editor knobs are the plugin's own GUI, which writes straight to its
 * audio node. Those writes never reached the store, so every master chain
 * rebuild (add/remove/reorder/toggle any effect) recreated the node at plugin
 * defaults and left the open GUI driving the disposed node: Vox Treble/Middle
 * and TS9 Drive/Tone/Level did nothing. WAMEffectNode now reports GUI writes
 * so the editor persists them, and keeps its own writes silent.
 */
import { describe, it, expect, vi } from 'vitest';

vi.mock('tone', () => {
  class Gain {
    gain = { value: 1 };
    connect() { return this; }
    disconnect() { return this; }
    dispose() { return this; }
  }
  class ToneAudioNode {}
  return { Gain, ToneAudioNode };
});
vi.mock('@/utils/audio-context', () => ({
  getDevilboxAudioContext: () => ({}),
  getNativeAudioNode: (n: unknown) => n,
}));
vi.mock('../WAMSynth', () => ({ WAMSynth: { initializeHost: () => new Promise(() => {}) } }));

import { WAMEffectNode } from '../WAMEffectNode';

class FakeFaustWamNode {
  values: Record<string, number> = {};
  setParamValue(id: string, value: number) { this.values[id] = value; }
  async setParameterValues(v: Record<string, { value: number }>) {
    for (const [id, p] of Object.entries(v)) this.values[id] = p.value;
  }
}

type Internals = { _wamInstance: object; _wamNode: FakeFaustWamNode; _reportGuiParamWrites(n: FakeFaustWamNode): void };

describe('WAM GUI parameter writes', () => {
  it('reach the node and are reported; host writes are not echoed', async () => {
    const node = new WAMEffectNode({ moduleUrl: 'https://example.invalid/x/index.js' });
    const wam = new FakeFaustWamNode();
    const n = node as unknown as Internals;
    n._wamInstance = {};
    n._wamNode = wam;
    n._reportGuiParamWrites(wam);

    const seen: [string, number][] = [];
    node.onGuiParamChange((id, v) => seen.push([id, v]));

    // What a webaudio-knob input listener does in the Faust GUI
    wam.setParamValue('/GuitarAmpSim60s/Treble', 0.9);
    await wam.setParameterValues({ '/TS9_OverdriveFaustGenerated/TubeScreamer/tone': { value: 700 } });
    expect(wam.values['/GuitarAmpSim60s/Treble']).toBe(0.9);
    expect(seen).toEqual([
      ['/GuitarAmpSim60s/Treble', 0.9],
      ['/TS9_OverdriveFaustGenerated/TubeScreamer/tone', 700],
    ]);

    // The registry reapplying stored values after a rebuild must not loop back
    await node.setParameter('/GuitarAmpSim60s/Middle', 0.2);
    expect(wam.values['/GuitarAmpSim60s/Middle']).toBe(0.2);
    expect(seen).toHaveLength(2);
  });
});

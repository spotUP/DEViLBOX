/**
 * The stereo separation setting was only audible on libopenmpt and direct-routed WASM engines (2026-12-17):
 * channel strips (sample players, Tone synths), the synth bus (Furnace chips) and per-channel native lanes merge
 * at ToneEngine's master without passing the replayer's StereoSeparationNode. The tracker replayer now applies the
 * resolved value at ToneEngine's master stage (masterEffectsInput -> masterSeparation), which every engine passes,
 * and keeps its own node at identity so nothing is separated twice. DJ decks mix outside ToneEngine's master, so
 * they keep applying the value in their own node.
 */
import { describe, expect, it, vi } from 'vitest';

const seen = vi.hoisted(() => ({ master: [] as number[], nodes: [] as number[][] }));

vi.mock('tone', async (orig) => {
  const node = () => ({ connect() {}, disconnect() {}, dispose() {}, gain: { value: 1, rampTo() {}, setValueAtTime() {}, cancelScheduledValues() {} } });
  return { ...(await orig<object>()), Gain: function () { return node(); }, Panner: function () { return { ...node(), pan: { value: 0, rampTo() {} } }; } };
});
vi.mock('../StereoSeparationNode', () => ({
  StereoSeparationNode: function () {
    const values: number[] = [];
    seen.nodes.push(values);
    return { inputTone: {}, outputTone: { connect() {}, disconnect() {} }, setSeparation: (v: number) => values.push(v), dispose() {} };
  },
}));
vi.mock('../ToneEngine', () => {
  const engine: unknown = new Proxy({}, {
    get: (_t, k: string) => (k === 'setMasterStereoSeparation' ? (v: number) => seen.master.push(v) : () => undefined),
  });
  return { getToneEngine: () => engine, ToneEngine: { getInstance: () => engine } };
});
vi.mock('../dj/DeckScratchBuffer', () => ({
  DeckScratchBuffer: function () { return new Proxy({}, { get: (_t, key) => (key === 'then' ? undefined : () => undefined) }); },
  TRACKER_SCRATCH_BUFFER_ID: 'tracker',
}));

import { TrackerReplayer } from '../TrackerReplayer';

describe('stereo separation reaches every engine through one master stage', () => {
  it('the tracker replayer drives the ToneEngine master stage and keeps its own node at identity', () => {
    seen.master.length = 0; seen.nodes.length = 0;
    const replayer = new TrackerReplayer();
    const own = seen.nodes[0];
    replayer.setStereoSeparationMode('modplug');
    replayer.setModplugSeparation(30);
    expect(seen.master.at(-1)).toBe(30);
    expect(own.at(-1)).toBe(100);
    replayer.setModplugSeparation(180);
    expect(seen.master.at(-1)).toBe(180);
    expect(own.every((v) => v === 100)).toBe(true);
  });

  it('a DJ deck applies the value in its own node and leaves the master stage alone', () => {
    seen.master.length = 0; seen.nodes.length = 0;
    const deck = new TrackerReplayer({ connect() {} } as never);
    deck.setStereoSeparationMode('modplug');
    deck.setModplugSeparation(40);
    expect(seen.nodes[0].at(-1)).toBe(40);
    expect(seen.master).toEqual([]);
  });

  // Owner 2026-12-26: Hybrid songs play at their own full width, as in the WAV files; every other format keeps the setting.
  it.each(['modplug', 'pt2'] as const)('an Amiga Hybrid song plays at its own full width in %s mode, the next song at the setting', (mode) => {
    seen.master.length = 0; seen.nodes.length = 0;
    const replayer = new TrackerReplayer();
    const hold = (song: object): void => { Object.assign(replayer, { song, routedNativeEngines: new Set(['AmigaHybridSynth']) }); };
    const set = (): void => { replayer.setStereoSeparation(50); replayer.setModplugSeparation(50); replayer.setStereoSeparationMode(mode); };
    hold({ amigaHybridFileData: new ArrayBuffer(1) }); set();
    expect(seen.master.at(-1)).toBe(100);
    hold({}); set();
    expect(seen.master.at(-1)).toBe(50);
  });
});

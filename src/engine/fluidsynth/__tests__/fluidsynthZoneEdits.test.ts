// @vitest-environment node
/**
 * GF-7: a zone edit reaches the engine as a SoundFont file with the edit written in. FluidSynth cannot change a
 * zone of a loaded font, so the edited copy is loaded under its own bank offset, the instrument's slot moves to
 * it, and the copy it replaces is unloaded.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { parseSf2, sf2Zones } from '@/lib/soundfont/sf2Zones';

vi.mock('@/utils/audio-context', () => {
  const ctx = {
    sampleRate: 48000,
    destination: {},
    createGain: () => ({ gain: { value: 1 }, connect() {}, disconnect() {} }),
    audioWorklet: { addModule: async () => {} },
  };
  return { getDevilboxAudioContext: () => ctx, noteToMidi: () => 60 };
});

type Msg = Record<string, unknown> & { type: string };
interface FakeNode { posted: Msg[]; reply(data: Msg): void }
let nodes: FakeNode[];
const font = readFileSync(resolve(__dirname, '../../../../public/fluidsynth/default.sf2'));

beforeEach(() => {
  vi.resetModules();
  vi.useFakeTimers();
  nodes = [];
  const g = globalThis as Record<string, unknown>;
  g.fetch = async (url: string) => ({
    ok: true, status: 200, text: async () => '',
    arrayBuffer: async () => (String(url).endsWith('default.sf2') ? new Uint8Array(font).buffer : new ArrayBuffer(8)),
  });
  g.AudioWorkletNode = class {
    posted: Msg[] = [];
    port = { onmessage: null as ((e: { data: unknown }) => void) | null, postMessage: (m: Msg) => { this.posted.push(m); } };
    constructor() { nodes.push(this as unknown as FakeNode); }
    connect() {}
    disconnect() {}
    reply(data: Msg) { this.port.onmessage?.({ data }); }
  };
});
afterEach(() => { vi.useRealTimers(); });

const settle = async () => { await vi.advanceTimersByTimeAsync(300); };
const editedLoads = (node: FakeNode) => node.posted.filter((m) => m.type === 'loadSF2' && typeof m.key === 'string');

describe('FluidSynth zone edits', () => {
  it('loads the font with the edited zone, moves the slot to it and unloads the copy it replaces', async () => {
    const { FluidSynthSynthImpl } = await import('../FluidSynthSynth');
    const synth = new FluidSynthSynthImpl({ program: 127 });
    await settle();
    const node = nodes[0];
    node.reply({ type: 'ready' });
    await settle();
    node.reply({ type: 'sf2Loaded' });
    await settle();
    expect(editedLoads(node)).toHaveLength(0);

    synth.applyConfig({ zoneEdits: { '1': { rootKey: 60, keyLow: 40 } } });
    await settle();
    const first = editedLoads(node);
    expect(first).toHaveLength(1);
    // The engine receives the edited zone, in the file form it reads
    expect(sf2Zones(parseSf2(first[0].data as Uint8Array), 0, 127)[0]).toMatchObject({ id: 1, rootKey: 60, keyLow: 40, keyHigh: 127 });
    expect(first[0].bankOffset).toBe(256);

    // Until the copy is in, the slot stays on the font it had
    expect(node.posted.filter((m) => m.type === 'bankSelect').at(-1)).toMatchObject({ channel: synth.slot, bank: 0 });
    node.reply({ type: 'sf2Loaded', key: first[0].key, id: 7, presets: [] });
    await settle();
    expect(node.posted.filter((m) => m.type === 'bankSelect').at(-1)).toMatchObject({ channel: synth.slot, bank: 256 });
    expect(node.posted.filter((m) => m.type === 'programChange').at(-1)).toMatchObject({ channel: synth.slot, program: 127 });

    // A knob drag: several edits inside the settle time load one font
    synth.applyConfig({ zoneEdits: { '1': { rootKey: 61 } } });
    synth.applyConfig({ zoneEdits: { '1': { rootKey: 62 } } });
    await settle();
    const second = editedLoads(node);
    expect(second).toHaveLength(2);
    expect(sf2Zones(parseSf2(second[1].data as Uint8Array), 0, 127)[0]).toMatchObject({ rootKey: 62, keyLow: 0 });
    expect(node.posted.some((m) => m.type === 'unloadSF2')).toBe(false);
    node.reply({ type: 'sf2Loaded', key: second[1].key, id: 8, presets: [] });
    await settle();
    expect(node.posted.filter((m) => m.type === 'unloadSF2')).toEqual([{ type: 'unloadSF2', id: 7 }]);

    // Edits taken away (undo to the unedited font): back to the original bank, the copy is unloaded
    synth.applyConfig({ zoneEdits: undefined });
    await settle();
    expect(node.posted.filter((m) => m.type === 'bankSelect').at(-1)).toMatchObject({ channel: synth.slot, bank: 0 });
    expect(node.posted.filter((m) => m.type === 'unloadSF2').at(-1)).toEqual({ type: 'unloadSF2', id: 8 });
  });

  it('plays a song that was saved with zone edits from the edited font', async () => {
    const { FluidSynthSynthImpl } = await import('../FluidSynthSynth');
    const synth = new FluidSynthSynthImpl({ program: 127, zoneEdits: { '1': { cents: 25 } } });
    await settle();
    const node = nodes[0];
    node.reply({ type: 'ready' });
    await settle();
    node.reply({ type: 'sf2Loaded' });
    await settle();
    const loads = editedLoads(node);
    expect(loads).toHaveLength(1);
    expect(sf2Zones(parseSf2(loads[0].data as Uint8Array), 0, 127)[0]).toMatchObject({ cents: 25 });
    synth.dispose();
  });
});

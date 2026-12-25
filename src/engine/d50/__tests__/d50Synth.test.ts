// @vitest-environment node
/** D50Synth: what an instrument stores becomes the patch the worklet gets, and keys wait for the ROMs. */
import { describe, it, expect, vi, beforeEach } from 'vitest';

type Message = { type: string } & Record<string, unknown>;
const sent: Message[] = [];
let node: { port: { onmessage: ((e: { data: Message }) => void) | null; postMessage(m: Message): void } };
const roms: { resolve(v: { ic30: Uint8Array; ic29: Uint8Array } | null): void } = { resolve: () => {} };
const gain = () => {
  const param = { value: 1, setValueAtTime(v: number) { param.value = v; } };
  return { gain: param, context: { currentTime: 0 }, connect() {}, disconnect() {} };
};

vi.mock('@/utils/audio-context', async (orig) => ({
  ...(await orig<object>()), getDevilboxAudioContext: () => ({ sampleRate: 48000, currentTime: 0, createGain: gain }),
}));
vi.mock('@engine/audio/workletKeepalive', () => ({ connectKeepalive() {} }));
vi.mock('@engine/audio/loadOnce', async (orig) => ({
  ...(await orig<object>()), addWorkletModuleOnce: async () => {},
  fetchFile: async () => ({ arrayBuffer: async () => new ArrayBuffer(1), text: async () => '' }),
}));
vi.mock('@engine/mame/MAMEROMLoader', async (orig) => ({
  ...(await orig<object>()), loadD50ROMs: () => new Promise((resolve) => { roms.resolve = resolve; }),
}));
vi.stubGlobal('AudioWorkletNode', function () {
  node = Object.assign(gain(), { port: { onmessage: null, postMessage: (m: Message) => { sent.push(m); } } });
  return node;
});

import { D50Synth } from '../D50Synth';
import { D50_BLOCK, D50_INIT_PATCH } from '../d50Patch';

const settle = () => new Promise((r) => setTimeout(r, 5));
const tell = (data: Message) => node.port.onmessage!({ data });
async function start(parameters?: Record<string, unknown>, pcm: Parameters<typeof roms.resolve>[0] = null) {
  const synth = new D50Synth();
  synth.applyParameters(parameters);
  await settle();
  tell({ type: 'ready' });
  roms.resolve(pcm);
  await synth.init();
  return { synth, patch: sent.find((m) => m.type === 'loadPatch')!.bytes as Uint8Array };
}

beforeEach(() => { sent.length = 0; vi.spyOn(console, 'warn').mockImplementation(() => {}); });

describe('D50Synth', () => {
  it('starts from the starting patch, which equals the old knobs at their defaults', async () => {
    const defaults = { upper_level: 0.8, upper_detune: 0.5, lower_level: 0.8, lower_detune: 0.5, cutoff: 0.7, resonance: 0.3, chorus: 0.3, reverb: 0.4, volume: 0.8 };
    expect((await start()).patch).toEqual(D50_INIT_PATCH);
    sent.length = 0;
    expect((await start(defaults)).patch).toEqual(D50_INIT_PATCH);
  });

  it('an old song keeps its volume and its knobs set the bytes they name', async () => {
    const { synth, patch } = await start({ volume: 0.125, cutoff: 1, reverb: 0, _romsLoaded: 1, name: 'x' });
    expect(synth.get('volume')).toBe(0.125);
    expect([patch[D50_BLOCK.upperPartial1 + 13], patch[D50_BLOCK.lowerPartial2 + 13], patch[D50_BLOCK.patch + 31]]).toEqual([100, 100, 0]);
    expect([...patch].filter((v, i) => v !== D50_INIT_PATCH[i]).length).toBe(5);
  });

  it('a stored byte wins over an old knob, whatever their order; unknown keys change nothing', async () => {
    const { synth, patch } = await start({ b13: 7, cutoff: 1, b448: 5, bogus: 3, toString: 9 });
    expect([patch[13], patch[77], synth.get('b13')]).toEqual([7, 100, 7]);
    sent.length = 0;
    synth.setParam('b402', 300);
    expect(sent).toEqual([{ type: 'setByte', position: 402, value: 127 }]);
  });

  it('the first key waits for the ROMs, and a key pressed and let go meanwhile still sounds', async () => {
    const synth = new D50Synth();
    synth.triggerAttack('C4');
    synth.triggerRelease('C4');
    await settle();
    tell({ type: 'ready' });
    await settle();
    expect(sent.map((m) => m.type)).toEqual(['init']);
    roms.resolve({ ic30: new Uint8Array(1), ic29: new Uint8Array(1) });
    await settle();
    expect(sent.map((m) => m.type)).toEqual(['init', 'loadPatch', 'loadRoms', 'noteOn', 'noteOff']);
    expect(synth.getStatus()).toMatchObject({ initialized: true, romLoaded: false });
    tell({ type: 'roms', ok: true });
    expect(synth.getStatus().romLoaded).toBe(true);
  });

  it('says so when the ROMs are missing, and takes them later from an upload', async () => {
    const { synth } = await start();
    expect(synth.getStatus().romLoaded).toBe(false);
    expect(console.warn).toHaveBeenCalledWith(expect.stringContaining('IC30 and IC29 are missing'));
    expect(() => synth.loadROM(0, new Uint8Array(10))).toThrow(/IC|ic30/);
    synth.loadROM(0, new Uint8Array(1088 * 1024).fill(1, 64 * 1024, 576 * 1024)); // image with the old firmware in front
    const message = sent.at(-1)!;
    expect([(message.ic30 as Uint8Array)[0], (message.ic30 as Uint8Array).length, (message.ic29 as Uint8Array)[0]]).toEqual([1, 524288, 0]);
  });

  it('Key Transpose moves the keys, and a held key is let go where it started', async () => {
    const { synth } = await start({ transpose: 12 });
    sent.length = 0;
    synth.triggerAttack('C4');
    synth.setParam('transpose', 0);
    synth.triggerRelease('C4');
    await settle();
    const [on, off] = [sent.find((m) => m.type === 'noteOn')!, sent.find((m) => m.type === 'noteOff')!];
    expect([on.note, off.note]).toEqual([72, 72]);
  });

  it('tells the engine the channel of each key, and Key Transpose leaves the Separate Channel alone', async () => {
    const { synth } = await start({ transpose: 12, b402: 3, b422: 2, tune: 70 });
    await settle();
    expect(sent.filter((m) => m.type === 'tune')).toEqual([{ type: 'tune', value: 70 }]);
    sent.length = 0;
    for (const channel of [0, 1, undefined, 100]) { synth.setChannel(channel); synth.triggerAttack('C4'); }
    for (const channel of [0, 1]) { synth.setChannel(channel); synth.triggerRelease('C4'); }
    await settle();
    expect(sent.map((m) => [m.type, m.note, m.channel])).toEqual([
      ['noteOn', 72, 1], ['noteOn', 60, 2], ['noteOn', 72, 0], ['noteOn', 72, 0], ['noteOff', 72, 1], ['noteOff', 60, 2],
    ]);
  });

  it('bender, modulation, aftertouch and hold of a stored song reach the engine', async () => {
    await start({ bend: -64, modulation: 90, aftertouch: 50, hold: 1 });
    await settle();
    expect(sent.filter((m) => ['bend', 'modWheel', 'aftertouch', 'sustain'].includes(m.type))).toEqual([
      { type: 'bend', value: -1 }, { type: 'modWheel', value: 90 / 127 }, { type: 'aftertouch', value: 50 / 127 }, { type: 'sustain', on: true },
    ]);
  });

  it('disposed while loading, it makes no worklet', async () => {
    const synth = new D50Synth();
    synth.dispose();
    await settle();
    expect(sent).toEqual([]);
  });
});

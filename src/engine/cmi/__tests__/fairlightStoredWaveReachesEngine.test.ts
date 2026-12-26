// @vitest-environment node
/**
 * A Fairlight instrument that comes back from a song file with a stored wave (`wave_ram`, text) must put that wave
 * into the engine's wave RAM with its loop start, after the sawtooth the engine starts with.
 */
import { describe, expect, it, vi } from 'vitest';

vi.mock('@/utils/audio-context', () => ({
  getDevilboxAudioContext: () => ({ currentTime: 0, createGain: () => ({ connect: () => {}, gain: { value: 1 } }) }),
}));
import { MAMEBaseSynth } from '@engine/mame/MAMEBaseSynth';
import { applyChipParameters } from '@engine/registry/sdk/mame';
import type { InstrumentConfig } from '@typedefs/instrument';
import { CMISynth } from '@engine/cmi/CMISynth';
import { cmiWaveToText } from '@engine/cmi/cmiWaveMemory';

vi.spyOn(MAMEBaseSynth.prototype as unknown as { initSynth(): void }, 'initSynth').mockImplementation(() => {});

type Message = { type: string; data?: ArrayBuffer; loopStart?: number; paramId?: number; value?: number };

function load(parameters: Record<string, unknown>, ready: boolean): Message[] {
  const sent: Message[] = [];
  const synth = Object.assign(new CMISynth(), { _isReady: ready, romLoaded: true, workletNode: { port: { postMessage: (m: Message) => { sent.push(m); } } } });
  applyChipParameters(synth as unknown as Parameters<typeof applyChipParameters>[0],
    { id: 1, name: 'x', type: 'synth', synthType: 'MAMECMI', volume: 0, pan: 0, effects: [], parameters: JSON.parse(JSON.stringify(parameters)) } as unknown as InstrumentConfig);
  if (!ready) (synth as unknown as { handleWorkletMessage(d: Record<string, unknown>): void }).handleWorkletMessage({ type: 'ready' });
  return sent;
}
const lastWave = (sent: Message[]) => sent.filter((m) => m.type === 'loadSample').at(-1);

describe('Fairlight stored wave', () => {
  const wave = Uint8Array.from({ length: 512 }, (_, i) => (i * 7) & 255);
  const parameters = { volume: 200, wave_select: 8, wave_ram: cmiWaveToText(wave), loop_start: 256 };

  it.each([[true], [false]])('is the last wave loaded, with its loop start (engine ready at load: %s)', (ready) => {
    const last = lastWave(load(parameters, ready));
    expect(Array.from(new Uint8Array(last?.data ?? new ArrayBuffer(0)))).toEqual(Array.from(wave));
    expect(last?.loopStart).toBe(256);
  });

  it('stays out of the way of another wave of the instrument', () => {
    const last = lastWave(load({ ...parameters, wave_select: 9 }, true));
    expect(last?.data?.byteLength).toBe(16384); // the computed wave 9, not the 512 stored bytes
  });
});

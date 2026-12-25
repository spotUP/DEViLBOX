/**
 * A DX7 SysEx import is carried by the instrument (config.dx7.sysex): the instrument survives a JSON save/load, and the
 * synth the registry builds from the restored config sends the firmware the same voice bytes. Audio context and worklet
 * are stubs; the sentinel is the loadSysex message the worklet would receive.
 */
import { describe, it, expect, vi, afterEach } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

const makeGain = () => ({ gain: { value: 1 }, connect: vi.fn(), disconnect: vi.fn() });
vi.mock('@/utils/audio-context', () => ({
  getDevilboxAudioContext: () => ({ createGain: makeGain, sampleRate: 48000 }),
  noteToMidi: (n: number) => n,
}));

import { importPresetFiles } from '../index';
import { DX7Synth } from '@engine/dx7/DX7Synth';
import { SynthRegistry } from '@engine/registry/SynthRegistry';
import '@engine/registry/builtin/dx7';
import { dx7Checksum, inspectDX7Sysex, packDX7Voice } from '@engine/dx7/dx7sysex';
import type { InstrumentConfig } from '@typedefs/instrument';

const bankBytes = new Uint8Array(readFileSync(resolve(__dirname, '../../../../public/data/sysex/dx7/benson-analog1.syx')));

/** A real single-voice dump (163 bytes): voice 3 of the bank, framed as the DX7 sends one voice. */
function singleVoiceFile(): Uint8Array<ArrayBuffer> {
  const vced = inspectDX7Sysex(bankBytes).patches[3].data.subarray(0, 155);
  return new Uint8Array([0xf0, 0x43, 0x00, 0x00, 0x01, 0x1b, ...vced, dx7Checksum(vced), 0xf7]);
}

type Peek = { _ready: boolean; workletNode: unknown; _finishInit: () => Promise<void>; tryAutoLoadFirstPatchBank: () => Promise<void> };

async function restoredSynthSends(instrument: InstrumentConfig): Promise<Uint8Array> {
  vi.spyOn(DX7Synth.prototype as unknown as { initWorklet: () => Promise<void> }, 'initWorklet').mockImplementation(async () => {});
  vi.spyOn(DX7Synth.prototype as unknown as Peek, 'tryAutoLoadFirstPatchBank').mockImplementation(async () => {});
  const restored = JSON.parse(JSON.stringify(instrument)) as InstrumentConfig;
  const synth = SynthRegistry.get('DX7')!.create(restored) as unknown as Peek;
  const sent: Array<{ type: string; data?: ArrayBuffer }> = [];
  synth._ready = true;
  synth.workletNode = { port: { postMessage: (m: { type: string; data?: ArrayBuffer }) => sent.push(m) }, disconnect: () => {} };
  await synth._finishInit();
  const load = sent.find((m) => m.type === 'loadSysex');
  expect(load, 'the restored synth loads a voice').toBeDefined();
  return new Uint8Array(load!.data!);
}

afterEach(() => { vi.restoreAllMocks(); });

describe('DX7 SysEx import is saved with the instrument', () => {
  it('a 32-voice bank and a single voice come back from a saved song and reach the engine unchanged', async () => {
    const bank = await importPresetFiles([new File([bankBytes], 'benson-analog1.syx')], { save: false });
    expect(bank.errors).toEqual([]);
    const bankInstrument = { id: 1, ...bank.presets[0].config } as InstrumentConfig;
    expect(Array.from(await restoredSynthSends(bankInstrument))).toEqual(Array.from(inspectDX7Sysex(bankBytes).bulkSysex!));

    const single = await importPresetFiles([new File([singleVoiceFile()], 'voice.syx')], { save: false });
    expect(single.errors).toEqual([]);
    const sentBulk = await restoredSynthSends({ id: 2, ...single.presets[0].config } as InstrumentConfig);
    // A single voice goes to the firmware as voice 0 of a bulk dump
    expect(Array.from(sentBulk.subarray(6, 6 + 128))).toEqual(Array.from(packDX7Voice(inspectDX7Sysex(bankBytes).patches[3].data)));
  });
});

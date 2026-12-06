import { describe, it, expect, vi } from 'vitest';

const setFrqBytes = vi.fn();
vi.mock('@/engine/futurecomposer/FutureComposerEngine', () => ({
  FutureComposerEngine: { hasInstance: () => true, getInstance: () => ({ setFrqBytes }) },
}));
// FCSynth pulls in the audio context and its WASM engine; only serializeFCConfig is used here.
vi.mock('@/engine/fc/FCEngine', () => ({ FCEngine: {} }));

import type { FCConfig, UADEChipRamInfo } from '@/types/instrument';
import { encodeFCFreqMacro, encodeFCVolEnvelope } from '@/engine/uade/chipRamEncoders';
import { serializeFCConfig } from '@/engine/fc/FCSynth';
import { fcFieldUpdate, writeFCReplayerFreqMacro } from '../fcReplayerParams';

const imported = {
  synthSpeed: 1, vibSpeed: 0, vibDepth: 0, vibDelay: 0,
  atkLength: 4, atkVolume: 64, decLength: 8, decVolume: 32, sustVolume: 32, relLength: 8,
  waveNumber: 0, synthTable: [{ waveNum: 0, transposition: 0, effect: 1 }], arpTable: [0, 12, 7],
  freqMacroIndex: 5,
  volMacroData: [0x30, 0xE1],
} as unknown as FCConfig;
const chipRam = { instrBase: 0x1000 + 2 * 64, sections: { volMacros: 0x1000 } } as unknown as UADEChipRamInfo;

describe('Future Composer knob edits reach both playback paths', () => {
  it('keyboard preview (FCSynth) plays an edited envelope, not the imported volume bytes', () => {
    const cfg = { ...imported, ...fcFieldUpdate('atkVolume', 20) };
    const vol = new Uint8Array(serializeFCConfig(cfg), 1 + 5, 59);
    const expected = encodeFCVolEnvelope(cfg);
    expect(Array.from(vol.subarray(0, expected.length))).toEqual(Array.from(expected));
  });

  it('a header knob keeps the imported volume bytes', () => {
    expect(fcFieldUpdate('vibDepth', 3)).toEqual({ vibDepth: 3 });
  });

  it('synth / arpeggio table edits write the frequency sequence into the whole-song replayer', () => {
    expect(writeFCReplayerFreqMacro(chipRam, imported)).toBe(true);
    expect(setFrqBytes).toHaveBeenCalledWith(5, 0, Array.from(encodeFCFreqMacro(imported.synthTable, imported.arpTable)));
    expect(writeFCReplayerFreqMacro(undefined, imported)).toBe(false);
  });
});

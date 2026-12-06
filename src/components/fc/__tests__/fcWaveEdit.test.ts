import { readFileSync } from 'fs';
import { resolve } from 'path';
import { afterEach, describe, expect, it } from 'vitest';
import type { FCConfig } from '@/types/instrument';
import { DEFAULT_FC } from '@/types/instrument/defaults';
import { fcEntryFreqMacro } from '@/engine/uade/chipRamEncoders';
import { fcSlotWave, serializeFCConfig } from '@/engine/fc/FCSynth';
import { extractFC13Wave, fcModuleTables, parseFCFile } from '@/lib/import/formats/FCParser';
import { useFormatStore } from '@/stores/useFormatStore';
import { fcStepCellChange, fcStepRows, fcStepWaveAt } from '../fcAdapter';

const pad = (b: number[]) => [...b, ...new Array(64 - b.length).fill(0xE1)];
// Wave 0 then wave 2 (as imported: the macro bytes are the source, wavePCM is the import-time snapshot of wave 0).
const MACRO = pad([0xE2, 0x0A, 0x00, 0xE4, 0x0C, 0x00, 0xE1]);
const imported = (): FCConfig => ({
  ...DEFAULT_FC, freqMacroIndex: 3, freqMacros: { 3: MACRO }, waveNumber: 0, wavePCM: [1, 2, 3], volMacroData: [64, 0xE1],
});

function editWave(cfg: FCConfig, row: number, wave: number): FCConfig {
  const rows = fcStepRows(fcEntryFreqMacro(cfg), [64, 0xE1]);
  let next = cfg;
  fcStepCellChange(rows, cfg, (u) => { next = { ...cfg, ...u }; }, () => {})(0, row, 'wave', wave);
  return next;
}

describe('FC step table wave edit', () => {
  it('updates the wave the editor shows for the edited step', () => {
    const next = editWave(imported(), 1, 7);
    const rows = fcStepRows(fcEntryFreqMacro(next), [64, 0xE1]);
    expect(fcStepWaveAt(rows, 1)?.wave).toBe(7);
    expect(fcStepWaveAt(rows, 0)?.wave).toBe(0);
    const want = Array.from(extractFC13Wave(7), (v) => (v < 128 ? v : v - 256));
    expect(fcSlotWave(next, 7 + 10)?.data).toEqual(want);
  });

  it('uploads the edited wave to the synth', () => {
    const next = editWave(imported(), 0, 5);
    const blob = new Uint8Array(serializeFCConfig(next));
    // Macro record: index byte then 64 macro bytes, starting at 67.
    expect(blob[67]).toBe(3);
    expect(blob[68 + 1]).toBe(5 + 10);
    expect(fcSlotWave(next, 15)).toBeDefined();
  });

  it('shows the first wave for rows before any wave step', () => {
    expect(fcStepWaveAt(fcStepRows(MACRO, [0xE1]), 0)?.wave).toBe(0);
    expect(fcStepWaveAt([{ kind: 'end' }], 0)).toBeUndefined();
  });
});

describe('FC14 step edited to a wave slot the instrument never used', () => {
  const bytes = readFileSync(resolve(__dirname, '../../../../public/data/songs/future-composer-1.4/starglide1.fc'));
  const buffer = bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength);
  const song = parseFCFile(buffer, 'starglide1.fc');
  const tables = fcModuleTables(new Uint8Array(buffer));
  const signed = (raw: Uint8Array) => Array.from(raw, (v) => (v < 128 ? v : v - 256));
  const cfg = song.instruments.find((i) => i.fc)!.fc!;
  const unbanked = (lo: number, hi: number) => tables.waveTablePCMs.findIndex((w, i) => {
    const slot = i + 10;
    if (slot < lo || slot >= hi || w.length === 0 || cfg.waveBank?.[slot]) return false;
    const fc13 = extractFC13Wave(i);
    return slot >= 57 || w.length !== fc13.length || w.some((v, j) => v !== fc13[j]);
  }) + 10;
  afterEach(() => useFormatStore.setState({ futureComposerFileData: null }));

  it.each([['FC13-range slot 10-56', 10, 57], ['FC14 custom slot 57-89', 57, 90]])('%s plays the song wave table', (_n, lo, hi) => {
    useFormatStore.setState({ futureComposerFileData: buffer });
    const slot = unbanked(lo, hi);
    expect(slot).toBeGreaterThanOrEqual(lo);
    const want = signed(tables.waveTablePCMs[slot - 10]);
    expect(fcSlotWave(cfg, slot)?.data).toEqual(want);
    // Synth upload: edit step 0 to that slot and read the wave record back out of the blob.
    const next = editWave(cfg, 0, slot - 10);
    const blob = new Uint8Array(serializeFCConfig(next));
    const hay = Array.from(blob, (v) => (v < 128 ? v : v - 256)).join(',');
    expect(hay.includes(want.join(','))).toBe(true);
  });
});

/**
 * FCConfig fields the FutureComposer WASM replayer reads from an instrument's
 * 64-byte volume sequence, and the one write path to it (fc_set_vol_byte).
 * Shared by the FC knobs and by automation curves on a whole-song FC replayer.
 */

import type { FCConfig, UADEChipRamInfo } from '@/types/instrument';
import { encodeFCFreqMacro, encodeFCVolEnvelope } from '@/engine/uade/chipRamEncoders';
// Late-bound: a static store import puts this module and wholeSongAutomation in the store import cycle.
import { getInstrumentStoreRef } from '@stores/storeAccess';
import type { useInstrumentStore as InstrumentStoreType } from '@stores/useInstrumentStore';
import { FutureComposerEngine } from './FutureComposerEngine';

/** Header byte of the volume sequence for each header field. */
const FC_HEADER_BYTE: Partial<Record<keyof FCConfig, number>> = {
  synthSpeed: 0, vibSpeed: 2, vibDepth: 3, vibDelay: 4,
};

/** Fields encoded together into the envelope opcodes, bytes 5..63. */
const FC_ENVELOPE_FIELDS: ReadonlySet<keyof FCConfig> = new Set<keyof FCConfig>([
  'atkLength', 'atkVolume', 'decLength', 'decVolume', 'sustVolume', 'relLength',
]);

/** Largest value of each replayer-backed field (all start at 0). */
export const FC_REPLAYER_PARAM_MAX: Partial<Record<keyof FCConfig, number>> = {
  synthSpeed: 15, vibSpeed: 63, vibDepth: 63, vibDelay: 255,
  atkLength: 255, atkVolume: 64, decLength: 255, decVolume: 64, sustVolume: 64, relLength: 255,
};

/** 0-based file index of the instrument's volume sequence, or -1 when unknown. */
export function fcVolSeqIndex(chipRam: UADEChipRamInfo | undefined): number {
  const volMacros = chipRam?.sections?.volMacros;
  if (chipRam === undefined || volMacros === undefined) return -1;
  const idx = (chipRam.instrBase - volMacros) / 64;
  return Number.isInteger(idx) && idx >= 0 ? idx : -1;
}

/**
 * Write one FCConfig field into the playing replayer. `cfg` is the config the
 * field is changed in (the envelope is re-encoded from all six fields).
 * Returns false when the field or instrument does not reach the replayer.
 */
export function writeFCReplayerParam(
  chipRam: UADEChipRamInfo | undefined, cfg: FCConfig, key: keyof FCConfig, value: number,
): boolean {
  const seq = fcVolSeqIndex(chipRam);
  if (seq < 0 || !FutureComposerEngine.hasInstance()) return false;
  const header = FC_HEADER_BYTE[key];
  if (header !== undefined) {
    FutureComposerEngine.getInstance().setVolBytes(seq, header, [value & 0xFF]);
    return true;
  }
  if (FC_ENVELOPE_FIELDS.has(key)) {
    FutureComposerEngine.getInstance().setVolBytes(seq, 5, Array.from(encodeFCVolEnvelope({ ...cfg, [key]: value })));
    return true;
  }
  return false;
}

/**
 * The config change for one edited field. An envelope edit drops the imported
 * volume bytes (volMacroData): they no longer describe the envelope, and
 * FCSynth plays them in preference to the knobs.
 */
export function fcFieldUpdate<K extends keyof FCConfig>(key: K, value: FCConfig[K]): Partial<FCConfig> {
  const update: Partial<FCConfig> = { [key]: value };
  if (FC_ENVELOPE_FIELDS.has(key)) update.volMacroData = undefined;
  return update;
}

/**
 * Write the instrument's frequency sequence (synth table + arpeggio) into the
 * playing replayer. Returns false when the instrument does not reach it.
 */
export function writeFCReplayerFreqMacro(chipRam: UADEChipRamInfo | undefined, cfg: FCConfig): boolean {
  if (fcVolSeqIndex(chipRam) < 0 || !FutureComposerEngine.hasInstance()) return false;
  FutureComposerEngine.getInstance().setFrqBytes(cfg.freqMacroIndex ?? 0, 0, Array.from(encodeFCFreqMacro(cfg.synthTable, cfg.arpTable)));
  return true;
}

/** Automation: `paramId` is `fc.<FCConfig field>`, `normalized` 0-1. */
export function applyFCAutomation(instrumentId: number, paramId: string, normalized: number): void {
  const key = paramId.slice(paramId.indexOf('.') + 1) as keyof FCConfig;
  const max = FC_REPLAYER_PARAM_MAX[key];
  const inst = (getInstrumentStoreRef().getState() as ReturnType<typeof InstrumentStoreType.getState>).getInstrument(instrumentId);
  if (max === undefined || !inst?.fc) return;
  const value = Math.round(Math.max(0, Math.min(1, normalized)) * max);
  writeFCReplayerParam(inst.uadeChipRam, inst.fc, key, value);
}

/**
 * FCConfig fields the FutureComposer WASM replayer reads from an instrument's
 * 64-byte volume sequence, and the one write path to it (fc_set_vol_byte).
 * Shared by the FC knobs and by automation curves on a whole-song FC replayer.
 */

import type { FCConfig, UADEChipRamInfo } from '@/types/instrument';
import { fcEntryFreqMacro, encodeFCVolEnvelope, fcVolSeqIndex } from '@/engine/uade/chipRamEncoders';

export { fcVolSeqIndex };
// Late-bound: a static store import puts this module and wholeSongAutomation in the store import cycle.
import { getInstrumentStoreRef } from '@stores/storeAccess';
import type { useInstrumentStore as InstrumentStoreType } from '@stores/useInstrumentStore';
import { FutureComposerEngine } from './FutureComposerEngine';

/** Header byte of the volume sequence for each header field. */
const FC_HEADER_BYTE: Partial<Record<keyof FCConfig, number>> = {
  synthSpeed: 0, vibSpeed: 2, vibDepth: 3, vibDelay: 4,
};

/** Fields encoded together into the envelope opcodes, bytes 5..63. */
export const FC_ENVELOPE_FIELDS: ReadonlySet<keyof FCConfig> = new Set<keyof FCConfig>([
  'atkLength', 'atkVolume', 'decLength', 'decVolume', 'sustVolume', 'relLength',
]);

/** Largest value of each replayer-backed field (all start at 0). */
export const FC_REPLAYER_PARAM_MAX: Partial<Record<keyof FCConfig, number>> = {
  synthSpeed: 15, vibSpeed: 63, vibDepth: 63, vibDelay: 255,
  atkLength: 255, atkVolume: 64, decLength: 255, decVolume: 64, sustVolume: 64, relLength: 255,
};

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
 * FCSynth plays them in preference to the knobs. The same holds for the
 * imported speed (volMacroSpeed).
 */
export function fcFieldUpdate<K extends keyof FCConfig>(key: K, value: FCConfig[K]): Partial<FCConfig> {
  const update: Partial<FCConfig> = { [key]: value };
  if (FC_ENVELOPE_FIELDS.has(key)) update.volMacroData = undefined;
  if (key === 'synthSpeed') update.volMacroSpeed = value as number;
  return update;
}

/**
 * Write the instrument's frequency sequence (synth table + arpeggio) into the
 * playing replayer. Returns false when the instrument does not reach it.
 */
export function writeFCReplayerFreqMacro(chipRam: UADEChipRamInfo | undefined, cfg: FCConfig): boolean {
  if (fcVolSeqIndex(chipRam) < 0 || !FutureComposerEngine.hasInstance()) return false;
  FutureComposerEngine.getInstance().setFrqBytes(cfg.freqMacroIndex ?? 0, 0, fcEntryFreqMacro(cfg));
  return true;
}

/**
 * Envelope lane values in force: the six fields are one block of bytes, so each lane builds on the others.
 * shortcut: a value stays until the instrument is edited or the song is loaded again, also after its lane is deleted.
 */
const heldEnvelopes = new WeakMap<FCConfig, Partial<FCConfig>>();

/** Automation: `paramId` is `fc.<FCConfig field>`, `normalized` 0-1. */
export function applyFCAutomation(instrumentId: number, paramId: string, normalized: number): void {
  const key = paramId.slice(paramId.indexOf('.') + 1) as keyof FCConfig;
  const max = FC_REPLAYER_PARAM_MAX[key];
  const inst = (getInstrumentStoreRef().getState() as ReturnType<typeof InstrumentStoreType.getState>).getInstrument(instrumentId);
  if (max === undefined || !inst?.fc) return;
  const value = Math.round(Math.max(0, Math.min(1, normalized)) * max);
  const held = { ...heldEnvelopes.get(inst.fc), ...(FC_ENVELOPE_FIELDS.has(key) && { [key]: value }) };
  heldEnvelopes.set(inst.fc, held);
  writeFCReplayerParam(inst.uadeChipRam, { ...inst.fc, ...held }, key, value);
}

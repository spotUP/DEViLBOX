/**
 * Which instrument ids a new Sampler instrument may take in the loaded song.
 *
 * A Sampler plays in the pattern only through the OpenMPT module's sample slot
 * of the same id (OpenMPTEditBridge.writeSamplerSlot). The soundlib refuses a
 * slot past the format's SamplesMax and every slot of a module with XM/IT
 * instruments (osl_ensure_sample_slot, openmpt_soundlib_bridge.cpp:610 and
 * :613), so an instrument at such an id exists in the editor but is silent in
 * the song and lost on save.
 */
import type { InstrumentConfig } from '@typedefs/instrument';
import { loadedFormatLimits } from '@/lib/formatCompatibility';
import { writesAsModuleSample } from '@/lib/export/moduleSampleInstruments';
import { getFormatStoreRefOrNull } from '@/stores/storeAccess';
import { notify } from '@/stores/useNotificationStore';
import * as OpenMPTEditBridge from './OpenMPTEditBridge';

/**
 * The highest instrument id a new sample may use in the loaded song, or null
 * when the song has no slot limit (a native DEViLBOX song). 0 when no slot can
 * take a new sample (the module keeps its samples inside XM/IT instruments).
 * The limit of an imported libopenmpt song is its format's instrument limit
 * (formatCompatibility FORMAT_LIMITS: MOD 31, S3M 99, ...).
 */
export async function sampleSlotLimit(): Promise<number | null> {
  await OpenMPTEditBridge.moduleScanned();
  return sampleSlotLimitNow();
}

/**
 * sampleSlotLimit for the allocators that must answer at once. It reads the module facts the edit
 * bridge scanned at load, so between markLoaded and the end of that queued scan an XM/IT module with
 * instruments still reads as its format limit (the bridge then refuses the slot as before).
 */
export function sampleSlotLimitNow(): number | null {
  const fmt = getFormatStoreRefOrNull()?.getState() as { libopenmptFileData?: ArrayBuffer | null } | undefined;
  if (!fmt?.libopenmptFileData) return null;
  if (OpenMPTEditBridge.isActive() && OpenMPTEditBridge.moduleHasInstruments()) return 0;
  // Not getActiveFormatLimits: a file load suppresses format checks, but the slot count still holds.
  return loadedFormatLimits()?.maxInstruments ?? null;
}

/**
 * The id a new sample instrument takes now: undefined when the song has no slot limit (the caller
 * allocates as before), the lowest empty slot within the limit, or a refusal notice when none is free.
 */
export function takeSampleSlot(instruments: readonly InstrumentConfig[]): number | { refusal: string } | undefined {
  const limit = sampleSlotLimitNow();
  if (limit === null) return undefined;
  return freeSampleSlots(instruments, limit)[0] ?? { refusal: sampleSlotRefusal(limit, 0, 1) };
}

/** The song's empty sample slots and its slot limit (the Beat Slicer's automatic Max Slices), or null with no limit. */
export function sampleSlotRoom(instruments: readonly InstrumentConfig[]): { free: number; limit: number } | null {
  const limit = sampleSlotLimitNow();
  return limit === null ? null : { free: freeSampleSlots(instruments, limit).length, limit };
}

/**
 * Whether `needed` new sample instruments (a stem batch added one by one through addInstrument) all
 * fit the song's empty slots. When they do not, warns once and returns false so the caller adds
 * none: all or nothing, as createDrumKitFromSlices. A song with no slot limit always fits.
 */
export async function sampleSlotsFitOrWarn(instruments: readonly InstrumentConfig[], needed: number): Promise<boolean> {
  const limit = await sampleSlotLimit();
  if (limit === null) return true;
  const free = freeSampleSlots(instruments, limit).length;
  if (free >= needed) return true;
  notify.warning(sampleSlotRefusal(limit, free, needed));
  return false;
}

/**
 * Whether the slot holds no sample audio: no instrument, or a Sampler/Player
 * with no PCM bytes and no url (how an imported empty MOD/S3M slot is stored,
 * OpenMPTConverter.readOpenMPTSampleConfig). Its name is not looked at: MOD
 * sample names are often messages.
 */
export function isEmptySampleSlot(inst: InstrumentConfig | undefined): boolean {
  if (!inst) return true;
  if (!writesAsModuleSample(inst)) return false;
  return !((inst.sample?.audioBuffer?.byteLength ?? 0) > 0 || inst.sample?.url);
}

/** The empty slot ids 1..limit, lowest first: empty in the store and in the loaded module. */
export function freeSampleSlots(instruments: readonly InstrumentConfig[], limit: number): number[] {
  const byId = new Map(instruments.map((inst) => [inst.id, inst]));
  const free: number[] = [];
  for (let id = 1; id <= Math.min(limit, 128); id++) {
    // A store delete leaves the module sample, and the bridge skips writing over it.
    if (isEmptySampleSlot(byId.get(id)) && !OpenMPTEditBridge.moduleKeepsSample(id)) free.push(id);
  }
  return free;
}

/**
 * The refusal notice when `needed` new samples do not fit the song's `limit` with `free` empty slots.
 * `wayOut`: a sentence telling the user what to do instead, appended when given.
 */
export function sampleSlotRefusal(limit: number, free: number, needed: number, wayOut?: string): string {
  const text = limit === 0
    ? 'This song keeps its samples inside its instruments, so new sample instruments cannot be added to it. Nothing was created.'
    : `Not enough empty sample slots: ${free} free of ${limit}, ${needed} needed. Nothing was created.`;
  return wayOut ? `${text} ${wayOut}` : text;
}

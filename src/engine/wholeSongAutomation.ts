/**
 * Automation keys a whole-song native replayer declares, and how it applies
 * them. A replayer listed here gets its keys offered in the automation lanes
 * (resolveAutomationParams) and receives their curve values (AutomationPlayer).
 * A whole-song replayer not listed here takes no synth automation.
 */

import type { NKSParameter } from '@/midi/performance/types';
import { FC_NKS_PARAMETERS } from '@/midi/performance/uadeParameterMaps';
import { applyFCAutomation } from '@/engine/futurecomposer/fcReplayerParams';
import { useFormatStore } from '@/stores/useFormatStore';
import { WASM_ENGINES, shouldActivate, songFromStores } from '@/engine/replayer/wasmEngineRegistry';

export interface WholeSongAutomation {
  params: NKSParameter[];
  /** `value` is the normalized 0-1 curve value; `instrumentId` comes from the cell. */
  apply(instrumentId: number, paramId: string, value: number): void;
}

/** Keyed by the whole-song synth type (WASM_ENGINES[].synthType). */
export const WHOLE_SONG_AUTOMATION: Partial<Record<string, WholeSongAutomation>> = {
  FutureComposerWasmSynth: { params: FC_NKS_PARAMETERS, apply: applyFCAutomation },
};

const DECLARED_KEYS: ReadonlySet<string> = new Set(
  Object.values(WHOLE_SONG_AUTOMATION).flatMap((e) => e?.params.map((p) => p.id) ?? []),
);

/** Synth type of the native whole-song replayer that plays the loaded song, or null. */
export function getSongEngineSynthType(): string | null {
  const song = songFromStores(useFormatStore.getState() as unknown as Parameters<typeof songFromStores>[0], []);
  return WASM_ENGINES.find((d) => shouldActivate(d, song))?.synthType ?? null;
}

/**
 * Send `paramId` to the playing whole-song replayer when that replayer
 * declares it. Returns true when the parameter was handled.
 */
export function applyWholeSongAutomation(
  instrumentId: number, paramId: string, value: number,
  songEngineSynthType: string | null = DECLARED_KEYS.has(paramId) ? getSongEngineSynthType() : null,
): boolean {
  const entry = songEngineSynthType ? WHOLE_SONG_AUTOMATION[songEngineSynthType] : undefined;
  if (!entry || !entry.params.some((p) => p.id === paramId)) return false;
  entry.apply(instrumentId, paramId, value);
  return true;
}

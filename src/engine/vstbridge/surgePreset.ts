/**
 * Surge XT patch loading: the single path every Surge patch source uses (file import, a restored song, a user preset).
 * The instrument keeps the whole .fxp file as base64; the WASM wrapper strips the VST2 header and hands the chunk to
 * SurgeSynthesizer::loadRaw through the VSTBridge extension command 'loadPatch' (juce-wasm/surge/SurgeWASM.cpp).
 */
import { dx7SysexFromBase64 as base64ToBytes } from '@engine/dx7/dx7sysex';

/** Key in InstrumentConfig.parameters that holds the .fxp file (base64). */
export const SURGE_PATCH_PARAM_KEY = 'surgePatch';

/** Minimal surface of VSTBridgeSynth the loader needs. */
export interface SurgeCommandTarget {
  sendCommand(commandType: string, data?: Uint8Array): Promise<boolean>;
}

export function loadSurgePatch(synth: SurgeCommandTarget, fxpBase64: string): Promise<boolean> {
  return synth.sendCommand('loadPatch', base64ToBytes(fxpBase64));
}

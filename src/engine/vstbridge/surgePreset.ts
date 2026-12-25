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
  /** The engine's parameter values by id after 'loadPatch'. */
  readonly patchValues?: readonly number[];
}

interface PatchReading { values: Promise<Record<string, number>>; tell: (values: Record<string, number>) => void }
// By patch, not by synth: an import rebuilds the synth, and the panel shows the patch before the next one exists.
// shortcut: kept for the session (766 numbers a patch); bound it when songs with hundreds of patches exist
const readings = new Map<string, PatchReading>();

function readingOf(fxpBase64: string): PatchReading {
  let reading = readings.get(fxpBase64);
  if (!reading) {
    let tell: PatchReading['tell'] = () => {};
    const values = new Promise<Record<string, number>>((resolve) => { tell = resolve; });
    reading = { values, tell };
    readings.set(fxpBase64, reading);
  }
  return reading;
}

/** The value of every parameter (0-1, by engine id) in a patch, as the engine read it. Settles when a synth has loaded it. */
export const surgePatchValues = (fxpBase64: string): Promise<Record<string, number>> => readingOf(fxpBase64).values;

export async function loadSurgePatch(synth: SurgeCommandTarget, fxpBase64: string): Promise<boolean> {
  const loaded = await synth.sendCommand('loadPatch', base64ToBytes(fxpBase64));
  if (loaded && synth.patchValues) readingOf(fxpBase64).tell(Object.fromEntries(synth.patchValues.entries()));
  return loaded;
}

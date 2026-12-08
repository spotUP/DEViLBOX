/**
 * A preset-bank instrument (nostalgicPlayerPresets, `*WasmSynth` types) carries the replayer's own
 * set_instrument_param() keys in `parameters`. Its keyboard voice is the per-format synth; these keys go
 * onto the engine's keyboard copy of the song (never the song itself), so the key plays the preset.
 */
export interface PreviewParamTarget {
  previewSetInstrumentParam(instrument: number, param: string, value: number): void;
}

/** Apply every numeric bank key to the keyboard copy's 0-based instrument (presetCategory is a string, skipped). */
export function applyPresetToPreview(engine: PreviewParamTarget, instrument: number, params: Record<string, unknown> | null): void {
  if (!params || instrument < 0) return;
  for (const [key, value] of Object.entries(params)) {
    if (typeof value === 'number') engine.previewSetInstrumentParam(instrument, key, value);
  }
}

/** A bank voice's keys for this key: the store instrument's current parameters (an editor edit replaces
 *  them, so it is heard on the next key), else those it was made with. Not a bank voice (none given): null. */
export function livePresetParams(created: Record<string, unknown> | null, inst?: { parameters?: unknown }): Record<string, unknown> | null {
  if (!created) return null;
  return (inst?.parameters as Record<string, unknown> | undefined) ?? created;
}

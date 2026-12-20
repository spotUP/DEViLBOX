/**
 * The instrument slots that hold no sound: a name (often a message) or nothing.
 *
 * Derived from the data, never from the name. A parser writes such a slot as a
 * Sampler without sample data, as a bare muted `Synth`, or as a sample whose
 * bytes are all zero.
 *
 * Only answered for a song that has at least one real sample beside them: a
 * song played whole by its own engine has placeholder slots throughout, and
 * those do sound. A slot that failed to load is an error, not an empty slot.
 */
import type { InstrumentConfig } from '@typedefs/instrument';

const WAV_HEADER_BYTES = 44;

function isSilentWav(wav: ArrayBuffer): boolean {
  // 0 bytes is a buffer handed over to the audio thread, not an empty sample.
  if (wav.byteLength === 0) return false;
  return new Uint8Array(wav).subarray(WAV_HEADER_BYTES).every((byte) => byte === 0);
}

function hasNoSound(inst: InstrumentConfig): boolean {
  if (inst.loadError || inst.metadata?.multiSamples?.length) return false;
  if (inst.synthType === 'Synth') return !inst.oscillator && inst.volume === 0;
  if (inst.synthType !== 'Sampler') return false;
  if (inst.sample?.audioBuffer) return isSilentWav(inst.sample.audioBuffer);
  return !inst.sample?.url;
}

/** The format's own empty sound: silent even where the song plays it. Any other slot the song plays may be filled by the player. */
export const isEmptySound = (inst: InstrumentConfig): boolean => inst.metadata?.emptySound === true;

export function soundlessSlotIds(instruments: readonly InstrumentConfig[]): Set<number> {
  const soundless = new Set(instruments.filter(hasNoSound).map((inst) => inst.id));
  const hasRealSample = instruments.some((inst) => inst.synthType === 'Sampler' && !soundless.has(inst.id));
  return hasRealSample ? soundless : new Set();
}

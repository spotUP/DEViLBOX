import type { InstrumentConfig } from '@typedefs/instrument';
import type { FalconConfig, SlaughterConfig, WaveSabreSynthType } from '@typedefs/wavesabreInstrument';

type WaveSabreOwner = Pick<InstrumentConfig, 'xrns' | 'wavesabre'>;

/**
 * Which WaveSabre synth an instrument is. A default block holds both a Falcon and a Slaughter patch, so there the
 * variant marker (`xrns.synthType`, set by the catalog and by a Renoise import) decides; a preset's block holds one.
 */
export function waveSabreVariantOf({ xrns, wavesabre }: WaveSabreOwner): WaveSabreSynthType {
  const marker = xrns?.synthType ?? '';
  if (marker.includes('adultery')) return 'adultery';
  if (!!wavesabre?.falcon !== !!wavesabre?.slaughter) return wavesabre?.slaughter ? 'slaughter' : 'falcon';
  if (marker.includes('slaughter')) return 'slaughter';
  if (marker.includes('falcon')) return 'falcon';
  return wavesabre?.synthType ?? 'falcon';
}

/** The patch the instrument itself stores for its variant (Adultery has no named parameters, so none). */
export function waveSabrePatchOf(owner: WaveSabreOwner): FalconConfig | SlaughterConfig | undefined {
  const variant = waveSabreVariantOf(owner);
  return variant === 'adultery' ? undefined : owner.wavesabre?.[variant];
}

/**
 * WaveSabre and Oidos from an instrument: the one builder for InstrumentFactory and the synth registry.
 * A Renoise import plays its `xrns` data. The instrument's own patch (a preset or an edit) goes on top.
 */
import type { InstrumentConfig } from '@typedefs/instrument';
import { DEFAULT_OIDOS_INSTRUMENT } from '@typedefs/oidosInstrument';
import { DEFAULT_FALCON_CONFIG, DEFAULT_SLAUGHTER_CONFIG, DEFAULT_WAVESABRE_INSTRUMENT } from '@typedefs/wavesabreInstrument';
import { WaveSabreSynth } from './wavesabre/WaveSabreSynth';
import { waveSabrePatchOf, waveSabreVariantOf } from './wavesabre/waveSabreVariant';
import { OidosSynth } from './oidos/OidosSynth';

/** A whole default patch filled in beside import data (create_instrument does this) is no edit: the import plays. */
const isDefaultPatch = (patch: object, defaults: object | undefined): boolean =>
  !!defaults && Object.entries(defaults).every(([key, value]) => (patch as Record<string, unknown>)[key] === value);

/** The default block of a new instrument, and the one saved before the Falcon's default gain was raised. */
const WAVESABRE_DEFAULTS = {
  falcon: [DEFAULT_WAVESABRE_INSTRUMENT.falcon, DEFAULT_FALCON_CONFIG],
  slaughter: [DEFAULT_WAVESABRE_INSTRUMENT.slaughter, DEFAULT_SLAUGHTER_CONFIG],
};

export function createWaveSabre(config: InstrumentConfig): WaveSabreSynth {
  const variant = waveSabreVariantOf(config);
  const synth = new WaveSabreSynth(variant);
  const { parameterChunk, parameters } = config.xrns ?? {};
  // The chunk is the full preset state; the parameter list is the fallback
  const chunkApplied = !!parameterChunk && synth.setChunk(parameterChunk);
  if (!chunkApplied) parameters?.forEach((value, index) => synth.setParameter(index, value));
  const own = waveSabrePatchOf(config);
  if (own && (chunkApplied || parameters)) {
    if (variant !== 'adultery' && !WAVESABRE_DEFAULTS[variant].some((defaults) => isDefaultPatch(own, defaults))) synth.setParams(own);
  } else if (own) synth.applyConfig({ ...synth.config, ...own });
  return synth;
}

export function createOidos(config: InstrumentConfig): OidosSynth {
  const synth = new OidosSynth();
  const parameters = config.xrns?.parameters;
  parameters?.forEach((value, index) => synth.setParameter(index, value));
  const own = config.oidos?.synth;
  // The synth sends its whole config when it is ready, then the changes made before that
  if (own && !(parameters && isDefaultPatch(own, DEFAULT_OIDOS_INSTRUMENT.synth))) synth.setParams(own);
  return synth;
}

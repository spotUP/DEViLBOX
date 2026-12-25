import type { InStereo2Config } from '@/types/instrument';

/**
 * The editor's instrument as the replayer's own set_instrument_param() keys. A length or speed of 0 turns the
 * envelope or slide off and leaves the stored length alone: a row effect can start the envelope of such an instrument.
 */
export function inStereo1Params(c: InStereo2Config | undefined): Record<string, number> {
  if (!c) return {};
  return {
    volume: c.volume, waveformLength: c.waveformLength,
    vibratoDelay: c.vibratoDelay, vibratoSpeed: c.vibratoSpeed, vibratoLevel: c.vibratoLevel,
    egcOffset: c.egStartLen, egcMode: c.egMode,
    adsrEnabled: c.adsrLength > 0 ? 1 : 0, ...(c.adsrLength > 0 ? { adsrTableLength: c.adsrLength } : {}),
    // A signed byte in the module.
    portamentoEnabled: c.portamentoSpeed > 0 ? 1 : 0, ...(c.portamentoSpeed > 0 ? { portamentoSpeed: Math.min(c.portamentoSpeed, 127) } : {}),
  };
}

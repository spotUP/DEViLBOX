import type { InstrumentConfig, PolySynthConfig } from '@typedefs/instrument';

/**
 * A PolySynth patch as instrument fields. The panel, the engine and live edits use the oscillator, envelope and filter
 * on the instrument itself; the copy inside `polySynth` is not read (old songs hold plain defaults there).
 */
export function polySynthPatch<T extends Partial<PolySynthConfig>>(polySynth: T): Pick<InstrumentConfig, 'oscillator' | 'envelope' | 'filter'> & { polySynth: T } {
  const { oscillator, envelope, filter } = polySynth;
  return { polySynth, ...(oscillator && { oscillator }), ...(envelope && { envelope }), ...(filter && { filter }) };
}

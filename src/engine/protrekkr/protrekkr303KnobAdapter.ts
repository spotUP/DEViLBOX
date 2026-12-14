/**
 * ProTrekkr 303 unit -> shared classic 303 knob row (TB303ClassicKnobs).
 * The song stores tune/cutoff/resonance/envmod/decay/accent as 0..127 per unit and volume as 0..1;
 * the shared row works in 0..1. Writes go through setPtk303Field (song-field edit + live replayer).
 * No paramKey: the knobs follow the song value, not the MIDI CC fast path.
 */
import type { TB303KnobAdapter, TB303KnobBinding, TB303KnobKey } from '@components/instruments/controls/TB303ClassicKnobs';
import { setPtk303Field } from './protrekkr303Editor';

export const PTK303_KNOB_FIELDS: Readonly<Record<Exclude<TB303KnobKey, 'volume'>, string>> = {
  tuning: '303.tune', cutoff: '303.cutoff', resonance: '303.resonance',
  envMod: '303.envmod', decay: '303.decay', accent: '303.accent',
};

/** `read(field)` gives the current raw value of the shown unit; `unit()` is read at change time. */
export function ptk303KnobAdapter(read: (field: string) => number, unit: () => number): TB303KnobAdapter {
  const adapter: TB303KnobAdapter = {};
  for (const [key, field] of Object.entries(PTK303_KNOB_FIELDS) as [Exclude<TB303KnobKey, 'volume'>, string][]) {
    const binding: TB303KnobBinding = {
      value: read(field) / 127,
      onChange: (v) => setPtk303Field(field, unit(), Math.round(v * 127)),
      formatValue: (v) => String(Math.round(v * 127)),
      step: 1 / 127, // one song unit; without it the Knob keyboard rounds 0..1 to tenths and sticks
    };
    adapter[key] = binding;
  }
  adapter.volume = {
    value: read('303.volume'),
    onChange: (v) => setPtk303Field('303.volume', unit(), v),
    formatValue: (v) => `${Math.round(v * 100)}%`,
    step: 0.01,
  };
  return adapter;
}

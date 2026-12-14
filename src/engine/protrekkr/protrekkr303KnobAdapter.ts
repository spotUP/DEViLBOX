/**
 * ProTrekkr 303 unit -> shared classic 303 knob row (TB303ClassicKnobs).
 * The song stores tune/cutoff/resonance/envmod/decay/accent as 0..127 per unit and volume as 0..1;
 * the shared row works in 0..1. Writes go through setPtk303Field (song-field edit + live replayer).
 * No paramKey: the knobs follow the song value, not the MIDI CC fast path.
 */
import type { TB303KnobAdapter, TB303KnobBinding, TB303KnobKey } from '@components/instruments/controls/TB303ClassicKnobs';
import { setPtk303Field } from './protrekkr303Editor';
import { DEFAULT_TB303, type TB303Config } from '@typedefs/instrument';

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

/** DB303 panel params that have a ProTrekkr 303 field; every other panel control renders disabled. */
export const PTK303_PANEL_PARAMS: ReadonlySet<string> = new Set([...Object.keys(PTK303_KNOB_FIELDS), 'volume', 'waveform']);

/** The DB303 panel config for one 303 unit: DB303 defaults with the unit's fields (raw/127, volume 0..1, waveform 0 saw / 1 square). */
export function ptk303PanelConfig(read: (field: string) => number): TB303Config {
  const k = (field: string) => read(field) / 127;
  return {
    ...DEFAULT_TB303,
    tuning: k('303.tune'),
    volume: read('303.volume'),
    oscillator: { ...DEFAULT_TB303.oscillator, waveformBlend: read('303.waveform') ? 1 : 0 },
    filter: { ...DEFAULT_TB303.filter, cutoff: k('303.cutoff'), resonance: k('303.resonance') },
    filterEnvelope: { ...DEFAULT_TB303.filterEnvelope, envMod: k('303.envmod'), decay: k('303.decay') },
    accent: { ...DEFAULT_TB303.accent, amount: k('303.accent') },
  };
}

/** Writes the mapped fields a DB303 panel change (or preset) touches to the unit; unmapped fields are dropped. */
export function applyPtk303PanelChange(updates: Partial<TB303Config>, current: TB303Config, unit: number): void {
  const write = (field: string, next: number | undefined, now: number, raw: (v: number) => number) => {
    if (next !== undefined && next !== now) setPtk303Field(field, unit, raw(next));
  };
  const to127 = (v: number) => Math.round(v * 127);
  write('303.tune', updates.tuning, current.tuning ?? 0.5, to127);
  write('303.cutoff', updates.filter?.cutoff, current.filter.cutoff, to127);
  write('303.resonance', updates.filter?.resonance, current.filter.resonance, to127);
  write('303.envmod', updates.filterEnvelope?.envMod, current.filterEnvelope.envMod, to127);
  write('303.decay', updates.filterEnvelope?.decay, current.filterEnvelope.decay, to127);
  write('303.accent', updates.accent?.amount, current.accent.amount, to127);
  write('303.volume', updates.volume, current.volume ?? 1, (v) => v);
  write('303.waveform', updates.oscillator?.waveformBlend, current.oscillator.waveformBlend ?? 0, (v) => (v >= 0.5 ? 1 : 0));
}

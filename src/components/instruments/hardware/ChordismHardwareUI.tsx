/**
 * ChordismHardwareUI.tsx - Chordism on the FM-1 front panel (hardware UI alternative to ChordismControls).
 * Pages and knob assignments follow charlesvestal/fm1-chordism app/pages.c (MPL-2.0, Charles Vestal).
 * Edits the same instrument.chordism config as the knob panel.
 */
import React, { useEffect, useRef, useState } from 'react';
import { useInstrumentStore } from '@stores/useInstrumentStore';
import { CHORDISM_PARAMS, DEFAULT_CHORDISM } from '@/engine/chordism/chordismParams';
import { loadChordismWasmData, type ChordismPreset } from '@/engine/chordism/chordismPresets';
import { resolveColor } from '@components/ui/controlColor';
import { CurveCanvas } from '../curves/CurveCanvas';
import { chordismPlots } from '../curves/chordismCurves';
import { FM1Panel, type FM1Button, type FM1Knob, type FM1Page } from './FM1Panel';

/** [button, page name, parameter key of knob 1..4]. Upstream's one oscillator page with a voice picker is four pages here. */
// eslint-disable-next-line react-refresh/only-export-components
export const CHORDISM_HW_PAGES: [FM1Button, string, (string | null)[]][] = [
  ['HOME', 'Chord', ['chord_type', 'chord_spread', 'width', 'volume']],
  ['HOME', 'Voicing', ['chord_rotation', 'detune', 'glide_rate', 'glide_legato']],
  ['SEQ', 'Scale', ['tuning_mode', 'scale_index', 'scale_root', null]],
  ['SEQ', 'Intervals', ['interval_1', 'interval_2', 'interval_3', null]],
  ...[1, 2, 3, 4].map((n): [FM1Button, string, string[]] =>
    ['EDIT', `Oscillator ${n}`, [`wave_${n}`, `shape_${n}`, `mix_${n}`, `fm_amount_${n}`]]),
  ['EDIT', 'Frequency Modulation', ['fm_amount', 'fm_modulator', 'fm_position', null]],
  ['ENV', 'Envelope', ['attack', 'release', 'vca_mode', 'vca_drone']],
  ['ENV', 'Filter', ['filter_cutoff', 'filter_resonance', 'drive', 'filter_slope']],
  ['ENV', 'Filter Envelope', ['filter_env_attack', 'filter_env_decay', 'filter_env_depth', 'fenv_mode']],
  ['LFO', 'Shape Modulation', ['lfo_rate', 'lfo_depth', 'lfo_shape', 'shape_lfo_mode']],
  ['LFO', 'Vibrato', ['vib_speed', 'vib_depth', 'vib_delay', 'vib_stray']],
  ['LFO', 'Sweep', ['sweep_amount', 'sweep_rate', null, null]],
  ['LFO', 'Filter Modulation', ['filter_lfo_rate', 'filter_lfo_depth', 'filter_lfo_spread', 'filter_lfo_shape']],
  ['LFO', 'Tremolo', ['amp_lfo_rate', 'amp_lfo_depth', 'amp_lfo_shape', null]],
  ['FX', 'Plate Reverb', ['reverb_mix', 'reverb_decay', 'reverb_damp', 'reverb_size']],
  ['FX', 'Shimmer', ['reverb_shimmer', 'reverb_lowcut', 'reverb_mod_rate', 'reverb_mod_depth']],
  ['FX', 'Delay', ['delay_mix', 'delay_time', 'delay_feedback', 'delay_tone']],
  ['FX', 'Lo-Fi', ['grind', 'bit_shift', 'decimator', 'quality_position']],
  ['ARP', 'Arpeggiator', ['arp_enabled', 'arp_tempo', 'arp_direction', 'arp_hold']],
  ['ARP', 'Rhythm', ['arp_euclid_steps', 'arp_euclid_beats', 'arp_variation_interval', 'arp_variations']],
  ['ARP', 'Clock', ['arp_clock_sync', 'arp_clock_division', null, null]],
  ['GLO', 'Morph', ['morph_index', 'morph_intensity', 'lm_lfo_rate', 'lm_lfo_depth']],
  ['GLO', 'Pan Morph', ['pan_morph_index', 'pan_morph_intensity', 'pm_lfo_rate', 'pm_lfo_depth']],
  ['GLO', 'Control', ['ctrl_source', 'ctrl_cc', 'ctrl_to_cutoff', 'ctrl_to_morph']],
  ['GLO', 'Control Targets', ['ctrl_to_vib', 'ctrl_to_shape', 'ctrl_to_fm', null]],
];

const INDEX_OF = new Map(CHORDISM_PARAMS.map((def, index) => [def.key, index]));
const VOICE_HUES = ['cyan', 'violet', 'amber', 'pink'] as const;
const noMarkerValue = () => 0;

export const ChordismHardwareUI: React.FC<{ instrumentId?: number }> = ({ instrumentId }) => {
  const config = useInstrumentStore(s => s.instruments.find(i => i.id === instrumentId)?.chordism);
  const updateInstrument = useInstrumentStore(s => s.updateInstrument);
  const configRef = useRef(config);
  useEffect(() => { configRef.current = config; }, [config]);

  const [presets, setPresets] = useState<ChordismPreset[]>([]);
  useEffect(() => {
    let live = true;
    loadChordismWasmData()
      .then(d => { if (live) setPresets(d.presets); })
      .catch(err => console.error('Chordism presets failed to load:', err));
    return () => { live = false; };
  }, []);

  const valueAt = (i: number) => config?.params?.[i] ?? CHORDISM_PARAMS[i].def;
  const write = (params: number[], preset: number) => {
    if (instrumentId !== undefined) updateInstrument(instrumentId, { chordism: { params, preset } });
  };
  const setParam = (index: number, value: number) => {
    const cur = configRef.current;
    const params = CHORDISM_PARAMS.map((d, i) => cur?.params?.[i] ?? d.def);
    params[index] = Math.round(value);
    write(params, cur?.preset ?? DEFAULT_CHORDISM.preset);
  };

  const knob = (key: string | null): FM1Knob | null => {
    const index = key === null ? undefined : INDEX_OF.get(key);
    if (index === undefined) return null;
    const def = CHORDISM_PARAMS[index];
    const value = valueAt(index);
    return {
      label: def.label, value, min: def.min, max: def.max, paramKey: `chordism.${def.key}`,
      text: def.choices?.[value] ?? (def.max === 10000 ? `${Math.round(value / 100)}%` : String(value)),
      onChange: v => setParam(index, v),
    };
  };

  const plots = chordismPlots(
    key => valueAt(INDEX_OF.get(key) ?? 0),
    VOICE_HUES.map(hue => resolveColor(`var(--hue-${hue})`)),
  );
  const pages: FM1Page[] = CHORDISM_HW_PAGES.map(([button, name, keys]) => {
    const first = INDEX_OF.get(keys[0] ?? '');
    const plot = first === undefined ? undefined : plots[CHORDISM_PARAMS[first].group]?.[0];
    return {
      button, name, knobs: keys.map(knob),
      screen: plot && (
        <CurveCanvas curve={plot.curve} series={plot.series} readout={plot.readout}
          accent={plot.series[0]?.color ?? ''} get={noMarkerValue} fill darkScreen />
      ),
    };
  });

  const preset = config?.preset ?? DEFAULT_CHORDISM.preset;
  const presetKnob: FM1Knob | null = presets.length ? {
    label: 'Preset', value: Math.max(0, preset), min: 0, max: presets.length - 1,
    text: presets[preset]?.name ?? 'None',
    onChange: v => { const i = Math.round(v); if (presets[i]) write([...presets[i].values], i); },
  } : null;

  return (
    <FM1Panel
      wordmark={['CHORD', 'ISM', 'Chord Synth']}
      patchName={presets[preset]?.name ?? 'Edited'}
      pages={pages}
      presets={presetKnob}
      algorithm={knob('chord_type')}
      instrumentId={instrumentId}
    />
  );
};

export default ChordismHardwareUI;

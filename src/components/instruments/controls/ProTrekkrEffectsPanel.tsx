/**
 * ProTrekkrEffectsPanel - the song-level effect screens of ProTrekkr (hitchhikr/protrekkr a0b3a7c1):
 * "Reverb" (editor_reverb.h Draw_Reverb_Ed) with the Master volume and Master compressor
 * (editor_setup.h Draw_Master_Ed), and the per-track effects of the original Track FX screen
 * (filter, distortion, sends, compressor, LFO, flanger) for the track picked in the selector.
 *
 * Values are the shim field table's (ptk_shim.cpp g_fields) stored units. Knob ranges follow the
 * replayer's effect-command scaling (replay.cpp: LFO rate b/255*0.0078125, rate scale b/255*15+1,
 * LFO amplitudes b/255*128, distortion b*128, cutoff and resonance b/2, reverb send b/255,
 * compressor threshold and ratio b/255*100, reverb cutoff b/255*0.99, reverb damp b/255).
 * The editor_*.cpp sources are not vendored, so the original pixel layout is not reproduced.
 *
 * Edits go to the format store (protrekkrFieldEdits.ts) like ProTrekkrMidiPanel: Export writes them
 * into the .ptk, and the next Play carries them.
 */
import React, { useCallback, useEffect, useRef, useState } from 'react';
import { panelCols } from '../shared/panelGrid';
import { Knob } from '@components/controls/Knob';
import { Toggle } from '@components/controls/Toggle';
import { CustomSelect } from '@components/common/CustomSelect';
import { ParamSection, PARAM_LABEL as LABEL } from '@components/instruments/shared';
import { useFormatStore } from '@stores/useFormatStore';
import { useTrackerStore } from '@stores/useTrackerStore';
import { PROTREKKR_MAX_TRACKS } from '@/engine/protrekkr/ProTrekkrEngine';
import { openProTrekkrSong, readProTrekkrField } from '@/engine/protrekkr/protrekkrGridWasm';
import { setProTrekkrField } from '@/engine/protrekkr/protrekkrFieldEdits';

interface FieldKnob {
  field: string;
  label: string;
  min: number;
  max: number;
  step?: number;
  format?: (v: number) => string;
}

const percent = (max: number) => (v: number) => `${Math.round((v / max) * 100)}%`;
const fixed = (digits: number) => (v: number) => v.toFixed(digits);
const ratioOrOff = (v: number) => (v <= 0.01 ? 'Off' : v.toFixed(1));

const REVERB: FieldKnob[] = [
  { field: 'master.feedback', label: 'Feedback', min: 0, max: 1, format: percent(1) },
  { field: 'reverb.filter_cutoff', label: 'Filter Cutoff', min: 0.02, max: 0.99, format: fixed(2) },
  { field: 'reverb.filter_resonance', label: 'Filter Resonance', min: 0, max: 1, format: fixed(2) },
  { field: 'reverb.damp', label: 'Damp', min: 0.02, max: 1, format: fixed(2) },
  { field: 'reverb.stereo_amount', label: 'Stereo Width', min: 0, max: 127, step: 1, format: (v) => String(Math.round(v)) },
];
const MASTER: FieldKnob[] = [
  { field: 'master.volume', label: 'Master Volume', min: 0, max: 1, format: percent(1) },
  { field: 'master.comp_threshold', label: 'Compressor Threshold', min: 0.01, max: 100, format: fixed(1) },
  { field: 'master.comp_ratio', label: 'Compressor Ratio', min: 0, max: 100, format: ratioOrOff },
];
const FILTER: FieldKnob[] = [
  { field: 'track.cutoff', label: 'Cutoff', min: 0, max: 127, format: fixed(0) },
  { field: 'track.resonance', label: 'Resonance', min: 0, max: 127, format: fixed(0) },
  { field: 'track.reverb_send', label: 'Reverb Send', min: 0, max: 1, format: percent(1) },
  { field: 'track.chorus_send', label: 'Chorus Send', min: 0, max: 127, step: 1, format: percent(127) },
];
const DISTORTION: FieldKnob[] = [
  { field: 'track.disto_threshold', label: 'Threshold', min: 0, max: 32767, step: 1, format: fixed(0) },
  { field: 'track.disto_clamp', label: 'Clamp', min: 0, max: 32767, step: 1, format: fixed(0) },
];
const COMPRESSOR: FieldKnob[] = [
  { field: 'track.comp_threshold', label: 'Threshold', min: 0.01, max: 100, format: fixed(1) },
  { field: 'track.comp_ratio', label: 'Ratio', min: 0.01, max: 100, format: fixed(1) },
];
const LFO: FieldKnob[] = [
  { field: 'track.lfo_rate', label: 'Rate', min: 0.0001, max: 0.0078125, format: (v) => (v * 1000).toFixed(2) },
  { field: 'track.lfo_rate_scale', label: 'Rate Scale', min: 1, max: 16, format: fixed(1) },
  { field: 'track.lfo_filter', label: 'Filter Depth', min: 0, max: 128, format: fixed(0) },
  { field: 'track.lfo_volume', label: 'Volume Depth', min: 0, max: 128, format: fixed(0) },
  { field: 'track.lfo_panning', label: 'Panning Depth', min: 0, max: 128, format: fixed(0) },
];
const FLANGER: FieldKnob[] = [
  { field: 'track.flanger_amount', label: 'Amount', min: -1, max: 1, format: fixed(2) },
  { field: 'track.flanger_feedback', label: 'Feedback', min: -1, max: 1, format: fixed(2) },
  { field: 'track.flanger_delay', label: 'Delay', min: 0, max: 8192, step: 1, format: fixed(0) },
  { field: 'track.flanger_rate', label: 'Rate', min: 0, max: 0.001, format: (v) => (v * 10000).toFixed(2) },
  { field: 'track.flanger_amplitude', label: 'Amplitude', min: 0, max: 0.01, format: (v) => (v * 1000).toFixed(2) },
  { field: 'track.flanger_dephase', label: 'Dephase', min: 0, max: Math.PI, format: fixed(3) },
];
const TRACK_TOGGLES = ['track.compress', 'track.lfo_on', 'track.flanger_on'];
const SONG_FIELDS = [...REVERB, ...MASTER].map((k) => k.field).concat('master.compressor');
const TRACK_FIELDS = [...FILTER, ...DISTORTION, ...COMPRESSOR, ...LFO, ...FLANGER].map((k) => k.field).concat(TRACK_TOGGLES);

const key = (field: string, index: number) => `${field}:${index}`;

/** The loaded file's values of the song fields and every track's fields, keyed `field:index`. */
function useProTrekkrFileFields(): { values: Record<string, number>; ready: boolean } {
  const file = useFormatStore((s) => s.protrekkrFileData);
  const [values, setValues] = useState<Record<string, number>>({});
  useEffect(() => {
    if (!file) return;
    let live = true;
    void openProTrekkrSong(new Uint8Array(file)).then((m) => {
      const out: Record<string, number> = {};
      for (const f of SONG_FIELDS) out[key(f, 0)] = readProTrekkrField(m, f, 0);
      for (let t = 0; t < PROTREKKR_MAX_TRACKS; t++) for (const f of TRACK_FIELDS) out[key(f, t)] = readProTrekkrField(m, f, t);
      if (live) setValues(out);
    }).catch((err) => console.warn('[ProTrekkrEffectsPanel] could not read the song fields:', err));
    return () => { live = false; };
  }, [file]);
  return { values, ready: !!file };
}

interface KnobRowProps {
  knobs: FieldKnob[];
  index: number;
  value: (field: string, index: number) => number;
}

/** One row of knobs on the same field index; the index is read from a ref in the callback (docs/CONTROL_PATTERNS.md). */
const KnobRow: React.FC<KnobRowProps> = ({ knobs, index, value }) => {
  const indexRef = useRef(index);
  useEffect(() => { indexRef.current = index; }, [index]);
  const onChange = useCallback((field: string, v: number) => setProTrekkrField(field, indexRef.current, v), []);
  return (
    <div className="flex flex-wrap items-start gap-3">
      {knobs.map((k) => (
        <Knob
          key={k.field}
          label={k.label}
          value={value(k.field, index)}
          min={k.min}
          max={k.max}
          step={k.step}
          size="sm"
          onChange={(v) => onChange(k.field, v)}
          formatValue={k.format}
        />
      ))}
    </div>
  );
};

export const ProTrekkrEffectsPanel: React.FC = () => {
  const { values, ready } = useProTrekkrFileFields();
  const edits = useFormatStore((s) => s.protrekkrFieldEdits);
  const tracks = useTrackerStore((s) => Math.min(s.patterns[0]?.channels.length ?? PROTREKKR_MAX_TRACKS, PROTREKKR_MAX_TRACKS));
  const [track, setTrack] = useState(0);
  const value = (field: string, index: number) => edits[key(field, index)] ?? values[key(field, index)] ?? 0;
  const toggle = (field: string, index: number) => (
    <Toggle label="On" value={value(field, index) !== 0} tone="primary" size="sm"
      onChange={(on) => setProTrekkrField(field, index, on ? 1 : 0)} />
  );

  if (!ready) return null;
  const trackOptions = Array.from({ length: tracks }, (_, t) => ({ value: String(t), label: `Track ${t + 1}` }));
  return (
    <div className="flex flex-col gap-2">
      <div className="grid gap-2" style={panelCols(2, 16, 0.5)}>
        <ParamSection title="Reverb" actions={toggle('master.compressor', 0)}>
          <KnobRow knobs={REVERB} index={0} value={value} />
        </ParamSection>
        <ParamSection title="Master">
          <KnobRow knobs={MASTER} index={0} value={value} />
        </ParamSection>
      </div>
      <ParamSection
        title="Track Effects"
        actions={(
          <label className="flex items-center gap-2">
            <span className={LABEL}>Track</span>
            <CustomSelect
              value={String(track)}
              onChange={(v) => setTrack(Number(v))}
              options={trackOptions}
              title="Track whose effects the panel shows"
              className="bg-dark-bgTertiary border border-dark-borderLight rounded text-text-primary font-mono text-xs"
            />
          </label>
        )}
      >
        <div className="grid gap-2" style={panelCols(2, 16, 0.5)}>
          <ParamSection title="Filter and Sends"><KnobRow knobs={FILTER} index={track} value={value} /></ParamSection>
          <ParamSection title="Distortion"><KnobRow knobs={DISTORTION} index={track} value={value} /></ParamSection>
          <ParamSection title="Compressor" actions={toggle('track.compress', track)}>
            <KnobRow knobs={COMPRESSOR} index={track} value={value} />
          </ParamSection>
          <ParamSection title="LFO" actions={toggle('track.lfo_on', track)}>
            <KnobRow knobs={LFO} index={track} value={value} />
          </ParamSection>
          <ParamSection title="Flanger" className="col-span-full" actions={toggle('track.flanger_on', track)}>
            <KnobRow knobs={FLANGER} index={track} value={value} />
          </ParamSection>
        </div>
      </ParamSection>
    </div>
  );
};

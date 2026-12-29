import { WOBBLE_SYNC_STEPS } from '@/lib/automation/laneSteps';
import React, { useContext, useRef, useEffect, useCallback } from 'react';
import { PhoneEditorTabsContext } from '../mobile/phoneEditorTabs';
import type { WobbleBassConfig } from '@typedefs/instrument';
import { Knob } from '@components/controls/Knob';
import { InstrumentOscilloscope } from '@components/visualization/InstrumentOscilloscope';
import { WOBBLE_BASS_PRESETS } from '@constants/synthPresets/wobbleBass';
import { CustomSelect } from '@components/common/CustomSelect';

interface WobbleBassControlsProps {
  config: WobbleBassConfig;
  instrumentId?: number;
  onChange: (config: WobbleBassConfig) => void;
}

/* ── helpers ─────────────────────────────────────────────── */

function deepSet(obj: any, path: string[], value: any): any {
  if (path.length === 1) return { ...obj, [path[0]]: value };
  return { ...obj, [path[0]]: deepSet(obj[path[0]] ?? {}, path.slice(1), value) };
}

const ACCENT = 'var(--color-accent)';
const PANEL_BG = 'var(--color-bg)';
const MODES = ['classic', 'reese', 'fm', 'growl', 'hybrid'] as const;
const WAVE_TYPES = ['sawtooth', 'square', 'triangle', 'sine'] as const;
const WAVE_LABELS: Record<string, string> = { sawtooth: 'SAW', square: 'SQR', triangle: 'TRI', sine: 'SIN' };
const FILTER_TYPES = ['lowpass', 'bandpass', 'highpass'] as const;
const FILTER_LABELS: Record<string, string> = { lowpass: 'LP', bandpass: 'BP', highpass: 'HP' };
const ROLLOFFS = [-12, -24, -48] as const;

// Map each mode to its representative preset config
const MODE_PRESETS: Record<string, Partial<WobbleBassConfig>> = Object.fromEntries(
  ['classic', 'reese', 'fm', 'growl', 'hybrid'].map((mode) => {
    const preset = WOBBLE_BASS_PRESETS.find((p) => (p.config as Partial<WobbleBassConfig>).mode === mode);
    return [mode, preset?.config ?? {}];
  })
);
const LFO_SHAPES = ['sine', 'triangle', 'saw', 'square', 'sample_hold'] as const;
const LFO_SHAPE_LABELS: Record<string, string> = { sine: 'SIN', triangle: 'TRI', saw: 'SAW', square: 'SQR', sample_hold: 'S&H' };
const DIST_TYPES = ['soft', 'hard', 'fuzz', 'bitcrush'] as const;
const VOWELS = ['A', 'E', 'I', 'O', 'U'] as const;

/* ── sub-components ──────────────────────────────────────── */

import { resolveColor } from '@components/ui/controlColor';
import { ParamSection } from '../shared/ParamSection';

import { Button } from '../../ui/Button';
import { useKnobLanes } from '@hooks/useInstrumentModulators';
import { KnobModulation } from '../modulation/KnobModulation';
const Toggle: React.FC<{ on: boolean; onToggle: () => void; label?: string }> = ({ on, onToggle, label }) => (
  <Button variant="ghost" size="sm"
    onClick={onToggle}
    role="switch" aria-checked={on}
    className={`flex items-center gap-1.5 text-[10px] uppercase tracking-wide select-none ${on ? 'text-accent-primary' : 'text-text-muted'}`}
  >
    <span className={`w-3 h-3 rounded-sm border flex items-center justify-center text-[8px] ${on ? 'border-accent-primary bg-accent-primary text-text-inverse' : 'border-dark-border text-text-muted'}`}>
      {on ? '✓' : ''}
    </span>
    {label}
  </Button>
);

const BtnGroup: React.FC<{ items: readonly string[]; labels?: Record<string, string>; value: string; onSelect: (v: string) => void }> = ({ items, labels, value, onSelect }) => (
  <div className="flex gap-px rounded overflow-hidden">
    {items.map(it => (
      <Button variant="default" size="sm" key={it} onClick={() => onSelect(it)}
        aria-pressed={value === it} data-ui="button"
        className={`px-2 py-0.5 text-[10px] uppercase tracking-wide select-none transition-colors ${value === it ? 'bg-accent-primary text-text-inverse' : 'bg-dark-bgTertiary text-text-secondary'}`}>
        {labels?.[it] ?? it}
      </Button>
    ))}
  </div>
);

const Section: React.FC<{ label: string; controls?: React.ReactNode; children: React.ReactNode; className?: string }> = ({ label, controls, children, className }) => (
  <ParamSection title={label} className={`break-inside-avoid mb-3 ${className ?? ''}`}>
    <div className="flex flex-wrap items-start gap-2">{children}</div>
    {controls && <div className="flex flex-wrap items-center gap-2">{controls}</div>}
  </ParamSection>
);

const KnobLanes = React.createContext<{ instrumentId?: number; laneAt: ReturnType<typeof useKnobLanes> }>({ laneAt: () => null });

const KnobWrap: React.FC<{ label: string; path: string; value: number; min: number; max: number; onChange: (v: number) => void;
  step?: number; fmt?: (v: number) => string; bipolar?: boolean; logarithmic?: boolean; color?: string; size?: 'sm' | 'md' }> = (
  { label, path, value, min, max, onChange, step, fmt, bipolar, logarithmic, color, size }) => {
  const { instrumentId, laneAt } = React.useContext(KnobLanes);
  const lane = laneAt(`wobbleBass.${path}`);
  return (
    <div className="flex flex-col items-center gap-1">
      <Knob value={value} min={min} max={max} onChange={onChange} label={label} size={size ?? 'md'}
        color={color ?? ACCENT} step={step} formatValue={fmt} bipolar={bipolar} logarithmic={logarithmic} modulationLane={lane?.parameter} />
      {lane && instrumentId !== undefined && <KnobModulation instrumentId={instrumentId} parameter={lane.parameter} name={lane.name} />}
    </div>
  );
};

/* ── main component ──────────────────────────────────────── */

export const WobbleBassControls: React.FC<WobbleBassControlsProps> = ({ config, instrumentId, onChange }) => {
  // On a phone the scope is a tab of the editor, not a second one above the knobs.
  const phone = useContext(PhoneEditorTabsContext) !== null;
  // CRITICAL: configRef pattern to avoid stale state in callbacks
  const configRef = useRef(config);
  useEffect(() => { configRef.current = config; }, [config]);

  const emit = useCallback((next: WobbleBassConfig) => {
    configRef.current = next; // a second edit before the next render builds on this one
    onChange(next);
  }, [onChange]);

  const set = useCallback((path: string[], value: any) => {
    emit(deepSet(configRef.current, path, value));
  }, [emit]);

  const handleModeChange = useCallback((mode: string) => {
    const preset = MODE_PRESETS[mode];
    if (preset) {
      // Apply preset config merged with current config, then set mode
      emit({ ...configRef.current, ...preset, mode } as WobbleBassConfig);
    } else {
      emit({ ...configRef.current, mode } as WobbleBassConfig);
    }
  }, [emit]);

  const laneAt = useKnobLanes(instrumentId);
  const pct = (v: number) => `${Math.round(v)}%`;
  const hz = (v: number) => v >= 1000 ? `${(v / 1000).toFixed(1)}k` : `${Math.round(v)}Hz`;
  const fmtMs = (v: number) => v >= 1000 ? `${(v / 1000).toFixed(1)}s` : `${Math.round(v)}ms`;

  return (
    <KnobLanes.Provider value={{ instrumentId, laneAt }}>
    <div data-editor-sections className="flex flex-col gap-2 p-4 text-xs rounded-xl select-none" style={{ background: PANEL_BG, fontFamily: 'system-ui' }}>
      {/* ── MODE SELECTOR ─────────────────────────── */}
      <div className="flex items-center gap-3">
        <span className="text-[11px] font-bold uppercase tracking-widest text-text-muted">Mode</span>
        <BtnGroup items={MODES} value={config.mode} onSelect={v => handleModeChange(v)} />
      </div>

      {/* ── OSCILLOSCOPE ──────────────────────────── */}
      {instrumentId != null && !phone && (
        <ParamSection className="break-inside-avoid mb-3">
          <InstrumentOscilloscope
            instrumentId={instrumentId}
            width="auto"
            height={48}
            color={resolveColor(ACCENT)}
            backgroundColor="transparent"
            lineWidth={1.5}
          />
        </ParamSection>
      )}

      {/* ── ROW 1: OSCILLATORS ────────────────────── */}
      <div data-section-tab="Oscillators" className="flex flex-wrap gap-2">
        <Section label="OSC 1" className="flex-1 min-w-[200px]" controls={<>
          <BtnGroup items={WAVE_TYPES} labels={WAVE_LABELS} value={config.osc1.type} onSelect={v => set(['osc1', 'type'], v)} />
          <BtnGroup items={['-2','-1','0','+1','+2']} value={String(config.osc1.octave > 0 ? `+${config.osc1.octave}` : config.osc1.octave)}
            onSelect={v => set(['osc1', 'octave'], parseInt(v))} />
        </>}>
          <KnobWrap label="Detune" path="osc1.detune" value={config.osc1.detune} min={-100} max={100} onChange={v => set(['osc1', 'detune'], v)} step={1} fmt={v => `${Math.round(v)}c`} bipolar />
          <KnobWrap label="Level" path="osc1.level" value={config.osc1.level} min={0} max={100} onChange={v => set(['osc1', 'level'], v)} fmt={pct} />
        </Section>

        <Section label="OSC 2" className="flex-1 min-w-[200px]" controls={<>
          <BtnGroup items={WAVE_TYPES} labels={WAVE_LABELS} value={config.osc2.type} onSelect={v => set(['osc2', 'type'], v)} />
          <BtnGroup items={['-2','-1','0','+1','+2']} value={String(config.osc2.octave > 0 ? `+${config.osc2.octave}` : config.osc2.octave)}
            onSelect={v => set(['osc2', 'octave'], parseInt(v))} />
        </>}>
          <KnobWrap label="Detune" path="osc2.detune" value={config.osc2.detune} min={-100} max={100} onChange={v => set(['osc2', 'detune'], v)} step={1} fmt={v => `${Math.round(v)}c`} bipolar />
          <KnobWrap label="Level" path="osc2.level" value={config.osc2.level} min={0} max={100} onChange={v => set(['osc2', 'level'], v)} fmt={pct} />
        </Section>

        <Section label="SUB" className="min-w-[120px]" controls={<>
          <Toggle on={config.sub.enabled} onToggle={() => set(['sub', 'enabled'], !configRef.current.sub.enabled)} label="On" />
          <BtnGroup items={['-2','-1','0']} value={String(config.sub.octave)} onSelect={v => set(['sub', 'octave'], parseInt(v))} />
        </>}>
          <KnobWrap label="Level" path="sub.level" value={config.sub.level} min={0} max={100} onChange={v => set(['sub', 'level'], v)} fmt={pct} />
        </Section>

        <Section label="FM" className="min-w-[160px]" controls={
          <Toggle on={config.fm.enabled} onToggle={() => set(['fm', 'enabled'], !configRef.current.fm.enabled)} label="On" />
        }>
          <KnobWrap label="Amount" path="fm.amount" value={config.fm.amount} min={0} max={100} onChange={v => set(['fm', 'amount'], v)} fmt={pct} />
          <KnobWrap label="Ratio" path="fm.ratio" value={config.fm.ratio} min={0.5} max={16} onChange={v => set(['fm', 'ratio'], v)} step={0.5} fmt={v => v.toFixed(1)} />
          <KnobWrap label="Env" path="fm.envelope" value={config.fm.envelope} min={0} max={100} onChange={v => set(['fm', 'envelope'], v)} fmt={pct} />
        </Section>

        <Section label="UNISON" className="min-w-[160px]" controls={
          <BtnGroup items={['1','2','4','8','16']} value={String(config.unison.voices)} onSelect={v => set(['unison', 'voices'], parseInt(v))} />
        }>
          <KnobWrap label="Detune" path="unison.detune" value={config.unison.detune} min={0} max={100} onChange={v => set(['unison', 'detune'], v)} step={1} fmt={v => `${Math.round(v)}c`} />
          <KnobWrap label="Spread" path="unison.stereoSpread" value={config.unison.stereoSpread} min={0} max={100} onChange={v => set(['unison', 'stereoSpread'], v)} fmt={pct} />
        </Section>
      </div>

      {/* ── ROW 2: FILTER ─────────────────────────── */}
      <div data-section-tab="Filter" className="flex flex-wrap gap-2">
        <Section label="FILTER" className="flex-1 min-w-[280px]" controls={<>
          <BtnGroup items={FILTER_TYPES} labels={FILTER_LABELS} value={config.filter.type} onSelect={v => set(['filter', 'type'], v)} />
          <BtnGroup items={ROLLOFFS.map(String)} value={String(config.filter.rolloff)} onSelect={v => set(['filter', 'rolloff'], parseInt(v))} />
        </>}>
          <KnobWrap label="Cutoff" path="filter.cutoff" value={config.filter.cutoff} min={20} max={20000} onChange={v => set(['filter', 'cutoff'], v)} fmt={hz} logarithmic />
          <KnobWrap label="Reso" path="filter.resonance" value={config.filter.resonance} min={0} max={100} onChange={v => set(['filter', 'resonance'], v)} fmt={pct} />
          <KnobWrap label="Drive" path="filter.drive" value={config.filter.drive} min={0} max={100} onChange={v => set(['filter', 'drive'], v)} fmt={pct} />
          <KnobWrap label="Key Trk" path="filter.keyTracking" value={config.filter.keyTracking} min={0} max={100} onChange={v => set(['filter', 'keyTracking'], v)} fmt={pct} />
        </Section>

        <Section label="FILTER ENV" className="min-w-[220px]">
          <KnobWrap label="Amount" path="filterEnvelope.amount" value={config.filterEnvelope.amount} min={-100} max={100} onChange={v => set(['filterEnvelope', 'amount'], v)} fmt={pct} bipolar />
          <KnobWrap label="Attack" path="filterEnvelope.attack" value={config.filterEnvelope.attack} min={0} max={2000} onChange={v => set(['filterEnvelope', 'attack'], v)} fmt={fmtMs} />
          <KnobWrap label="Decay" path="filterEnvelope.decay" value={config.filterEnvelope.decay} min={0} max={2000} onChange={v => set(['filterEnvelope', 'decay'], v)} fmt={fmtMs} />
          <KnobWrap label="Sustain" path="filterEnvelope.sustain" value={config.filterEnvelope.sustain} min={0} max={100} onChange={v => set(['filterEnvelope', 'sustain'], v)} fmt={pct} />
          <KnobWrap label="Release" path="filterEnvelope.release" value={config.filterEnvelope.release} min={0} max={2000} onChange={v => set(['filterEnvelope', 'release'], v)} fmt={fmtMs} />
        </Section>
      </div>

      {/* ── ROW 3: MODULATION ─────────────────────── */}
      <div data-section-tab="Wobble and envelope" className="flex flex-wrap gap-2">
        <Section label="WOBBLE LFO" className="flex-1 min-w-[340px]" controls={<>
          <Toggle on={config.wobbleLFO.enabled} onToggle={() => set(['wobbleLFO', 'enabled'], !configRef.current.wobbleLFO.enabled)} label="On" />
          <BtnGroup items={LFO_SHAPES} labels={LFO_SHAPE_LABELS} value={config.wobbleLFO.shape} onSelect={v => set(['wobbleLFO', 'shape'], v)} />
          <div className="flex items-end gap-1">
            <span className="text-[9px] text-text-muted uppercase">Sync</span>
            <CustomSelect value={config.wobbleLFO.sync} onChange={v => set(['wobbleLFO', 'sync'], v)}
              className="text-[10px] rounded px-1 py-0.5 border-none outline-none" style={{ background: 'var(--color-bg-tertiary)', color: 'var(--color-text-secondary)' }}
              options={WOBBLE_SYNC_STEPS.map(s => ({ value: s, label: s }))} />
          </div>
          <Toggle on={config.wobbleLFO.retrigger} onToggle={() => set(['wobbleLFO', 'retrigger'], !configRef.current.wobbleLFO.retrigger)} label="Retrig" />
        </>}>
          <KnobWrap label="Rate" path="wobbleLFO.rate" value={config.wobbleLFO.rate} min={0.1} max={30} onChange={v => set(['wobbleLFO', 'rate'], v)} fmt={v => `${v.toFixed(1)}Hz`} />
          <KnobWrap label="Amount" path="wobbleLFO.amount" value={config.wobbleLFO.amount} min={0} max={100} onChange={v => set(['wobbleLFO', 'amount'], v)} fmt={pct} />
          <KnobWrap label="Pitch" path="wobbleLFO.pitchAmount" value={config.wobbleLFO.pitchAmount} min={0} max={100} onChange={v => set(['wobbleLFO', 'pitchAmount'], v)} fmt={pct} />
          <KnobWrap label="FM Amt" path="wobbleLFO.fmAmount" value={config.wobbleLFO.fmAmount} min={0} max={100} onChange={v => set(['wobbleLFO', 'fmAmount'], v)} fmt={pct} />
          <KnobWrap label="Phase" path="wobbleLFO.phase" value={config.wobbleLFO.phase} min={0} max={360} onChange={v => set(['wobbleLFO', 'phase'], v)} step={1} fmt={v => `${Math.round(v)}°`} />
        </Section>

        <Section label="AMP ENVELOPE" className="min-w-[200px]">
          <KnobWrap label="Attack" path="envelope.attack" value={config.envelope.attack} min={0} max={2000} onChange={v => set(['envelope', 'attack'], v)} fmt={fmtMs} />
          <KnobWrap label="Decay" path="envelope.decay" value={config.envelope.decay} min={0} max={2000} onChange={v => set(['envelope', 'decay'], v)} fmt={fmtMs} />
          <KnobWrap label="Sustain" path="envelope.sustain" value={config.envelope.sustain} min={0} max={100} onChange={v => set(['envelope', 'sustain'], v)} fmt={pct} />
          <KnobWrap label="Release" path="envelope.release" value={config.envelope.release} min={0} max={4000} onChange={v => set(['envelope', 'release'], v)} fmt={fmtMs} />
        </Section>
      </div>

      {/* ── ROW 4: EFFECTS ────────────────────────── */}
      <div data-section-tab="Distortion and formant" className="flex flex-wrap gap-2">
        <Section label="DISTORTION" className="flex-1 min-w-[200px]" controls={<>
          <Toggle on={config.distortion.enabled} onToggle={() => set(['distortion', 'enabled'], !configRef.current.distortion.enabled)} label="On" />
          <BtnGroup items={DIST_TYPES} value={config.distortion.type} onSelect={v => set(['distortion', 'type'], v)} />
        </>}>
          <KnobWrap label="Drive" path="distortion.drive" value={config.distortion.drive} min={0} max={100} onChange={v => set(['distortion', 'drive'], v)} fmt={pct} />
          <KnobWrap label="Tone" path="distortion.tone" value={config.distortion.tone} min={0} max={100} onChange={v => set(['distortion', 'tone'], v)} fmt={pct} />
        </Section>

        <Section label="FORMANT" className="flex-1 min-w-[200px]" controls={<>
          <Toggle on={config.formant.enabled} onToggle={() => set(['formant', 'enabled'], !configRef.current.formant.enabled)} label="On" />
          <BtnGroup items={VOWELS} value={config.formant.vowel.toUpperCase()} onSelect={v => set(['formant', 'vowel'], v)} />
        </>}>
          <KnobWrap label="Morph" path="formant.morph" value={config.formant.morph} min={0} max={100} onChange={v => set(['formant', 'morph'], v)} fmt={pct} />
          <KnobWrap label="LFO Amt" path="formant.lfoAmount" value={config.formant.lfoAmount} min={0} max={100} onChange={v => set(['formant', 'lfoAmount'], v)} fmt={pct} />
        </Section>
      </div>
    </div>
    </KnobLanes.Provider>
  );
};

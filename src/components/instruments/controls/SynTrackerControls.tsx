/**
 * SynTrackerControls.tsx — SynTracker synth instrument editor (slots 1-16).
 *
 * Shows every byte the player reads of a synth (third-party/nuade/players/syntracker/syntracker.c): the record's volume,
 * the 32-step wave, the envelope and filter phases, the vibrato and the wave morph. An edit goes to the store; the
 * exporter writes it into the module, which the playing engine is handed (useTrackerStore).
 */
import React, { useCallback, useEffect, useMemo, useRef } from 'react';
import type { SynTrackerConfig } from '@/types/instrument';
import { Knob } from '@components/controls/Knob';
import { useInstrumentColors } from '@/hooks/useInstrumentColors';
import { BarChart, ParamKnobCell, ParamSection } from '@components/instruments/shared';
import { WavetableEditor, type WavetableData } from '@components/instruments/editors/WavetableEditor';
import { synTrackerEnvelopeLevels } from '@/lib/import/formats/SynTrackerParser';

const WAVE_STEPS = 32;
const PHASE_NAMES = ['Rise 1', 'Fall 1', 'Rise 2', 'Fall 2'];
const UNREAD_AT = [51, 55, 57, 58, 59, 60, 61, 62, 63];

/** The editor's wave (any length and height) as the format's 32 signed steps. */
export function toSynTrackerWave(w: Pick<WavetableData, 'data' | 'max'>): number[] {
  return Array.from({ length: WAVE_STEPS }, (_, i) => {
    const v = w.data[Math.floor((i * w.data.length) / WAVE_STEPS)] ?? 0;
    return Math.max(-128, Math.min(127, Math.round((v * 255) / (w.max || 255)) - 128));
  });
}

type NumberKey = { [K in keyof SynTrackerConfig]-?: SynTrackerConfig[K] extends number ? K : never }[keyof SynTrackerConfig];

interface SynTrackerControlsProps {
  config: SynTrackerConfig;
  onChange: (updates: Partial<SynTrackerConfig>) => void;
}

export const SynTrackerControls: React.FC<SynTrackerControlsProps> = ({ config, onChange }) => {
  const configRef = useRef(config);
  useEffect(() => { configRef.current = config; }, [config]);
  const { accent, knob } = useInstrumentColors('#ff8844', { knob: '#ffaa66', dim: '#331a00' });

  const wave = useMemo<WavetableData>(() => ({ id: 0, data: config.wave.map((v) => v + 128), len: WAVE_STEPS, max: 255 }), [config.wave]);
  const onWave = useCallback((w: WavetableData) => onChange({ wave: toSynTrackerWave(w) }), [onChange]);

  const setPhase = useCallback((seq: 'envelope' | 'filter', index: number, key: 'duration' | 'amount', value: number) => {
    onChange({ [seq]: configRef.current[seq].map((p, i) => (i === index ? { ...p, [key]: value } : p)) });
  }, [onChange]);

  const cell = (label: string, value: number, min: number, max: number, set: (v: number) => void) => (
    <ParamKnobCell key={label} label={label}>
      <Knob value={value} min={min} max={max} step={1} size="sm" color={knob} bipolar={min < 0}
        onChange={(v) => set(Math.round(v))} formatValue={(v) => Math.round(v).toString()} />
    </ParamKnobCell>
  );
  const param = (key: NumberKey, label: string, max: number, min = 0) => cell(label, config[key], min, max, (v) => onChange({ [key]: v }));
  const phases = (seq: 'envelope' | 'filter', names: string[]) => (
    <div className="flex flex-wrap gap-3">
      {config[seq].flatMap((p, i) => [
        cell(`${names[i]} Ticks`, p.duration, 0, 255, (v) => setPhase(seq, i, 'duration', v)),
        cell(`${names[i]} Amount`, p.amount, 0, 255, (v) => setPhase(seq, i, 'amount', v)),
      ])}
    </div>
  );
  // One bar per player tick: the volume the voice gets (scale(volume, level, 6) in syntracker.c).
  const levels = useMemo(
    () => synTrackerEnvelopeLevels(config.envelope).map((level) => (config.volume * level) >> 6),
    [config.envelope, config.volume],
  );
  const phaseStarts = useMemo(() => config.envelope.flatMap((phase, i) => phase.duration === 0 ? [] : [{
    pos: config.envelope.slice(0, i).reduce((ticks, p) => ticks + p.duration, 0), color: knob, label: PHASE_NAMES[i],
  }]), [config.envelope, knob]);

  return (
    // The scroller is outside the column flow: columns inside a height-limited box spill sideways.
    <div className="flex-1 min-h-0 overflow-y-auto">
      <div className="synth-controls-flow flex flex-col gap-3 p-3">
        <ParamSection title="Start Wave">
          <WavetableEditor wavetable={wave} onChange={onWave} height={160} color={accent} />
        </ParamSection>
        <ParamSection title="Volume and Envelope">
          <BarChart data={levels} width={320} height={56} color={accent} maxValues={levels.length} fullScale={64} markers={phaseStarts} />
          <div className="flex flex-wrap gap-3">{param('volume', 'Volume', 64)}</div>
          {phases('envelope', PHASE_NAMES)}
        </ParamSection>
        <ParamSection title="Wave Filter (low-pass, applied again every tick)">
          {phases('filter', ['Phase 1', 'Phase 2', 'Phase 3', 'Phase 4'])}
        </ParamSection>
        <ParamSection title="Vibrato">
          <div className="flex flex-wrap gap-3">
            {param('vibratoSpeed', 'Speed', 15)}
            {param('vibratoDepth', 'Depth', 15)}
            {param('vibratoWave', 'Wave Block', 255)}
          </div>
        </ParamSection>
        <ParamSection title="Wave Morph (speed 0 = off)">
          <div className="flex flex-wrap gap-3">
            {param('morphSpeed', 'Speed', 255)}
            {param('morphStart', 'Start', 255)}
            {param('morphEnd', 'End', 255)}
            {param('morphJump', 'Jump at End', 127, -128)}
            {param('morphWave', 'Wave Block', 255)}
          </div>
        </ParamSection>
        <ParamSection title="Unknown bytes (the player does not read them)">
          <div className="flex flex-wrap gap-3 text-[10px] text-text-muted">
            {config.unread.map((v, i) => (
              <span key={UNREAD_AT[i]}>Byte {UNREAD_AT[i]} <span className="font-mono">${v.toString(16).toUpperCase().padStart(2, '0')}</span></span>
            ))}
          </div>
        </ParamSection>
      </div>
    </div>
  );
};

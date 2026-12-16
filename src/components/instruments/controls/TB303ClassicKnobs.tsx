/**
 * The classic 303 knob row (Tune, Cutoff, Resonance, Envelope Modulation, Decay, Accent, Volume), shared by the
 * DB303 panel (JC303StyledKnobPanel) and the format 303 editors (ProTrekkr). Presentation only: every value and
 * change goes through a TB303KnobAdapter, built by the format's adapter module. A knob the adapter leaves out is
 * not drawn (no dead knobs). Values are normalized 0..1; the adapter scales to the format's range.
 */
import React from 'react';
import { Knob } from '@components/controls/Knob';
import type { ControlTone } from '@components/ui/controlColor';

/**
 * The knobs a player turns live on a 303: the six front-panel knobs plus the Devil Fish performance knobs
 * (owner 2026-12-16). Every 303 editor draws them in the highlight tone; keys are the TB303 param keys.
 */
export const TB303_LIVE_KNOB_KEYS: ReadonlySet<string> = new Set([
  'tuning', 'cutoff', 'resonance', 'envMod', 'decay', 'accent',
  'slideTime', 'softAttack', 'normalDecay', 'accentDecay', 'filterTracking',
]);

/** The tone a 303 knob draws with: highlight for a live knob, else none (the knob keeps its own colour). */
export const tb303KnobTone = (key: string): ControlTone | undefined => (TB303_LIVE_KNOB_KEYS.has(key) ? 'highlight' : undefined);

export type TB303KnobKey = 'tuning' | 'cutoff' | 'resonance' | 'envMod' | 'decay' | 'accent' | 'volume';

export interface TB303KnobBinding {
  /** Normalized 0..1. */
  value: number;
  onChange: (value: number) => void;
  formatValue?: (value: number) => string;
  /** MIDI CC fast path (parameterRouter). Only for a synth the router drives: the knob then ignores `value`. */
  paramKey?: string;
  /** Value resolution on the 0..1 scale (drag and keyboard), e.g. 1/127 for a 7-bit song field. */
  step?: number;
}

export type TB303KnobAdapter = Partial<Record<TB303KnobKey, TB303KnobBinding>>;

export interface TB303KnobSpec { key: TB303KnobKey; label: string; defaultValue: number; bipolar?: boolean; color: string }

export const TB303_CLASSIC_KNOBS: readonly TB303KnobSpec[] = [
  { key: 'tuning', label: 'Tune', defaultValue: 0.5, bipolar: true, color: '#ffcc00' },
  { key: 'cutoff', label: 'Cutoff', defaultValue: 0.5, color: '#ffcc00' },
  { key: 'resonance', label: 'Resonance', defaultValue: 0, color: '#ffcc00' },
  { key: 'envMod', label: 'Envelope Modulation', defaultValue: 0.5, color: '#ffcc00' },
  { key: 'decay', label: 'Decay', defaultValue: 0.5, color: '#ffcc00' },
  { key: 'accent', label: 'Accent', defaultValue: 0.5, color: '#ffcc00' },
  { key: 'volume', label: 'Volume', defaultValue: 0.75, color: '#00ffff' },
];

export interface TB303ClassicKnobsProps {
  adapter: TB303KnobAdapter;
  size?: 'sm' | 'md';
  /** Wraps each drawn knob (the DB303 panel places them absolutely and adds its Wide toggles). */
  place?: (key: TB303KnobKey, knob: React.ReactNode) => React.ReactNode;
}

export const TB303ClassicKnobs: React.FC<TB303ClassicKnobsProps> = ({ adapter, size = 'md', place }) => (
  <>
    {TB303_CLASSIC_KNOBS.map((spec) => {
      const b = adapter[spec.key];
      if (!b) return null;
      const knob = (
        <Knob paramKey={b.paramKey} value={b.value} min={0} max={1} defaultValue={spec.defaultValue} bipolar={spec.bipolar}
          onChange={b.onChange} label={spec.label} size={size} color={spec.color} tone={tb303KnobTone(spec.key)} formatValue={b.formatValue} step={b.step} />
      );
      return <React.Fragment key={spec.key}>{place ? place(spec.key, knob) : knob}</React.Fragment>;
    })}
  </>
);

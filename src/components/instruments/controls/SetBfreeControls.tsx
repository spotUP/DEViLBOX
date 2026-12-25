/**
 * SetBfreeControls.tsx - Hammond B3 organ controls for setBfree WASM engine
 *
 * Layout: Upper/Lower/Pedal drawbars, percussion, vibrato/chorus,
 * Leslie speaker, effects, and master controls.
 */

import React, { useRef, useEffect, useCallback, useState } from 'react';
import { Knob } from '@components/controls/Knob';
import { CustomSelect } from '@components/common/CustomSelect';
import type { SetBfreeConfig } from '@/engine/setbfree/SetBfreeSynth';
import { DEFAULT_SETBFREE } from '@/engine/setbfree/SetBfreeSynth';

interface SetBfreeControlsProps {
  config: SetBfreeConfig;
  onChange: (config: SetBfreeConfig) => void;
}

const DRAWBAR_LABELS = ["16'", "5⅓'", "8'", "4'", "2⅔'", "2'", "1⅗'", "1⅓'", "1'"];
const DRAWBAR_COLORS = [
  '#a0522d', '#a0522d', '#f0f0f0', '#f0f0f0', '#222222',
  '#f0f0f0', '#222222', '#222222', '#f0f0f0',
];

const UPPER_KEYS: (keyof SetBfreeConfig)[] = [
  'upper16', 'upper513', 'upper8', 'upper4', 'upper223',
  'upper2', 'upper135', 'upper113', 'upper1',
];
const LOWER_KEYS: (keyof SetBfreeConfig)[] = [
  'lower16', 'lower513', 'lower8', 'lower4', 'lower223',
  'lower2', 'lower135', 'lower113', 'lower1',
];
const PEDAL_KEYS: (keyof SetBfreeConfig)[] = [
  'pedal16', 'pedal513', 'pedal8', 'pedal4', 'pedal223',
  'pedal2', 'pedal135', 'pedal113', 'pedal1',
];

const VIBRATO_LABELS = ['Off', 'V1', 'C1', 'V2', 'C2', 'V3', 'C3'];
const MANUAL_OPTIONS = [
  { value: '0', label: 'Upper' },
  { value: '1', label: 'Lower' },
  { value: '2', label: 'Pedal' },
];
const LESLIE_LABELS = ['SLOW', 'STOP', 'FAST'];


import { SegmentButton, DrawbarSlider } from '@components/instruments/shared';

import { Button } from '../../ui/Button';
// ============================================================================
// DrawbarBank — a labeled row of 9 drawbar sliders
// ============================================================================

interface DrawbarBankProps {
  title: string;
  keys: (keyof SetBfreeConfig)[];
  merged: SetBfreeConfig;
  update: (key: keyof SetBfreeConfig, value: number) => void;
}

const DrawbarBank: React.FC<DrawbarBankProps> = React.memo(({ title, keys, merged, update }) => (
  <div className="p-2 rounded-lg border bg-dark-bgTertiary border-accent-warning/20">
    <h3 className="font-bold uppercase tracking-tight text-sm mb-2 text-accent-warning">{title}</h3>
    <div className="flex justify-center gap-1 sm:gap-2">
      {DRAWBAR_LABELS.map((label, i) => (
        <DrawbarSlider
          key={i}
          label={label}
          value={(merged[keys[i]] as number) ?? 0}
          color={DRAWBAR_COLORS[i]}
          accentColor="var(--color-warning)"
          onChange={(v) => update(keys[i], v)}
        />
      ))}
    </div>
  </div>
));
DrawbarBank.displayName = 'DrawbarBank';

// ============================================================================
// SetBfreeControls — main component
// ============================================================================

export const SetBfreeControls: React.FC<SetBfreeControlsProps> = ({ config, onChange }) => {
  const configRef = useRef(config);
  useEffect(() => { configRef.current = config; }, [config]);

  const [showPedals, setShowPedals] = useState(false);

  const updateParam = useCallback((key: keyof SetBfreeConfig, value: number) => {
    onChange({ ...configRef.current, [key]: value });
  }, [onChange]);

  const merged = { ...DEFAULT_SETBFREE, ...config } as Required<SetBfreeConfig>;

  return (
    <div className="synth-controls-flow grid grid-cols-4 gap-2 p-2 overflow-y-auto text-xs">
      {/* ═══ MANUAL ═══ */}
      <div className="p-2 rounded-lg border bg-dark-bgTertiary border-accent-warning/20">
        <h3 className="text-[11px] font-medium mb-2 text-accent-warning">Manual</h3>
        <CustomSelect
          value={String(merged.manual)}
          options={MANUAL_OPTIONS}
          onChange={(v) => updateParam('manual', Number(v))}
          title="The manual that the notes of this instrument play"
        />
        <p className="mt-2 text-[10px] text-text-muted">
          Notes: Upper and Lower C2 to C7, Pedal C1 to G3.
        </p>
      </div>

      {/* ═══ UPPER MANUAL ═══ */}
      <DrawbarBank title="Upper Manual" keys={UPPER_KEYS} merged={merged} update={updateParam} />

      {/* ═══ LOWER MANUAL ═══ */}
      <DrawbarBank title="Lower Manual" keys={LOWER_KEYS} merged={merged} update={updateParam} />

      {/* ═══ PEDALS (collapsible) ═══ */}
      <div className="p-2 rounded-lg border bg-dark-bgTertiary border-accent-warning/20">
        <Button variant="ghost" size="sm"
          onClick={() => setShowPedals(!showPedals)}
          className=" uppercase tracking-tight text-sm text-accent-warning w-full text-left flex items-center gap-2"
        >
          <span className={`transition-transform ${showPedals ? 'rotate-90' : ''}`}>&#9654;</span>
          Pedals
        </Button>
        {showPedals && (
          <div className="flex justify-center gap-1 sm:gap-2 mt-4">
            {DRAWBAR_LABELS.map((label, i) => (
              <DrawbarSlider
                key={i}
                label={label}
                value={(merged[PEDAL_KEYS[i]] as number) ?? 0}
                color={DRAWBAR_COLORS[i]}
                onChange={(v) => updateParam(PEDAL_KEYS[i], v)}
              />
            ))}
          </div>
        )}
      </div>

      {/* ═══ PERCUSSION ═══ */}
      <div className="p-2 rounded-lg border bg-dark-bgTertiary border-accent-warning/20">
        <h3 className="font-bold uppercase tracking-tight text-sm mb-3 text-accent-warning">Percussion</h3>
        <div className="flex flex-wrap items-center gap-4">
          <SegmentButton
            labels={['OFF', 'ON']}
            value={merged.percEnable}
            onChange={(v) => updateParam('percEnable', v)}
          />
          <div className="w-px h-8 bg-dark-bgHover" />
          <SegmentButton
            labels={['SOFT', 'NORMAL']}
            value={merged.percVolume}
            onChange={(v) => updateParam('percVolume', v)}
          />
          <div className="w-px h-8 bg-dark-bgHover" />
          <SegmentButton
            labels={['SLOW', 'FAST']}
            value={merged.percDecay}
            onChange={(v) => updateParam('percDecay', v)}
          />
          <div className="w-px h-8 bg-dark-bgHover" />
          <SegmentButton
            labels={['2ND', '3RD']}
            value={merged.percHarmonic}
            onChange={(v) => updateParam('percHarmonic', v)}
          />
          <div className="w-px h-8 bg-dark-bgHover" />
          <Knob
            label="Gain"
            value={merged.percGain}
            min={0}
            max={22}
            defaultValue={11}
            onChange={(v) => updateParam('percGain', v)}
            color="var(--color-warning)"
          />
        </div>
      </div>

      {/* ═══ VIBRATO / CHORUS ═══ */}
      <div className="p-2 rounded-lg border bg-dark-bgTertiary border-accent-warning/20">
        <h3 className="font-bold uppercase tracking-tight text-sm mb-3 text-accent-warning">Vibrato / Chorus</h3>
        <div className="flex flex-wrap items-start gap-4">
          <SegmentButton
            labels={VIBRATO_LABELS}
            value={merged.vibratoType}
            onChange={(v) => updateParam('vibratoType', v)}
          />
          <div className="w-px h-8 bg-dark-bgHover" />
          <div className="flex gap-1">
            <Button variant="default" size="sm"
              onClick={() => updateParam('vibratoUpper', merged.vibratoUpper ? 0 : 1)}
              className={`px-3 py-1.5 text-xs rounded transition-all ${
                merged.vibratoUpper
                  ? 'bg-accent-warning text-text-inverse'
                  : 'bg-dark-bgTertiary text-text-secondary hover:bg-dark-bgHover'
              }`}
            >
              UPPER
            </Button>
            <Button variant="default" size="sm"
              onClick={() => updateParam('vibratoLower', merged.vibratoLower ? 0 : 1)}
              className={`px-3 py-1.5 text-xs rounded transition-all ${
                merged.vibratoLower
                  ? 'bg-accent-warning text-text-inverse'
                  : 'bg-dark-bgTertiary text-text-secondary hover:bg-dark-bgHover'
              }`}
            >
              LOWER
            </Button>
          </div>
          <Knob
            label="Freq"
            value={merged.vibratoFreq}
            min={4}
            max={22}
            defaultValue={7}
            onChange={(v) => updateParam('vibratoFreq', v)}
            color="var(--color-warning)"
            unit="Hz"
          />
        </div>
      </div>

      {/* ═══ LESLIE SPEAKER ═══ */}
      <div className="p-2 rounded-lg border bg-dark-bgTertiary border-accent-warning/20">
        <h3 className="font-bold uppercase tracking-tight text-sm mb-3 text-accent-warning">Leslie Speaker</h3>
        <div className="flex flex-wrap items-start gap-4">
          <SegmentButton
            labels={LESLIE_LABELS}
            value={merged.leslieSpeed}
            onChange={(v) => updateParam('leslieSpeed', v)}
          />
          <div className="w-px h-8 bg-dark-bgHover" />
          <Button variant="danger" size="sm"
            onClick={() => updateParam('leslieBrake', merged.leslieBrake ? 0 : 1)}
            className={`px-3 py-1.5 text-xs rounded transition-all ${
              merged.leslieBrake
                ? 'bg-accent-error text-text-inverse'
                : 'bg-dark-bgTertiary text-text-secondary hover:bg-dark-bgHover'
            }`}
          >
            BRAKE
          </Button>
        </div>
        <div className="flex flex-wrap gap-4 mt-3 justify-center">
          <Knob label="Horn Slow" value={merged.hornSlowRpm} min={5} max={200} defaultValue={40}
            onChange={(v) => updateParam('hornSlowRpm', v)} color="var(--color-warning)" unit="rpm" />
          <Knob label="Horn Fast" value={merged.hornFastRpm} min={100} max={900} defaultValue={400}
            onChange={(v) => updateParam('hornFastRpm', v)} color="var(--color-warning)" unit="rpm" />
          <Knob label="Horn Acc" value={merged.hornAccel} min={0.05} max={2.0} defaultValue={0.161}
            onChange={(v) => updateParam('hornAccel', v)} color="var(--color-warning)" unit="s" />
          <Knob label="Drum Slow" value={merged.drumSlowRpm} min={5} max={100} defaultValue={36}
            onChange={(v) => updateParam('drumSlowRpm', v)} color="var(--color-warning)" unit="rpm" />
          <Knob label="Drum Fast" value={merged.drumFastRpm} min={60} max={600} defaultValue={357}
            onChange={(v) => updateParam('drumFastRpm', v)} color="var(--color-warning)" unit="rpm" />
          <Knob label="Drum Acc" value={merged.drumAccel} min={0.5} max={10.0} defaultValue={4.127}
            onChange={(v) => updateParam('drumAccel', v)} color="var(--color-warning)" unit="s" />
        </div>
      </div>

      {/* ═══ EFFECTS ═══ */}
      <div className="p-2 rounded-lg border bg-dark-bgTertiary border-accent-warning/20">
        <h3 className="font-bold uppercase tracking-tight text-sm mb-3 text-accent-warning">Effects</h3>
        <div className="flex flex-wrap items-start gap-4 justify-center">
          <Button variant="danger" size="sm"
            onClick={() => updateParam('overdriveEnable', merged.overdriveEnable ? 0 : 1)}
            className={`px-3 py-1.5 text-xs rounded transition-all ${
              merged.overdriveEnable
                ? 'bg-accent-error text-text-inverse'
                : 'bg-dark-bgTertiary text-text-secondary hover:bg-dark-bgHover'
            }`}
          >
            OVERDRIVE
          </Button>
          <Knob label="OD Char" value={merged.overdriveCharacter} min={0} max={127} defaultValue={0}
            onChange={(v) => updateParam('overdriveCharacter', v)} color="var(--color-warning)" />
          <div className="w-px h-8 bg-dark-bgHover" />
          <Knob label="Reverb Mix" value={merged.reverbMix} min={0} max={1} defaultValue={0.1}
            onChange={(v) => updateParam('reverbMix', v)} color="var(--color-warning)" />
        </div>
      </div>

      {/* ═══ MASTER ═══ */}
      <div className="p-2 rounded-lg border bg-dark-bgTertiary border-accent-warning/20">
        <h3 className="font-bold uppercase tracking-tight text-sm mb-3 text-accent-warning">Master</h3>
        <div className="flex flex-wrap gap-4 justify-center">
          <Knob label="Volume" value={merged.volume} min={0} max={1} defaultValue={0.8}
            onChange={(v) => updateParam('volume', v)} color="var(--color-warning)" />
          <Knob label="Key Click" value={merged.keyClick} min={0} max={1} defaultValue={0.5}
            onChange={(v) => updateParam('keyClick', v)} color="var(--color-warning)" />
          <Knob label="Tuning" value={merged.tuning} min={220} max={880} defaultValue={440}
            onChange={(v) => updateParam('tuning', v)} color="var(--color-warning)" unit="Hz" />
          <Knob label="Output" value={merged.outputLevel} min={0} max={1} defaultValue={0.8}
            onChange={(v) => updateParam('outputLevel', v)} color="var(--color-warning)" />
          <Knob label="Swell" value={merged.swellPedal} min={0} max={1} defaultValue={1}
            onChange={(v) => updateParam('swellPedal', v)} color="var(--color-warning)" />
        </div>
      </div>
    </div>
  );
};

export default SetBfreeControls;

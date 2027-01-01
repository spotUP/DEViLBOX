/**
 * HelmModulationList - the modulations a Helm instrument holds, as a list in its knob view: source, modulated control,
 * a knob for the amount and Remove. New ones are made in the drawn editor (pick a source, turn a knob), as in Helm.
 * The amount runs over the whole range of the modulated control, both ways (Helm's ModulationSlider).
 */
import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Sliders } from 'lucide-react';
import { Knob } from '@components/controls/Knob';
import { Button } from '@components/ui/Button';
import { HELM_PARAM_ID, helmModulations } from '@lib/helmPresetLoader';
import { HELM_PARAM_RANGES } from '@lib/presetImport/tables/helmParams';
import { instrumentStep } from '@lib/presets/replacePreset';
import type { InstrumentConfig } from '@typedefs/instrument';

const SOURCE_NAMES: Record<string, string> = {
  mono_lfo_1: 'Mono LFO 1', mono_lfo_2: 'Mono LFO 2', poly_lfo: 'Poly LFO', step_sequencer: 'Step sequencer',
  amp_envelope: 'Amplitude envelope', fil_envelope: 'Filter envelope', mod_envelope: 'Mod envelope',
  velocity: 'Velocity', note: 'Note', random: 'Random', aftertouch: 'Aftertouch', mod_wheel: 'Mod wheel',
  pitch_wheel: 'Pitch wheel',
};

/** After the last turn of the wheel, this long until the turning counts as done. */
const WHEEL_REST_MS = 400;

/**
 * Makes what one gesture on the amount knobs does to the instrument one step of undo, as a gesture in the drawn
 * editor is: a drag from press to release, a double click, a turn of the wheel, a typed value. The handlers go on
 * an element around the knobs and see each event before the knob does.
 */
function useGestureSteps(instrumentId: number) {
  /** The modulation whose knob is in the hand: its row stays while the amount passes 0. */
  const [inHand, setInHand] = useState<string | null>(null);
  const step = useRef<(() => void) | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const held = useRef<(() => void) | null>(null);

  const close = useCallback(() => {
    if (timer.current) clearTimeout(timer.current);
    timer.current = null;
    step.current?.();
    step.current = null;
    setInHand(null);
  }, []);
  /** The step is open from now until `ms` after the last call: the knob writes its value in its own handler first. */
  const open = useCallback((key: string, ms?: number) => {
    if (!step.current) step.current = instrumentStep(instrumentId, (name) => `Modulation ${name}`);
    setInHand(key);
    if (timer.current) clearTimeout(timer.current);
    timer.current = ms === undefined ? null : setTimeout(close, ms);
  }, [instrumentId, close]);

  const press = useCallback((key: string) => {
    if (held.current) return;
    open(key);
    const release = () => {
      held.current?.();
      open(key, 0);
    };
    window.addEventListener('pointerup', release, true);
    window.addEventListener('pointercancel', release, true);
    held.current = () => {
      window.removeEventListener('pointerup', release, true);
      window.removeEventListener('pointercancel', release, true);
      held.current = null;
    };
  }, [open]);

  useEffect(() => () => { held.current?.(); close(); }, [close]);

  /** For the element around the knob of one modulation. */
  const around = (key: string) => {
    const brief = () => { if (!held.current) open(key, 0); };
    return {
      onPointerDownCapture: () => press(key),
      onWheelCapture: () => { if (!held.current) open(key, WHEEL_REST_MS); },
      onDoubleClickCapture: brief, onContextMenuCapture: brief, onKeyDownCapture: brief, onBlurCapture: brief,
    };
  };
  return { inHand, around };
}

interface HelmModulationListProps {
  instrument: InstrumentConfig;
  /** Name of a control as the knob view shows it, by Helm's own name. */
  controlName: (destination: string) => string;
  /** Sets one stored parameter of the instrument and of the running synth. */
  onAmount: (key: string, id: number, amount: number) => void;
  knobColor?: string;
  accentColor?: string;
  /** Of the group the list stands in, as the other groups of the knob view have them. */
  className?: string;
  style?: React.CSSProperties;
}

export const HelmModulationList: React.FC<HelmModulationListProps> = ({ instrument, controlName, onAmount, knobColor, accentColor, className, style }) => {
  const parameters = instrument.parameters as Record<string, unknown> | undefined;
  const { inHand, around } = useGestureSteps(instrument.id);
  // Amount 0 is no modulation. The row of a knob in the hand stays while it passes 0.
  const held = helmModulations(parameters).map((m) => m.key);
  const rows = inHand && !held.includes(inHand) && typeof parameters?.[inHand] === 'number' ? [...held, inHand] : held;

  if (!rows.length) return null;

  const remove = (key: string) => {
    const endStep = instrumentStep(instrument.id, (name) => `Modulation ${name}`);
    onAmount(key, HELM_PARAM_ID[key], 0);
    endStep();
  };

  return (
    <div className={className} style={style}>
      <div className="flex items-center gap-2 mb-2">
        <Sliders size={16} style={{ color: accentColor }} />
        <h3 className="font-medium text-sm" style={{ color: accentColor }}>Modulations</h3>
      </div>
      <div className="flex flex-col gap-2">
      {rows.map((key) => {
        const [source, destination] = key.slice('mod:'.length).split('>');
        const [min, max] = HELM_PARAM_RANGES[destination] ?? [0, 1];
        const amount = Number(parameters?.[key]) || 0;
        return (
          <div key={key} className="flex items-center gap-2 p-1 rounded border border-dark-borderLight bg-dark-bgTertiary">
            <div className="flex-1 min-w-0 text-[11px] text-text-primary">
              <div className="truncate">{SOURCE_NAMES[source] ?? source}</div>
              <div className="truncate text-text-secondary">to {controlName(destination)}</div>
            </div>
            <div {...around(key)}>
            <Knob
              label="Amount"
              value={amount}
              min={min - max}
              max={max - min}
              defaultValue={0}
              bipolar
              onChange={(value) => onAmount(key, HELM_PARAM_ID[key], value)}
              color={knobColor}
            />
            </div>
            <Button variant="ghost" size="sm" aria-label={`Remove ${SOURCE_NAMES[source] ?? source} to ${controlName(destination)}`} onClick={() => remove(key)}>
              Remove
            </Button>
          </div>
        );
      })}
      </div>
    </div>
  );
};

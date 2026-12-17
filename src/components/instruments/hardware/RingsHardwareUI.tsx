/**
 * RingsHardwareUI.tsx - Mutable Instruments Rings front panel, drawn (design: Emilie Gillet, MIT).
 * 14 HP layout as the module: Polyphony and Resonator buttons with their LEDs, the big Frequency and Structure
 * knobs, Brightness / Damping / Position, the five attenuverters over their CV jacks, then STRUM, V/OCT, IN and
 * the ODD and EVEN outputs. LED colours and button steps follow the firmware (rings/ui.cc).
 * Edits the same instrument.rings config as RingsControls. Inventory:
 * thoughts/shared/research/rings-parameter-audit-2026-12-17.md.
 */
import React, { useEffect, useRef } from 'react';
import { useInstrumentStore } from '@stores/useInstrumentStore';
import {
  DEFAULT_RINGS, RINGS_FX_NAMES, RINGS_MODEL_NAMES, RINGS_POLYPHONY_NAMES, RINGS_SOURCE_NAMES,
  ringsAmountLabel, ringsFrequencyAmountLabel, ringsFrequencyLabel, ringsLfoRateLabel,
  type RingsConfig, type RingsParamKey,
} from '@/engine/rings/RingsSynth';
import { Knob } from '@components/controls/Knob';
import { CustomSelect } from '@components/common/CustomSelect';
import { EurorackKnob } from './eurorack/EurorackKnob';
import { Jack, Led, ModulePanel, PANEL_INK, PanelLabel, PushButton } from './eurorack/ModulePanel';

const pct = (v: number) => `${Math.round(v * 100)}%`;
const options = (names: readonly string[]) => names.map((name, i) => ({ value: String(i), label: name }));
const SELECT = 'w-full bg-dark-bgTertiary border border-dark-borderLight rounded text-text-primary font-mono text-xs px-1 py-0.5';

/** ui.cc: both LEDs show choice 0, 1, 2 as green, yellow, red. */
const LED_COLOURS = ['#3fbf5f', '#f0c030', '#e04040'] as const;
/** Cable colour per jack source (index = RINGS_SOURCE_NAMES). */
const CABLE = ['#8a8c92', '#d9a441', '#4a90c9', '#b05fc0'] as const;
const NOTE_CABLE = '#c94a4a';
const DISASTROUS_PEACE = RINGS_MODEL_NAMES.length - 1;

/** The CV jack row, left to right as printed on the module. */
const CV_ROW: { name: string; amount: RingsParamKey; source: RingsParamKey; cx: number; fmt: (v: number) => string }[] = [
  { name: 'Brightness', amount: 'brightnessAmount', source: 'brightnessSource', cx: 38, fmt: ringsAmountLabel },
  { name: 'Frequency', amount: 'frequencyAmount', source: 'frequencySource', cx: 94, fmt: ringsFrequencyAmountLabel },
  { name: 'Damping', amount: 'dampingAmount', source: 'dampingSource', cx: 150, fmt: ringsAmountLabel },
  { name: 'Structure', amount: 'structureAmount', source: 'structureSource', cx: 206, fmt: ringsAmountLabel },
  { name: 'Position', amount: 'positionAmount', source: 'positionSource', cx: 262, fmt: ringsAmountLabel },
];

export interface RingsFaceplateProps {
  config: RingsConfig;
  onChange: (key: RingsParamKey, value: number) => void;
}

/** The panel itself, store-free so tests and the store adapter share it. */
export const RingsFaceplate: React.FC<RingsFaceplateProps> = ({ config, onChange }) => {
  const model = Math.max(0, Math.min(DISASTROUS_PEACE, Math.round(config.model)));
  const poly = Math.max(0, Math.min(RINGS_POLYPHONY_NAMES.length - 1, Math.round(config.polyphony)));
  const fx = Math.max(0, Math.min(RINGS_FX_NAMES.length - 1, Math.round(config.fx)));
  const easterEgg = model === DISASTROUS_PEACE;
  // ui.cc: in Disastrous Peace the Resonator button and LED act on the effect (string_synth_->set_fx(model)).
  const shown = easterEgg ? fx : model;

  const pot = (key: RingsParamKey, label: string, cx: number, cy: number, radius: number,
    fmt: (v: number) => string = pct, variant?: 'trimmer') => (
    <EurorackKnob cx={cx} cy={cy} radius={radius} variant={variant} value={config[key]} onChange={(v) => onChange(key, v)}
      label={label} defaultValue={DEFAULT_RINGS[key]} paramKey={`rings.${key}`} formatValue={fmt} />
  );
  const gateJack = (key: RingsParamKey, label: string, cx: number, on: string, off: string) => (
    <Jack cx={cx} cy={468} label={label} patched={config[key] >= 0.5} cableColor={NOTE_CABLE}
      detail={`${config[key] >= 0.5 ? on : off} (click to ${config[key] >= 0.5 ? 'unplug' : 'plug in'})`}
      onClick={() => onChange(key, config[key] >= 0.5 ? 0 : 1)} />
  );
  // ui.cc short press: 1 -> 2 -> 4 voices; from the hidden 3 voices the next press gives 4.
  const nextPolyphony = poly === 3 ? 2 : (poly + 1) % 3;
  // ui.cc short press: next of three inside the bank; a bonus-bank model first returns to the basic bank.
  const nextModel = easterEgg ? (fx + 1) % RINGS_FX_NAMES.length : model >= 3 ? model - 3 : (model + 1) % 3;

  return (
    <div className="rings-panel flex items-start gap-3 p-3 h-full overflow-auto font-mono text-text-primary">
      <ModulePanel width={300} height={540} title="Rings" credit="Mutable Instruments Rings by Emilie Gillet (MIT)">
        <PanelLabel x={205} y={36} text="Resonator" size={9} />

        <PushButton cx={52} cy={76} label="Polyphony" detail={`${RINGS_POLYPHONY_NAMES[poly]} (click for the next)`}
          onClick={() => onChange('polyphony', nextPolyphony)} />
        {/* ui.cc: 1 voice green, 2 yellow, 4 red; 3 voices = red with green breathing over it */}
        <Led cx={82} cy={76} color={poly === 3 ? LED_COLOURS[2] : LED_COLOURS[poly]} />
        {poly === 3 && <Led cx={82} cy={76} color={LED_COLOURS[0]} pulse />}
        <PanelLabel x={67} y={100} text="Polyphony" size={7} />

        <PushButton cx={218} cy={76} label="Resonator" detail={`${easterEgg ? RINGS_FX_NAMES[fx] : RINGS_MODEL_NAMES[model]} (click for the next)`}
          onClick={() => onChange(easterEgg ? 'fx' : 'model', nextModel)} />
        {/* ui.cc: bonus-bank models (and effects 3..5) breathe in the same colours */}
        <Led cx={248} cy={76} color={LED_COLOURS[shown % 3]} pulse={shown >= 3} />
        <PanelLabel x={233} y={100} text="Resonator" size={7} />

        {pot('frequency', 'Frequency', 85, 155, 30, ringsFrequencyLabel)}
        {pot('structure', 'Structure', 215, 155, 30)}
        <PanelLabel x={85} y={204} text="Frequency" />
        <PanelLabel x={215} y={204} text="Structure" />

        {pot('brightness', 'Brightness', 60, 252, 22)}
        {pot('damping', 'Damping', 150, 252, 22)}
        {pot('position', 'Position', 240, 252, 22)}
        <PanelLabel x={60} y={291} text="Brightness" />
        <PanelLabel x={150} y={291} text="Damping" />
        <PanelLabel x={240} y={291} text="Position" />

        {CV_ROW.map((row) => {
          const src = Math.max(0, Math.min(RINGS_SOURCE_NAMES.length - 1, Math.round(config[row.source])));
          return (
            <React.Fragment key={row.name}>
              {pot(row.amount, `${row.name} Attenuverter`, row.cx, 332, 9, row.fmt, 'trimmer')}
              <PanelLabel x={row.cx} y={362} text={row.name} size={6.5} />
              <Jack cx={row.cx} cy={388} label={`${row.name} Jack`} patched={src > 0} cableColor={CABLE[src]}
                detail={`${RINGS_SOURCE_NAMES[src]} (click for the next source)`}
                onClick={() => onChange(row.source, (src + 1) % RINGS_SOURCE_NAMES.length)} />
            </React.Fragment>
          );
        })}

        <rect x={12} y={424} width={276} height={78} rx={4} fill={PANEL_INK} />
        <PanelLabel x={38} y={442} text="Strum" size={6.5} inverse />
        <PanelLabel x={94} y={442} text="Volt per Octave" size={6.5} inverse />
        <PanelLabel x={150} y={442} text="In" size={6.5} inverse />
        <PanelLabel x={206} y={442} text="Odd" size={6.5} inverse />
        <PanelLabel x={262} y={442} text="Even" size={6.5} inverse />
        {gateJack('strumPatched', 'Strum Jack', 38, 'Each note strums', 'Unpatched: a strum on each pitch change')}
        {gateJack('notePatched', 'Volt per Octave Jack', 94, 'Notes set the pitch', 'Unpatched: the Frequency knob alone sets the pitch')}
        <Jack cx={150} cy={468} label="In Jack" patched={false} detail="Unpatched: the module excites itself on each strum" />
        <Jack cx={206} cy={468} label="Odd Jack" patched cableColor={CABLE[0]} detail="Left output" />
        {gateJack('evenPatched', 'Even Jack', 262, 'Right output: even partials or strings', 'Unpatched: odd and even mixed on both sides')}
      </ModulePanel>

      <div className="flex flex-col gap-2 w-64 shrink-0 p-2 bg-dark-bgSecondary border border-dark-border rounded">
        <span className="text-[10px] text-text-muted">Resonator Model</span>
        <CustomSelect value={String(model)} onChange={(v) => onChange('model', Number(v))} options={options(RINGS_MODEL_NAMES)} className={SELECT} />
        <span className="text-[10px] text-text-muted">Polyphony</span>
        <CustomSelect value={String(poly)} onChange={(v) => onChange('polyphony', Number(v))} options={options(RINGS_POLYPHONY_NAMES)} className={SELECT} />
        {easterEgg && (
          <>
            <span className="text-[10px] text-text-muted">Disastrous Peace Effect</span>
            <CustomSelect value={String(fx)} onChange={(v) => onChange('fx', Number(v))} options={options(RINGS_FX_NAMES)} className={SELECT} />
          </>
        )}
        <div className="flex gap-3 border-t border-dark-border pt-2">
          {([['lfoRate', 'Oscillator Rate', ringsLfoRateLabel], ['modulationDepth', 'Modulation Depth', pct], ['volume', 'Volume', pct]] as const).map(([key, label, fmt]) => (
            <Knob key={key} value={config[key]} min={0} max={1} onChange={(v) => onChange(key, v)} label={label} size="sm"
              defaultValue={DEFAULT_RINGS[key]} paramKey={`rings.${key}`} formatValue={fmt} />
          ))}
        </div>
        <div className="flex flex-col gap-1 border-t border-dark-border pt-2">
          <span className="text-[10px] text-text-muted">Jack sources (click a jack to repatch)</span>
          {RINGS_SOURCE_NAMES.map((name, i) => (
            <span key={name} className="flex items-center gap-2 text-[9px] text-text-secondary">
              <svg width={10} height={10} aria-hidden="true"><circle cx={5} cy={5} r={4.5} fill={CABLE[i]} /></svg>
              {name}
            </span>
          ))}
        </div>
      </div>
    </div>
  );
};

export const RingsHardwareUI: React.FC<{ instrumentId?: number }> = ({ instrumentId }) => {
  const stored = useInstrumentStore(s => s.instruments.find(i => i.id === instrumentId)?.rings);
  const updateInstrument = useInstrumentStore(s => s.updateInstrument);
  const config: RingsConfig = { ...DEFAULT_RINGS, ...stored };
  const configRef = useRef(config);
  useEffect(() => { configRef.current = config; });

  const onChange = (key: RingsParamKey, value: number) => {
    if (instrumentId !== undefined) updateInstrument(instrumentId, { rings: { ...configRef.current, [key]: value } });
  };

  return <RingsFaceplate config={config} onChange={onChange} />;
};

export default RingsHardwareUI;

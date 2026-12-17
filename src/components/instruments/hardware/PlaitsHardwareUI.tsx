/**
 * PlaitsHardwareUI.tsx - Mutable Instruments Plaits faceplate (design: Emilie Gillet, MIT).
 * A drawing of the 12 HP front panel (own artwork, built from the eurorack/ panel parts): the two buttons over
 * the 8-LED engine column, the big Frequency and Harmonics knobs, Timbre and Morph, the three attenuverters and
 * the two jack rows. A jack shows a plug when something feeds it; click a CV jack to step its source.
 * The settings the module hides behind a held button, and the DEViLBOX-only ones, sit in the panel beside it.
 * Edits the same instrument.plaits config as PlaitsControls.
 * Deviation from the module, on purpose: Engine steps inside the bank and Bank steps the bank, so one LED column
 * reaches all 24 engines (the module steps the pitched bank with one button and the noise bank with the other).
 */
import React, { useEffect, useRef } from 'react';
import { useInstrumentStore } from '@stores/useInstrumentStore';
import {
  DEFAULT_PLAITS, PLAITS_BANK_NAMES, PLAITS_ENGINE_CONTROLS, PLAITS_ENGINE_NAMES, PLAITS_OCTAVE_NAMES,
  PLAITS_SOURCE_NAMES, plaitsAmountLabel, plaitsFrequencyLabel, plaitsLfoRateLabel, type PlaitsConfig, type PlaitsParamKey, PLAITS_SPEECH_ENGINE,
} from '@/engine/plaits/PlaitsSynth';
import { Knob } from '@components/controls/Knob';
import { CustomSelect } from '@components/common/CustomSelect';
import { PlaitsSpeechTextInput } from '../controls/PlaitsSpeechTextInput';
import { EurorackKnob } from './eurorack/EurorackKnob';
import { Jack, Led, ModulePanel, PanelLabel, PushButton, PANEL_INK } from './eurorack/ModulePanel';

const ROWS = 8;
/** Bank LED colours: the Plaits 1.2 bank orange, the pitched bank green, the noise bank red. */
const BANK_LED = ['#f0a030', '#3fbf5f', '#e04040'] as const;
/** Cable colour per jack source (index = source), also the legend beside the panel. */
const CABLE = ['#8a8c92', '#d9a441', '#4a90c9', '#b05fc0'] as const;
const NOTE_CABLE = '#c94a4a';

const PANEL_W = 256;
const PANEL_H = 540;
const JACK_X = [32, 80, 128, 176, 224] as const;
/** CV jack row, left to right as on the module. */
const CV_JACKS: readonly { key: PlaitsParamKey; label: string }[] = [
  { key: 'modelSource', label: 'Model' },
  { key: 'timbreSource', label: 'Timbre' },
  { key: 'fmSource', label: 'FM' },
  { key: 'morphSource', label: 'Morph' },
  { key: 'harmonicsSource', label: 'Harmonics' },
];

const ENGINE_OPTIONS = PLAITS_BANK_NAMES.map((label, b) => ({
  label,
  options: PLAITS_ENGINE_NAMES.slice(b * ROWS, b * ROWS + ROWS).map((name, r) => ({ value: String(b * ROWS + r), label: name })),
}));
const OCTAVE_OPTIONS = PLAITS_OCTAVE_NAMES.map((label, i) => ({ value: String(i), label }));
const SELECT = 'w-full bg-dark-bgTertiary border border-dark-borderLight rounded text-text-primary font-mono text-xs px-1 py-0.5';

const pct = (v: number) => `${Math.round(v * 100)}%`;

export interface PlaitsFaceplateProps {
  config: PlaitsConfig;
  onChange: (key: PlaitsParamKey, value: number) => void;
  /** Speech model typed text; the input shows only when this is given. */
  onSpeechText?: (text: string) => void;
}

/** The panel itself, store-free so tests and the store adapter share it. */
export const PlaitsFaceplate: React.FC<PlaitsFaceplateProps> = ({ config, onChange, onSpeechText }) => {
  const engine = Math.max(0, Math.min(PLAITS_ENGINE_NAMES.length - 1, Math.round(config.engine)));
  const bank = Math.floor(engine / ROWS);
  const row = engine % ROWS;
  const [harmonicsLabel, timbreLabel, morphLabel] = PLAITS_ENGINE_CONTROLS[engine];
  const source = (key: PlaitsParamKey) => Math.max(0, Math.min(PLAITS_SOURCE_NAMES.length - 1, Math.round(config[key])));

  const pot = (key: PlaitsParamKey, label: string, cx: number, cy: number, radius: number, fmt: (v: number) => string, variant?: 'trimmer') => (
    <EurorackKnob
      cx={cx} cy={cy} radius={radius} variant={variant}
      value={config[key]}
      onChange={(v) => onChange(key, v)}
      label={label}
      defaultValue={DEFAULT_PLAITS[key]}
      paramKey={`plaits.${key}`}
      formatValue={fmt}
    />
  );
  const setting = (key: PlaitsParamKey, label: string, fmt: (v: number) => string, title?: string) => (
    <Knob
      value={config[key]} min={0} max={1}
      onChange={(v) => onChange(key, v)}
      label={label} size="sm"
      defaultValue={DEFAULT_PLAITS[key]}
      paramKey={`plaits.${key}`}
      formatValue={fmt}
      title={title}
    />
  );
  const gate = (key: 'triggerPatched' | 'levelPatched', label: string, cx: number, on: string, off: string) => {
    const patched = config[key] >= 0.5;
    return (
      <Jack cx={cx} cy={462} label={`${label} Jack`} patched={patched} cableColor={NOTE_CABLE}
        detail={patched ? on : off} onClick={() => onChange(key, patched ? 0 : 1)} />
    );
  };

  return (
    <div className="plaits-panel flex items-start gap-3 p-3 h-full overflow-auto font-mono text-text-primary">
      <ModulePanel width={PANEL_W} height={PANEL_H} title="Plaits" credit="Macro Oscillator 2 - design Emilie Gillet, Mutable Instruments (MIT)">
        <PanelLabel x={104} y={52} text="Engine" size={7} />
        <PanelLabel x={152} y={52} text="Bank" size={7} />
        <PushButton cx={104} cy={68} label="Engine" detail="Next engine in this bank"
          onClick={() => onChange('engine', bank * ROWS + ((row + 1) % ROWS))} />
        <PushButton cx={152} cy={68} label="Bank" detail={`Same row in the next bank (now: ${PLAITS_BANK_NAMES[bank]})`}
          onClick={() => onChange('engine', ((bank + 1) % PLAITS_BANK_NAMES.length) * ROWS + row)} />

        <g role="radiogroup" aria-label="Engine">
          {Array.from({ length: ROWS }, (_, r) => {
            const idx = bank * ROWS + r;
            const pick = () => onChange('engine', idx);
            return (
              <g key={r} role="radio" tabIndex={0} aria-checked={r === row} aria-label={PLAITS_ENGINE_NAMES[idx]}
                onClick={pick} onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); pick(); } }}
                className="focus:outline-none" style={{ cursor: 'pointer' }}>
                <title>{PLAITS_ENGINE_NAMES[idx]}</title>
                <rect x={118} y={90 + r * 16} width={20} height={16} fill="transparent" />
                <Led cx={128} cy={98 + r * 16} color={r === row ? BANK_LED[bank] : undefined} />
              </g>
            );
          })}
        </g>

        {pot('frequency', 'Frequency', 56, 130, 30, (v) => plaitsFrequencyLabel(v, config.octave))}
        {pot('harmonics', 'Harmonics', 200, 130, 30, pct)}
        <PanelLabel x={56} y={180} text="Frequency" />
        <PanelLabel x={200} y={180} text="Harmonics" />
        {pot('timbre', 'Timbre', 56, 232, 22, pct)}
        {pot('morph', 'Morph', 200, 232, 22, pct)}
        <PanelLabel x={56} y={272} text="Timbre" />
        <PanelLabel x={200} y={272} text="Morph" />

        {pot('timbreAmount', 'Timbre Amount', 64, 310, 9, plaitsAmountLabel, 'trimmer')}
        {pot('fmAmount', 'FM Amount', 128, 310, 9, plaitsAmountLabel, 'trimmer')}
        {pot('morphAmount', 'Morph Amount', 192, 310, 9, plaitsAmountLabel, 'trimmer')}
        <PanelLabel x={64} y={334} text="Timbre" size={7} />
        <PanelLabel x={128} y={334} text={'Frequency\nModulation'} size={7} />
        <PanelLabel x={192} y={334} text="Morph" size={7} />

        {CV_JACKS.map(({ key, label }, i) => {
          const src = source(key);
          return (
            <React.Fragment key={key}>
              <PanelLabel x={JACK_X[i]} y={372} text={label} size={7} />
              <Jack cx={JACK_X[i]} cy={392} label={`${label} Jack`} patched={src > 0} cableColor={CABLE[src]}
                detail={`${PLAITS_SOURCE_NAMES[src]} (click for the next source)`}
                onClick={() => onChange(key, (src + 1) % PLAITS_SOURCE_NAMES.length)} />
            </React.Fragment>
          );
        })}

        <rect x={154} y={430} width={92} height={52} rx={4} fill={PANEL_INK} />
        <PanelLabel x={JACK_X[0]} y={442} text="Trigger" size={7} />
        <PanelLabel x={JACK_X[1]} y={442} text="Level" size={7} />
        <PanelLabel x={JACK_X[2]} y={442} text="V/Oct" size={7} />
        <PanelLabel x={JACK_X[3]} y={442} text="Out" size={7} inverse />
        <PanelLabel x={JACK_X[4]} y={442} text="Aux" size={7} inverse />
        {gate('triggerPatched', 'Trigger', JACK_X[0], 'Each note strikes the engine', 'Unpatched: the engine drones, no internal envelope')}
        {gate('levelPatched', 'Level', JACK_X[1], 'Note velocity and gate open the low pass gate', 'Unpatched: the internal envelope opens the low pass gate')}
        <Jack cx={JACK_X[2]} cy={462} label="Volt per Octave Jack" patched cableColor={NOTE_CABLE} detail="The played note" />
        <Jack cx={JACK_X[3]} cy={462} label="Out Jack" patched={config.auxMix < 1} cableColor="#e8e6e0" detail={`Main output, ${pct(1 - config.auxMix)} of the mix`} />
        <Jack cx={JACK_X[4]} cy={462} label="Aux Jack" patched={config.auxMix > 0} cableColor="#e8e6e0" detail={`Auxiliary output, ${pct(config.auxMix)} of the mix`} />
      </ModulePanel>

      <div className="flex flex-col gap-2 w-64 shrink-0 p-2 bg-dark-bgSecondary border border-dark-border rounded">
        <span className="text-[10px] text-text-secondary">Model</span>
        <CustomSelect value={String(engine)} onChange={(v) => onChange('engine', Number(v))} options={ENGINE_OPTIONS} className={SELECT} title="Synthesis model" />
        <div className="text-[9px] text-text-muted leading-tight">
          Harmonics: {harmonicsLabel}<br />Timbre: {timbreLabel}<br />Morph: {morphLabel}
        </div>
        {engine === PLAITS_SPEECH_ENGINE && onSpeechText && (
          <PlaitsSpeechTextInput value={config.speechText ?? ''} onCommit={onSpeechText} />
        )}

        <span className="text-[10px] text-text-secondary border-t border-dark-border pt-2">Hidden Settings</span>
        <span className="text-[9px] text-text-muted leading-tight">On the module: hold a button and turn Harmonics, Timbre or Morph.</span>
        <CustomSelect value={String(Math.round(config.octave))} onChange={(v) => onChange('octave', Number(v))} options={OCTAVE_OPTIONS} className={SELECT} title="Frequency Range" />
        <div className="flex gap-3">
          {setting('lpgColour', 'Gate Colour', pct, 'Low pass gate response: amplifier to filter')}
          {setting('decay', 'Decay', pct, 'Internal envelope and low pass gate decay')}
        </div>

        <span className="text-[10px] text-text-secondary border-t border-dark-border pt-2">Jack Sources</span>
        <div className="flex flex-col gap-0.5">
          {PLAITS_SOURCE_NAMES.slice(1).map((name, i) => (
            <span key={name} className="flex items-center gap-1.5 text-[9px] text-text-muted">
              <span className="w-2 h-2 rounded-full" style={{ background: CABLE[i + 1] }} />{name}
            </span>
          ))}
        </div>
        <span className="text-[9px] text-text-muted leading-tight">
          Click a jack to step its source. With Trigger patched, an unpatched Timbre, FM or Morph jack puts its attenuverter on the internal envelope.
        </span>
        <div className="flex gap-3">
          {setting('lfoRate', 'Oscillator Rate', plaitsLfoRateLabel, 'Low frequency oscillator rate')}
          {setting('modulationDepth', 'Depth', pct, 'Level of every jack source (modulation wheel)')}
        </div>

        <span className="text-[10px] text-text-secondary border-t border-dark-border pt-2">Output</span>
        <div className="flex gap-3">
          {setting('auxMix', 'Aux Mix', pct, 'Blend of the OUT and AUX outputs')}
          {setting('release', 'Release', pct)}
          {setting('volume', 'Volume', pct)}
        </div>
      </div>
    </div>
  );
};

export const PlaitsHardwareUI: React.FC<{ instrumentId?: number }> = ({ instrumentId }) => {
  const stored = useInstrumentStore(s => s.instruments.find(i => i.id === instrumentId)?.plaits);
  const updateInstrument = useInstrumentStore(s => s.updateInstrument);
  const config: PlaitsConfig = { ...DEFAULT_PLAITS, ...stored };
  const configRef = useRef(config);
  useEffect(() => { configRef.current = config; });

  const onChange = (key: PlaitsParamKey, value: number) => {
    if (instrumentId !== undefined) updateInstrument(instrumentId, { plaits: { ...configRef.current, [key]: value } });
  };

  const onSpeechText = (speechText: string) => {
    if (instrumentId !== undefined) updateInstrument(instrumentId, { plaits: { ...configRef.current, speechText } });
  };

  return <PlaitsFaceplate config={config} onChange={onChange} onSpeechText={onSpeechText} />;
};

export default PlaitsHardwareUI;

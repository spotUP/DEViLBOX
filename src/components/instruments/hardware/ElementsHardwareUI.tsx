/**
 * ElementsHardwareUI.tsx - Mutable Instruments Elements faceplate (design: Emilie Gillet, MIT), drawn as the
 * 34 HP module: exciter section on the left (Contour, Bow, Blow, Strike, Flow, Mallet and the three timbre
 * pots), Coarse / Fine / FM and the resonator section on the right (Geometry, Brightness, Damping, Position,
 * Space), the row of ten attenuverters over their CV jacks, the bottom jack row and the PLAY button with its
 * LEDs. Clicking a CV jack steps what is patched into it; PLAY held gates a note.
 * What the module hides behind a held PLAY (resonator model, Ominous Voice) is on the panel's model lights and
 * in the side panel. Edits the same instrument.elements config as ElementsControls.
 * Inventory: thoughts/shared/research/elements-parameter-audit-2026-12-17.md.
 */
import React, { useEffect, useRef, useState } from 'react';
import * as Tone from 'tone';
import { useInstrumentStore } from '@stores/useInstrumentStore';
import {
  DEFAULT_ELEMENTS, ELEMENTS_MODEL_NAMES, ELEMENTS_SOURCE_NAMES, elementsAmountLabel, elementsCoarseLabel,
  elementsFineLabel, elementsLfoRateLabel, type ElementsConfig, type ElementsLeds, type ElementsParamKey,
} from '@/engine/elements/ElementsSynth';
import { getToneEngine } from '../../../engine/ToneEngine';
import { Knob } from '@components/controls/Knob';
import { Toggle } from '@components/controls/Toggle';
import { Button } from '@components/ui/Button';
import { EurorackKnob } from './eurorack/EurorackKnob';
import { Jack, Led, ModulePanel, PanelLabel, PushButton, PANEL_INK } from './eurorack/ModulePanel';

const pct = (v: number) => `${Math.round(v * 100)}%`;
const fmAmountLabel = (v: number) => elementsAmountLabel(v, 4);

const PANEL_W = 725; // 34 HP at the scale of the 12 HP Plaits panel
const PANEL_H = 540;
/** Cable colour per jack source (decorative, like channel colours). */
const CABLE = ['#8a8c92', '#d9a441', '#4a90c9', '#b05fc0'] as const;
const NOTE_CABLE = '#c94a4a';
const OUT_CABLE = '#e8e6e0';
const LED_GREEN = '#5fd07a';
const LED_RED = '#e0574f';
const PLAY_NOTE = 'C3';

type Fmt = (v: number) => string;
/** key, label, x, y, radius, value text */
type Pot = readonly [ElementsParamKey, string, number, number, number, Fmt];
const POTS: readonly Pot[] = [
  ['contour', 'Contour', 62, 100, 18, pct],
  ['bow', 'Bow', 140, 100, 24, pct],
  ['blow', 'Blow', 222, 100, 24, pct],
  ['strike', 'Strike', 304, 100, 24, pct],
  ['flow', 'Flow', 222, 188, 18, pct],
  ['mallet', 'Mallet', 304, 188, 18, pct],
  ['bowTimbre', 'Bow Timbre', 140, 268, 18, pct],
  ['blowTimbre', 'Blow Timbre', 222, 268, 18, pct],
  ['strikeTimbre', 'Strike Timbre', 304, 268, 18, pct],
  ['coarse', 'Coarse', 420, 100, 24, elementsCoarseLabel],
  ['fine', 'Fine', 500, 100, 18, elementsFineLabel],
  ['geometry', 'Geometry', 420, 188, 24, pct],
  ['brightness', 'Brightness', 520, 188, 24, pct],
  ['damping', 'Damping', 620, 188, 24, pct],
  ['position', 'Position', 470, 268, 18, pct],
  ['space', 'Space', 570, 268, 18, pct],
];
/** One column per attenuverter and the CV jack under it: amount key, source key, label, x. */
const CV_COLUMNS: readonly (readonly [ElementsParamKey, ElementsParamKey, string, number])[] = [
  ['bowTimbreAmount', 'bowTimbreSource', 'Bow Timbre', 62],
  ['flowAmount', 'flowSource', 'Flow', 126],
  ['blowTimbreAmount', 'blowTimbreSource', 'Blow Timbre', 190],
  ['malletAmount', 'malletSource', 'Mallet', 254],
  ['strikeTimbreAmount', 'strikeTimbreSource', 'Strike Timbre', 318],
  ['geometryAmount', 'geometrySource', 'Geometry', 407],
  ['brightnessAmount', 'brightnessSource', 'Brightness', 471],
  ['dampingAmount', 'dampingSource', 'Damping', 535],
  ['positionAmount', 'positionSource', 'Position', 599],
  ['spaceAmount', 'spaceSource', 'Space', 663],
];
const TRIM_Y = 338;
const CV_Y = 392;
const BOTTOM_Y = 468;

export interface ElementsFaceplateProps {
  config: ElementsConfig;
  onChange: (key: ElementsParamKey, value: number) => void;
  /** PLAY held or released. Absent: the button is drawn but plays nothing. */
  onGate?: (on: boolean) => void;
  /** The module's three lights, from the running voice. */
  leds?: ElementsLeds;
}

/** The panel itself, store-free so tests and the store adapter share it. */
export const ElementsFaceplate: React.FC<ElementsFaceplateProps> = ({ config, onChange, onGate, leds }) => {
  const model = Math.max(0, Math.min(ELEMENTS_MODEL_NAMES.length - 1, Math.round(config.model)));
  const source = (key: ElementsParamKey) => Math.max(0, Math.min(ELEMENTS_SOURCE_NAMES.length - 1, Math.round(config[key])));
  const held = useRef(false);
  const pressed = useRef(false);
  const gate = (on: boolean) => { if (held.current !== on) { held.current = on; onGate?.(on); } };

  const pot = (key: ElementsParamKey, label: string, cx: number, cy: number, radius: number, fmt: Fmt, variant?: 'cap' | 'trimmer') => (
    <EurorackKnob key={key} cx={cx} cy={cy} radius={radius} value={config[key]} onChange={(v) => onChange(key, v)} label={label}
      paramKey={`elements.${key}`} defaultValue={DEFAULT_ELEMENTS[key]} formatValue={fmt} variant={variant} />
  );
  const cvJack = (key: ElementsParamKey, label: string, cx: number, cy: number) => {
    const src = source(key);
    return (
      <Jack key={key} cx={cx} cy={cy} label={`${label} Jack`} patched={src > 0} cableColor={CABLE[src]}
        detail={`${ELEMENTS_SOURCE_NAMES[src]} (click for the next source)`}
        onClick={() => onChange(key, (src + 1) % ELEMENTS_SOURCE_NAMES.length)} />
    );
  };
  const setting = (key: ElementsParamKey, label: string, fmt: Fmt, title?: string) => (
    <Knob value={config[key]} min={0} max={1} onChange={(v) => onChange(key, v)} label={label} size="sm"
      defaultValue={DEFAULT_ELEMENTS[key]} paramKey={`elements.${key}`} formatValue={fmt} title={title} />
  );

  return (
    <div className="elements-panel flex items-start gap-3 p-3 h-full overflow-auto font-mono text-text-primary">
      <ModulePanel width={PANEL_W} height={PANEL_H} title="Elements" credit="Modal synthesizer - design Emilie Gillet, Mutable Instruments (MIT)">
        <PanelLabel x={190} y={52} text="Exciter" size={9} />
        <PanelLabel x={520} y={52} text="Resonator" size={9} />
        <line x1={362} y1={62} x2={362} y2={430} stroke={PANEL_INK} strokeWidth={0.6} opacity={0.5} />

        {POTS.map(([key, label, cx, cy, radius, fmt]) => (
          <React.Fragment key={key}>
            {pot(key, label, cx, cy, radius, fmt)}
            <PanelLabel x={cx} y={cy + radius + 14} text={label} size={radius > 20 ? 8 : 7} />
          </React.Fragment>
        ))}
        {pot('fmAmount', 'FM Amount', 566, 100, 10, fmAmountLabel, 'trimmer')}
        <PanelLabel x={566} y={126} text={'Frequency\nModulation'} size={7} />

        {/* The exciter light sits between the exciter pots, the resonator light among the resonator pots. */}
        <Led cx={62} cy={188} color={leds && leds.exciter > 0.05 ? LED_GREEN : undefined} />
        <PanelLabel x={62} y={206} text="Exciter Level" size={7} />
        <Led cx={670} cy={268} color={leds && leds.resonator > 0.05 ? LED_RED : undefined} />
        <PanelLabel x={670} y={286} text="Resonator Level" size={7} />

        <PushButton cx={660} cy={96} label="Play" detail="Hold to play a note"
          onPress={() => { pressed.current = true; gate(true); }} onRelease={() => gate(false)}
          // Keyboard activation has no press and release: play a short note. The click that ends a pointer press plays nothing more.
          onClick={() => {
            if (pressed.current) { pressed.current = false; return; }
            if (onGate) { onGate(true); window.setTimeout(() => onGate(false), 300); }
          }} />
        <Led cx={660} cy={72} color={leds && leds.gate > 0.5 ? LED_GREEN : undefined} />
        <PanelLabel x={660} y={122} text="Play" />

        <g role="radiogroup" aria-label="Resonator Model">
          {ELEMENTS_MODEL_NAMES.map((name, i) => {
            const pick = () => onChange('model', i);
            return (
              <g key={name} role="radio" tabIndex={0} aria-checked={i === model} aria-label={name}
                onClick={pick} onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); pick(); } }}
                className="focus:outline-none" style={{ cursor: 'pointer' }}>
                <title>{name}</title>
                <rect x={622 + i * 26} y={132} width={24} height={30} fill="transparent" />
                <Led cx={634 + i * 26} cy={142} r={3.5} color={i === model ? LED_GREEN : undefined} />
              </g>
            );
          })}
        </g>
        <PanelLabel x={660} y={158} text="Model" size={7} />

        {CV_COLUMNS.map(([amountKey, sourceKey, label, x]) => (
          <React.Fragment key={amountKey}>
            {pot(amountKey, `${label} Amount`, x, TRIM_Y, 10, elementsAmountLabel, 'trimmer')}
            <PanelLabel x={x} y={TRIM_Y + 24} text={label.replace(' ', '\n')} size={7} />
            {cvJack(sourceKey, label, x, CV_Y + 12)}
          </React.Fragment>
        ))}

        <PanelLabel x={62} y={BOTTOM_Y - 20} text="Volt per Octave" size={7} />
        <Jack cx={62} cy={BOTTOM_Y} label="Volt per Octave Jack" patched cableColor={NOTE_CABLE} detail="Note pitch" />
        <PanelLabel x={126} y={BOTTOM_Y - 20} text={'Frequency\nModulation'} size={7} />
        {cvJack('fmSource', 'FM', 126, BOTTOM_Y)}
        <PanelLabel x={190} y={BOTTOM_Y - 20} text="Gate" size={7} />
        <Jack cx={190} cy={BOTTOM_Y} label="Gate Jack" patched cableColor={NOTE_CABLE} detail="Note on and off" />
        <PanelLabel x={254} y={BOTTOM_Y - 20} text="Strength" size={7} />
        {cvJack('strengthSource', 'Strength', 254, BOTTOM_Y)}
        <PanelLabel x={318} y={BOTTOM_Y - 20} text={'External\nBlow In'} size={7} />
        <Jack cx={318} cy={BOTTOM_Y} label="External Blow Input Jack" patched={false} cableColor={CABLE[0]} detail="External audio into the blow path: no audio input here" />
        <PanelLabel x={407} y={BOTTOM_Y - 20} text={'External\nStrike In'} size={7} />
        <Jack cx={407} cy={BOTTOM_Y} label="External Strike Input Jack" patched={false} cableColor={CABLE[0]} detail="External audio into the resonator: no audio input here" />

        <rect x={569} y={BOTTOM_Y - 32} width={124} height={56} rx={4} fill={PANEL_INK} />
        <PanelLabel x={599} y={BOTTOM_Y - 20} text="Out Left" size={7} inverse />
        <Jack cx={599} cy={BOTTOM_Y} label="Left Output Jack" patched cableColor={OUT_CABLE} detail="Main output" />
        <PanelLabel x={663} y={BOTTOM_Y - 20} text="Out Right" size={7} inverse />
        <Jack cx={663} cy={BOTTOM_Y} label="Right Output Jack" patched cableColor={OUT_CABLE} detail="Auxiliary output (the far side of the stereo field)" />
      </ModulePanel>

      <div className="flex flex-col gap-2 w-64 shrink-0 p-2 bg-dark-bgSecondary border border-dark-border rounded">
        <span className="text-[10px] text-text-secondary">Hidden Settings</span>
        <span className="text-[9px] text-text-muted leading-tight">On the module: hold Play for three seconds, then turn or press.</span>
        <div className="flex items-center gap-2">
          <Button variant="default" size="sm" title="Next resonator model"
            onClick={() => onChange('model', (model + 1) % ELEMENTS_MODEL_NAMES.length)}>Model</Button>
          <span className="text-[10px] text-text-primary">{ELEMENTS_MODEL_NAMES[model]}</span>
        </div>
        <Toggle label="Ominous Voice" value={config.easterEgg >= 0.5} onChange={(on) => onChange('easterEgg', on ? 1 : 0)}
          title="The hidden second voice: two detuned oscillators into a filter" />

        <span className="text-[10px] text-text-secondary border-t border-dark-border pt-2">Jack Sources</span>
        <div className="flex flex-col gap-0.5">
          {ELEMENTS_SOURCE_NAMES.slice(1).map((name, i) => (
            <span key={name} className="flex items-center gap-1.5 text-[9px] text-text-muted">
              <span className="w-2 h-2 rounded-full" style={{ background: CABLE[i + 1] }} />{name}
            </span>
          ))}
        </div>
        <span className="text-[9px] text-text-muted leading-tight">
          Click a jack to step its source. The small knob above a jack sets how far, and which way, it moves the big knob. Strength unpatched plays at full strength.
        </span>
        <div className="flex gap-3">
          {setting('lfoRate', 'Oscillator Rate', elementsLfoRateLabel, 'Low frequency oscillator rate')}
          {setting('modulationDepth', 'Depth', pct, 'Level of every jack source (modulation wheel)')}
        </div>

        <span className="text-[10px] text-text-secondary border-t border-dark-border pt-2">Output</span>
        <div className="flex gap-3">{setting('volume', 'Volume', pct)}</div>
      </div>
    </div>
  );
};

interface LedVoice {
  onLeds: ((leds: ElementsLeds) => void) | null;
}

export const ElementsHardwareUI: React.FC<{ instrumentId?: number }> = ({ instrumentId }) => {
  const stored = useInstrumentStore(s => s.instruments.find(i => i.id === instrumentId)?.elements);
  const updateInstrument = useInstrumentStore(s => s.updateInstrument);
  const config: ElementsConfig = { ...DEFAULT_ELEMENTS, ...stored };
  const configRef = useRef(config);
  useEffect(() => { configRef.current = config; });
  const held = useRef(false);
  const [leds, setLeds] = useState<ElementsLeds | undefined>(undefined);

  // The live voice of this instrument (same key as the keyboard preview voice), when it exists.
  // No engine without an audio context (tests, audio not yet unlocked): then there is no voice.
  const voice = (): LedVoice | undefined => {
    if (instrumentId === undefined) return undefined;
    try {
      return getToneEngine().instruments.get((instrumentId << 16) | 0xFFFF) as unknown as LedVoice | undefined;
    } catch { return undefined; }
  };

  useEffect(() => {
    // The voice is made on first use, so look for it until it is there.
    let bound: LedVoice | undefined;
    const bind = () => {
      const v = voice();
      if (v && v !== bound && 'onLeds' in v) { bound = v; v.onLeds = setLeds; }
    };
    bind();
    const timer = window.setInterval(bind, 1000);
    return () => { window.clearInterval(timer); if (bound) bound.onLeds = null; };
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [instrumentId]);

  const onChange = (key: ElementsParamKey, value: number) => {
    if (instrumentId !== undefined) updateInstrument(instrumentId, { elements: { ...configRef.current, [key]: value } });
  };
  // Through the engine, the same way the instrument list auditions: it makes the voice on first use.
  const onGate = (on: boolean) => {
    const instrument = useInstrumentStore.getState().instruments.find(i => i.id === instrumentId);
    if (!instrument) return;
    const engine = getToneEngine();
    held.current = on;
    if (!on) { engine.triggerNoteRelease(instrument.id, PLAY_NOTE, Tone.now(), instrument); return; }
    void engine.ensureInstrumentReady(instrument).then(() => {
      // A short press can end before the voice is ready: then no note starts, so none can hang.
      if (held.current) engine.triggerNoteAttack(instrument.id, PLAY_NOTE, Tone.now(), 0.8, instrument);
    });
  };

  return <ElementsFaceplate config={config} onChange={onChange} onGate={onGate} leds={leds} />;
};

export default ElementsHardwareUI;

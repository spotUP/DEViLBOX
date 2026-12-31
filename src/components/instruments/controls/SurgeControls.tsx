/**
 * SurgeControls - Custom scene-based tabbed panel for Surge XT
 *
 * 766 parameters organized with a Scene A/B selector + tabs. Each section draws its picture from the stored values
 * (laws in ../curves/surgeCurves.ts, read from the Surge source); a drag in a picture writes the same parameters as
 * the knobs below it. A picture that does not follow from the values alone (oscillator waveform, analog envelope,
 * random and drawn LFO shapes, steps) is rendered by the engine with separate instances, on request, see useEnginePicture.
 * Uses name→id lookup from WASM getParams() metadata.
 * Edits are stored on the instrument, see usePatchKnobs.
 */

import React, { useContext, useEffect, useRef, useState } from 'react';
import { PhoneEditorTabsContext } from '../mobile/phoneEditorTabs';
import { Knob } from '@components/controls/Knob';
import { Toggle } from '@components/controls/Toggle';
import { CustomSelect, type SelectOption, type SelectOptions } from '@components/common/CustomSelect';
import { useInstrumentColors } from '@/hooks/useInstrumentColors';
import type { InstrumentConfig } from '@typedefs/instrument';
import type { VSTBridgeParam } from '@engine/vstbridge/synth-registry';
import { BridgeLoadStatus } from './BridgeLoadStatus';
import { usePatchKnobs } from './usePatchKnobs';
import { CurveCanvas } from '../curves/CurveCanvas';
import { audioSampleRate } from '../curves/wasmSubtractiveModels';
import {
  ENVELOPE_HOLD, ENVELOPE_SPAN, FILTER_DB, FILTER_HZ, LFO_ENVELOPE_SPAN,
  SURGE_EFFECT_TYPES, SURGE_FILTER_CONFIGURATIONS, SURGE_FILTER_TYPES, SURGE_LFO_TYPES, SURGE_OSCILLATOR_TYPES,
  cutoffNote, cutoffOffsetNote, envelopeCorners, envelopePoints, envelopeSeconds, filterResponsePoints,
  fmtDecibel, fmtHertz, fmtPercent, fmtSeconds, levelDecibel, lfoEnvelopePoints, lfoHertz, lfoWavePoints, noteHertz,
  SURGE_LFO_FORMULA, SURGE_LFO_STEP_SEQUENCER, SURGE_STEPS, picturePoints, stepAt, stepPoints,
  SURGE_FILTER_SUBTYPE_COUNTS, surgeBool, surgeInt, surgeIntValue, surgeIsSwitch, surgeOptions, type SurgePoint,
} from '../curves/surgeCurves';
import { surgeStepId } from '@engine/vstbridge/surgePreset';

import { Button } from '../../ui/Button';
type SurgeTab = 'osc' | 'mixer' | 'filter' | 'env' | 'lfo' | 'fx' | 'global' | 'other';
type Scene = 'A' | 'B';

const TABS: { id: SurgeTab; label: string }[] = [
  { id: 'osc', label: 'Oscillators' },
  { id: 'mixer', label: 'Mixer' },
  { id: 'filter', label: 'Filters' },
  { id: 'env', label: 'Envelopes' },
  { id: 'lfo', label: 'LFOs' },
  { id: 'fx', label: 'Effects' },
  { id: 'global', label: 'Global' },
  { id: 'other', label: 'Other' },
];

const MIXER_SOURCES: [prefix: string, title: string][] = [
  ['Osc 1', 'Oscillator 1'], ['Osc 2', 'Oscillator 2'], ['Osc 3', 'Oscillator 3'],
  ['Ring Modulation 1x2', 'Ring Modulation 1 x 2'], ['Ring Modulation 2x3', 'Ring Modulation 2 x 3'], ['Noise', 'Noise'],
];
const MIXER_KNOB = / (Volume|Mute|Solo|Route)$/;
const FILTER_ROUTING = ['Filter Configuration', 'Filter Balance', 'Link Resonance'];
const LFO_LABELS = [1, 2, 3, 4, 5, 6].map((n) => `LFO ${n}`).concat([1, 2, 3, 4, 5, 6].map((n) => `Scene LFO ${n}`));
const EFFECT_GROUPS: [title: string, slots: string[]][] = [
  ['Scene A', ['A1', 'A2', 'A3', 'A4']], ['Scene B', ['B1', 'B2', 'B3', 'B4']],
  ['Send', ['S1', 'S2', 'S3', 'S4']], ['Global', ['G1', 'G2', 'G3', 'G4']],
];

/** Check if a Surge param is covered by the categorized tabs */
function isSurgeParamCategorized(name: string): boolean {
  for (const scene of ['A', 'B']) {
    for (const n of [1, 2, 3]) {
      if (name.startsWith(`${scene} Osc ${n} `)) return true;
    }
    for (const n of [1, 2]) {
      if (name.startsWith(`${scene} Filter ${n} `)) return true;
    }
    if (FILTER_ROUTING.some((routing) => name === `${scene} ${routing}`)) return true;
    if (name.startsWith(`${scene} Amp EG `)) return true;
    if (name.startsWith(`${scene} Filter EG `)) return true;
    if (LFO_LABELS.some((lfo) => name.startsWith(`${scene} ${lfo} `))) return true;
    if (MIXER_SOURCES.some(([source]) => name.startsWith(`${scene} ${source} `))) return true;
  }
  // FX params
  if (name.startsWith('FX ')) return true;
  // Global params shown in Global tab
  const globalNames = new Set([
    'Global Volume', 'Active Scene', 'Scene Mode', 'Split Point',
    'Send FX 1 Return', 'Send FX 2 Return', 'Send FX 3 Return', 'Send FX 4 Return', 'Polyphony Limit',
    'FX Chain Bypass',
  ]);
  if (globalNames.has(name)) return true;
  return false;
}

/** The text of a value in its real unit, for the parameters whose law the panel knows; the others show 0..1. */
function valueText(name: string, filter2IsOffset: boolean): ((v: number) => string) | undefined {
  if (/ (EG|LFO \d) (Attack|Decay|Release|Delay|Hold)$/.test(name)) return (v) => fmtSeconds(envelopeSeconds(v));
  if (/ LFO \d Rate$/.test(name)) return (v) => fmtHertz(lfoHertz(v));
  if (/ Filter 2 Cutoff$/.test(name) && filter2IsOffset) return (v) => `${cutoffOffsetNote(v).toFixed(1)} semitones`;
  if (/ Filter \d Cutoff$/.test(name)) return (v) => fmtHertz(noteHertz(cutoffNote(v)));
  if (/ (Sustain|Resonance|Amplitude)$/.test(name)) return fmtPercent;
  if (/ (Osc \d|Ring Modulation \dx\d|Noise) Volume$/.test(name)) return (v) => fmtDecibel(levelDecibel(v));
  return undefined;
}

const clamp01 = (v: number): number => Math.min(1, Math.max(0, v));
const noMarker = () => 0;
const NOTE = 'text-[10px] text-text-muted mb-2';

// ============================================================================
// Fixed places: where a control or a picture stands follows from the parameter's name, never from a value
// (owner 2026-12-25: "a knob to change type and the panels resize and reflow")
// ============================================================================

/** Cards stand in a grid of equal columns: as many of 320 px as fit, one on a phone. No column balancing. */
const SECTIONS: React.CSSProperties = { gridTemplateColumns: 'repeat(auto-fill, minmax(min(320px, 100%), 1fr))' };
/** Every card lays its controls on four columns of rows this high. */
const ROW_HEIGHT = 88;
/** On a phone a knob with its name and value is 96 px tall: in 88 px rows the value lay on the name of the knob below. */
const PHONE_ROW_HEIGHT = 104;
/** The place of a picture: as high as a Plot (label, canvas, margin), also while it holds a note instead. */
const PICTURE = 'h-[136px] overflow-hidden';
const FIELD = 'min-w-0 flex flex-col justify-center gap-1';
const FIELD_LABEL = 'text-[10px] text-text-secondary truncate';
const CHOICE_ON = 'bg-accent-primary text-text-inverse';
const CHOICE_OFF = 'bg-dark-bgTertiary text-text-secondary hover:bg-dark-bgHover';
const FILTER_FAMILIES: Record<string, string> = { LP: 'Low Pass', HP: 'High Pass', BP: 'Band Pass', N: 'Notch', FX: 'Effect', MULTI: 'Multi' };

type ControlKind = 'select' | 'choice' | 'knob' | 'toggle';
const KIND_ORDER: ControlKind[] = ['select', 'choice', 'knob', 'toggle'];
/** On/off: a switch. Up to four short names: buttons side by side. More or longer names: a list. A range: a knob. */
function controlKind(name: string): ControlKind {
  if (surgeIsSwitch(name)) return 'toggle';
  const options = surgeOptions(name);
  if (!options) return 'knob';
  return options.length <= 4 && options.join('').length <= 36 ? 'choice' : 'select';
}
const byKind = (a: VSTBridgeParam, b: VSTBridgeParam): number => KIND_ORDER.indexOf(controlKind(a.name)) - KIND_ORDER.indexOf(controlKind(b.name));

/** List options with the engine step as value; filter types under their family, as the Surge menu groups them. */
function selectOptions(names: string[], byFamily: boolean): SelectOptions {
  const families = new Map<string, SelectOption[]>();
  const options: SelectOptions = [];
  names.forEach((label, i) => {
    const option = { value: String(i), label };
    const family = byFamily ? FILTER_FAMILIES[label.split(' ')[0]] : undefined;
    if (!family) { options.push(option); return; }
    let members = families.get(family);
    if (!members) { members = []; families.set(family, members); options.push({ label: family, options: members }); }
    members.push(option);
  });
  return options;
}

// ============================================================================
// A picture with drag points
// ============================================================================

/** A point to drag; x and y are fractions of the plot (y upward), and so are the arguments of onDrag. */
interface PlotHandle { id: string; title: string; x: number; y: number; onDrag: (x: number, y: number) => void }

interface PlotProps {
  label: string;
  points: ReadonlyArray<SurgePoint>;
  xDomain: readonly [number, number];
  yDomain: readonly [number, number];
  xScale?: 'linear' | 'log';
  fill?: boolean;
  readout: string;
  accent: string;
  handles?: PlotHandle[];
  /** Called while the pointer is down on the plot, with fractions of the plot (y upward). */
  onPaint?: (x: number, y: number) => void;
  /** Height of the plot in px; PLOT_HEIGHT when left out. */
  height?: number;
}

const PLOT_HEIGHT = 96;
/** The oscillator waveform on a phone: lower, so that knobs are seen on opening. */
const PHONE_WAVE_HEIGHT = 48;
const PLOT_PAD = 4; // CurveCanvas keeps 4 px free on every side of the plot

const Plot: React.FC<PlotProps> = ({ label, points, xDomain, yDomain, xScale, fill, readout, accent, handles, onPaint, height = PLOT_HEIGHT }) => {
  const paint = (e: React.PointerEvent<HTMLDivElement>) => {
    const box = e.currentTarget.getBoundingClientRect();
    if (!onPaint || box.width <= 0 || box.height <= 0) return;
    onPaint(clamp01((e.clientX - box.left) / box.width), 1 - clamp01((e.clientY - box.top) / box.height));
  };
  const boxRef = useRef<HTMLDivElement>(null);
  const dragging = useRef<string | null>(null);
  const along = (fraction: number) => `${clamp01(fraction) * 100}%`;
  return (
    <div className="relative mb-2" data-surge-plot={label}>
      <CurveCanvas
        curve={{ label, height, xScale, xDomain, yDomain, series: () => [] }}
        series={[{ points, fill }]}
        accent={accent}
        readout={readout}
        get={noMarker}
        plainLabel
      />
      {/* The canvas is the bottom PLOT_HEIGHT px of CurveCanvas (its label stands above); this box is its plot area. */}
      <div
        ref={boxRef}
        className={`absolute ${onPaint ? 'cursor-crosshair touch-none' : ''}`}
        style={{ left: PLOT_PAD, right: PLOT_PAD, bottom: PLOT_PAD, height: height - 2 * PLOT_PAD }}
        onPointerDown={onPaint && ((e) => { e.currentTarget.setPointerCapture?.(e.pointerId); paint(e); })}
        onPointerMove={onPaint && ((e) => { if (e.buttons & 1) paint(e); })}
      >
        {handles?.map((handle) => (
          <div
            key={handle.id}
            data-surge-handle={handle.id}
            title={handle.title}
            className="absolute w-3 h-3 -ml-1.5 -mt-1.5 rounded-full bg-accent-primary border border-dark-bg cursor-grab touch-none"
            style={{ left: along(handle.x), top: along(1 - handle.y) }}
            onPointerDown={(e) => {
              dragging.current = handle.id;
              if (e.pointerId !== undefined) e.currentTarget.setPointerCapture?.(e.pointerId);
            }}
            onPointerMove={(e) => {
              const box = boxRef.current?.getBoundingClientRect();
              if (dragging.current !== handle.id || !box || box.width <= 0 || box.height <= 0) return;
              handle.onDrag(clamp01((e.clientX - box.left) / box.width), 1 - clamp01((e.clientY - box.top) / box.height));
            }}
            onPointerUp={() => { dragging.current = null; }}
            onPointerCancel={() => { dragging.current = null; }}
          />
        ))}
      </div>
    </div>
  );
};

// ============================================================================
// Pictures from the engine
// ============================================================================

type AskPicture = (what: string, scene: number, index: number, count?: number) => Promise<Float32Array | null>;
/** About 15 pictures a second during a drag. */
const PICTURE_INTERVAL_MS = 66;
const PICTURE_VALUES = 256;
const sceneIndex = (scene: Scene): number => (scene === 'A' ? 0 : 1);

/**
 * A picture the engine renders with its own code. Asked again when `watch` changes (the values it depends on), never
 * per frame, and at most once per PICTURE_INTERVAL_MS. Null until the answer is there, and while `watch` is null.
 */
function useEnginePicture(ask: AskPicture, what: string, scene: number, index: number, count: number, watch: string | null): Float32Array | null {
  const subject = `${what}:${scene}:${index}`;
  const [shown, setShown] = useState<{ subject: string; values: Float32Array | null } | null>(null);
  const latest = useRef({ ask, what, scene, index, count, subject });
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const alive = useRef(true);
  useEffect(() => { latest.current = { ask, what, scene, index, count, subject }; });
  useEffect(() => {
    alive.current = true;
    return () => { alive.current = false; clearTimeout(timer.current); timer.current = undefined; };
  }, []);
  useEffect(() => {
    if (watch === null || timer.current !== undefined) return;
    // The wait also lets the edit reach the engine first; a change during it is in the answer
    timer.current = setTimeout(() => {
      timer.current = undefined;
      const asked = latest.current;
      void asked.ask(asked.what, asked.scene, asked.index, asked.count).then((values) => {
        if (alive.current) setShown({ subject: asked.subject, values });
      });
    }, PICTURE_INTERVAL_MS);
  }, [subject, watch]);
  return watch !== null && shown?.subject === subject ? shown.values : null;
}

const SurgeOscillatorPicture: React.FC<{ kit: Kit; oscillator: number; watch: string }> = ({ kit, oscillator, watch }) => {
  const wave = useEnginePicture(kit.picture, 'oscillator', sceneIndex(kit.scene), oscillator - 1, PICTURE_VALUES, watch);
  if (!wave) return <p className={NOTE}>Waiting for the waveform from the engine.</p>;
  if (wave.length === 0) return <p className={NOTE}>No waveform picture: Surge draws none for this oscillator type.</p>;
  return (
    <Plot
      label="Waveform"
      height={kit.phone ? PHONE_WAVE_HEIGHT : undefined}
      points={picturePoints(wave)}
      xDomain={[0, 1]}
      yDomain={[-1, 1]}
      readout=""
      accent={kit.accent}
    />
  );
};

// ============================================================================
// What every tab gets from the panel
// ============================================================================

interface KnobExtra { bipolar?: boolean; size?: 'sm' | 'md'; fmt?: (v: number) => string }

interface Kit {
  scene: Scene;
  allParams: VSTBridgeParam[];
  accent: string;
  /** The stored value of a named parameter (0..1); undefined when the engine has no such parameter. */
  value: (name: string) => number | undefined;
  set: (name: string, value: number) => void;
  picture: AskPicture;
  /** The stored edit of an engine id that is no knob (a step), and the way to store one. */
  storedValue: (id: number) => number | undefined;
  setId: (id: number, value: number) => void;
  /** The values of these parameters as one string: a picture is asked again when it changes. */
  watch: (params: VSTBridgeParam[]) => string;
  /** The control of a parameter in its grid cell: a knob for a range, a list, buttons or a switch where Surge names the values. */
  knob: (param: VSTBridgeParam, label: string, extra?: KnobExtra) => React.ReactNode;
  named: (name: string, label: string, extra?: KnobExtra) => React.ReactNode;
  /** Controls for a list of parameters, labelled with the name after `prefix`: lists first, then knobs, then switches. */
  knobs: (params: VSTBridgeParam[], prefix: string) => React.ReactNode;
  /** The controls of a card: four columns, at least `rows` rows of fixed height; free places stay empty. */
  grid: (rows: number, body: React.ReactNode) => React.ReactNode;
  section: (key: string, title: string, body: React.ReactNode, wide?: boolean) => React.ReactNode;
  /** The editor is shown on a phone. */
  phone: boolean;
}

interface SurgeControlsProps {
  instrument: InstrumentConfig;
  onChange: (updates: Partial<InstrumentConfig>) => void;
}

export const SurgeControls: React.FC<SurgeControlsProps> = ({
  instrument,
  onChange,
}) => {
  const [activeTab, setActiveTab] = useState<SurgeTab>('osc');
  const phone = useContext(PhoneEditorTabsContext) !== null;
  const rowHeight = phone ? PHONE_ROW_HEIGHT : ROW_HEIGHT;
  const [activeScene, setActiveScene] = useState<Scene>('A');
  const { synthReady, load, allParams, paramByName, paramValues, setParam, patchValuesKnown, picture, storedValue } = usePatchKnobs(instrument, onChange);

  const { accent: accentColor, knob: knobColor, panelBg, panelStyle } = useInstrumentColors('#ff8c00');

  if (!synthReady) return <BridgeLoadStatus name="Surge XT" load={load} />;

  const value = (name: string): number | undefined => {
    const p = paramByName.get(name);
    return p ? paramValues.get(p.id) ?? p.defaultValue : undefined;
  };
  const knob = (p: VSTBridgeParam, label: string, extra?: KnobExtra): React.ReactNode => {
    const current = paramValues.get(p.id) ?? p.defaultValue;
    const kind = controlKind(p.name);
    const names = surgeOptions(p.name);
    if (kind === 'toggle') {
      return (
        <div key={p.id} data-surge-cell={kind} data-surge-param={p.name} className="min-w-0 flex justify-center">
          <Toggle label={label} value={surgeBool(current)} onChange={(on) => setParam(p.id, on ? 1 : 0)} size="sm" />
        </div>
      );
    }
    if (names) {
      const top = names.length - 1;
      const index = surgeInt(current, top);
      const pick = (i: number) => setParam(p.id, surgeIntValue(i, top));
      if (kind === 'choice') {
        return (
          <div key={p.id} data-surge-cell={kind} data-surge-param={p.name} className={`${names.length === 2 ? 'col-span-2' : 'col-span-4'} ${FIELD}`}>
            <span className={FIELD_LABEL}>{label}</span>
            <div role="group" aria-label={label} className="grid gap-1" style={{ gridTemplateColumns: `repeat(${names.length}, minmax(0, 1fr))` }}>
              {names.map((name, i) => (
                <Button variant="default" size="sm" key={name} aria-pressed={index === i} title={name} onClick={() => pick(i)}
                  className={`min-w-0 overflow-hidden px-1 py-1 text-[11px] font-normal rounded ${index === i ? CHOICE_ON : CHOICE_OFF}`}
                >
                  <span className="min-w-0 truncate">{name}</span>
                </Button>
              ))}
            </div>
          </div>
        );
      }
      // A filter type has its own number of subtypes: the list gets shorter or longer, its place and width stay.
      const subtypes = / Filter \d Subtype$/.test(p.name)
        ? SURGE_FILTER_SUBTYPE_COUNTS[surgeInt(value(p.name.replace(/Subtype$/, 'Type')) ?? 0, SURGE_FILTER_TYPES.length - 1)]
        : null;
      const shown = subtypes === null ? names : subtypes === 0 && index === 0 ? ['None'] : names.slice(0, Math.max(subtypes, index + 1));
      return (
        <div key={p.id} data-surge-cell={kind} data-surge-param={p.name} className={`col-span-2 ${FIELD}`}>
          <span className={FIELD_LABEL}>{label}</span>
          <CustomSelect
            value={String(index)}
            onChange={(picked) => pick(Number(picked))}
            options={selectOptions(shown, / Filter \d Type$/.test(p.name))}
            title={label}
            className="w-full h-6 text-left bg-dark-bgTertiary border border-dark-borderLight rounded text-text-primary text-[11px]"
          />
        </div>
      );
    }
    return (
      <div key={p.id} data-surge-cell={kind} data-surge-param={p.name} className="min-w-0 flex justify-center">
        <Knob
          label={label}
          value={current}
          min={p.min}
          max={p.max}
          defaultValue={p.defaultValue}
          onChange={(v) => setParam(p.id, v)}
          size={extra?.size}
          color={knobColor}
          bipolar={extra?.bipolar}
          formatValue={extra?.fmt ?? valueText(p.name, surgeBool(value(`${p.name.charAt(0)} Filter 2 Offset Mode`) ?? 0))}
        />
      </div>
    );
  };
  const kit: Kit = {
    scene: activeScene,
    allParams,
    accent: accentColor,
    value,
    set: (name, v) => { const p = paramByName.get(name); if (p) setParam(p.id, clamp01(v)); },
    phone,
    picture,
    storedValue,
    setId: (id, v) => setParam(id, clamp01(v)),
    watch: (params) => `${patchValuesKnown}:${params.map((p) => paramValues.get(p.id) ?? p.defaultValue).join(',')}`,
    knob,
    named: (name, label, extra) => {
      const p = paramByName.get(name);
      return p ? knob(p, label, { size: 'sm', ...extra }) : null;
    },
    knobs: (params, prefix) => [...params].sort(byKind).map((p) => {
      const shortName = p.name.replace(`${prefix} `, '');
      return knob(p, shortName.length > 10 ? shortName.substring(0, 10) : shortName);
    }),
    grid: (rows, body) => (
      <div data-surge-controls className="grid grid-cols-4 grid-flow-row-dense gap-x-2 items-center"
        style={{ gridTemplateRows: `repeat(${rows}, ${rowHeight}px)`, gridAutoRows: rowHeight }}
      >
        {body}
      </div>
    ),
    section: (key, title, body, wide) => (
      <div key={key} data-surge-card={key} className={`min-w-0 p-2 rounded-lg border ${wide ? 'col-span-full ' : ''}${panelBg}`} style={panelStyle}>
        <h3 className="text-[11px] font-medium mb-2 truncate" style={{ color: accentColor }}>{title}</h3>
        {body}
      </div>
    ),
  };
  const sceneParams = (pattern: string): VSTBridgeParam[] => allParams.filter((p) => p.name.startsWith(`${activeScene} ${pattern} `));

  const tabBarBg = 'bg-dark-bg';

  return (
    <div className="flex flex-col gap-0 overflow-y-auto">
      {/* Scene selector + Tab bar: full width on top, never a column of its own */}
      <div data-surge-bar className={`flex items-center gap-3 ${phone ? 'px-2 pt-1' : 'px-4 py-2 border-b border-dark-border'} ${tabBarBg}`}>
        {/* Scene buttons */}
        <div className="flex gap-1">
          {(['A', 'B'] as Scene[]).map(scene => (
            <Button variant="default" size="sm" aria-pressed={activeScene === scene} data-ui="button"
              key={scene}
              onClick={() => setActiveScene(scene)}
              className={`px-3 py-1.5 text-xs rounded transition-all ${
                activeScene === scene
                  ? 'bg-accent-primary text-text-inverse'
                  : 'bg-dark-bgTertiary text-text-secondary hover:bg-dark-bgHover'
              }`}
            >
              Scene {scene}
            </Button>
          ))}
        </div>

        {/* On a phone the tabs are the section strip above: nothing stands right of the scenes */}
        {!phone && <div className="w-px h-6 bg-dark-bgHover" />}

        {/* Tab buttons */}
        <div className="flex gap-1 flex-wrap">
          {TABS.map(tab => (
            <Button variant="default" size="sm" role="tab" aria-selected={activeTab === tab.id}
              key={tab.id}
              onClick={() => setActiveTab(tab.id)}
              className={`px-3 py-1.5 text-xs rounded transition-all ${
                activeTab === tab.id
                  ? 'bg-accent-primary text-text-inverse'
                  : 'bg-dark-bgTertiary text-text-secondary hover:bg-dark-bgHover'
              }`}
            >
              {tab.label}
            </Button>
          ))}
        </div>
      </div>

      {/* Tab content */}
      <div className={`${phone ? 'p-2' : 'p-4'} grid gap-3`} style={SECTIONS} data-surge-sections>
        {/* Always there on a desk, so the cards do not jump when the values arrive. On a phone it is an empty row
            above the first card, so it stands only while it has something to say. */}
        {(!phone || !patchValuesKnown) && (
          <p role="status" className="col-span-full min-h-4 text-xs text-text-secondary">
            {!patchValuesKnown && 'The values of this patch are not read yet. The knobs show the start patch.'}
          </p>
        )}
        {activeTab === 'osc' && (
          <>
            {[1, 2, 3].map(n => {
              const oscParams = sceneParams(`Osc ${n}`).filter((p) => !MIXER_KNOB.test(p.name));
              if (oscParams.length === 0) return null;
              const type = SURGE_OSCILLATOR_TYPES[surgeInt(value(`${activeScene} Osc ${n} Type`) ?? 0, SURGE_OSCILLATOR_TYPES.length - 1)];
              return kit.section(String(n), `${activeScene} - Oscillator ${n}: ${type}`, (
                <>
                  <div data-surge-picture className={phone ? 'h-[68px] overflow-hidden' : PICTURE}>
                    <SurgeOscillatorPicture kit={kit} oscillator={n} watch={kit.watch(oscParams)} />
                  </div>
                  {kit.grid(4, (
                    <>
                      {kit.named(`${activeScene} Osc ${n} Type`, 'Type')}
                      {kit.named(`${activeScene} Osc ${n} Pitch`, 'Pitch', { bipolar: true, size: 'md' })}
                      {kit.knobs(oscParams.filter(p => !p.name.includes('Pitch') && p.name !== `${activeScene} Osc ${n} Type`), `${activeScene} Osc ${n}`)}
                    </>
                  ))}
                </>
              ));
            })}
          </>
        )}

        {activeTab === 'mixer' && MIXER_SOURCES.map(([source, title]) => {
          const prefix = `${activeScene} ${source}`;
          const params = sceneParams(source).filter((p) => !source.startsWith('Osc') || MIXER_KNOB.test(p.name));
          if (params.length === 0) return null;
          const level = value(`${prefix} Volume`) ?? 0;
          const muted = surgeBool(value(`${prefix} Mute`) ?? 0);
          return kit.section(source, `${activeScene} - ${title}`, (
            <>
              <div className="flex items-center gap-2 mb-2">
                <div className="flex-1 h-2 rounded bg-dark-bgTertiary">
                  <div data-surge-level={source} className={`h-2 rounded ${muted ? 'bg-dark-bgActive' : 'bg-accent-primary'}`} style={{ width: `${clamp01(level) * 100}%` }} />
                </div>
                <span className="w-16 text-right text-[10px] font-mono text-text-secondary">{muted ? 'Muted' : fmtDecibel(levelDecibel(level))}</span>
              </div>
              {kit.grid(2, kit.knobs(params, prefix))}
            </>
          ));
        })}

        {activeTab === 'filter' && (
          <>
            {[1, 2].map(n => <SurgeFilterSection key={n} n={n} kit={kit} params={sceneParams(`Filter ${n}`)} />)}
            {FILTER_ROUTING.some((name) => paramByName.has(`${activeScene} ${name}`)) && kit.section('routing', `${activeScene} - Filter routing: ${
              SURGE_FILTER_CONFIGURATIONS[surgeInt(value(`${activeScene} Filter Configuration`) ?? 0, SURGE_FILTER_CONFIGURATIONS.length - 1)]}`, (
              kit.grid(1, (
                <>
                  {kit.named(`${activeScene} Filter Configuration`, 'Routing')}
                  {kit.named(`${activeScene} Filter Balance`, 'Balance', { bipolar: true })}
                  {kit.named(`${activeScene} Link Resonance`, 'Link Resonance')}
                </>
              ))
            ))}
          </>
        )}

        {activeTab === 'env' && ['Amp EG', 'Filter EG'].map((egName) => <SurgeEnvelopeSection key={egName} egName={egName} kit={kit} />)}

        {activeTab === 'lfo' && <SurgeLfoTab kit={kit} />}

        {activeTab === 'fx' && <SurgeFxTab kit={kit} />}

        {activeTab === 'global' && kit.section('global', 'Global', (
          kit.grid(4, (
            <>
              {kit.named('Scene Mode', 'Scene Mode')}
              {kit.named('Active Scene', 'Active Scene')}
              {kit.named('Global Volume', 'Volume', { size: 'md' })}
              {kit.named('Split Point', 'Split')}
              {[1, 2, 3, 4].map((n) => kit.named(`Send FX ${n} Return`, `Return ${n}`))}
              {kit.named('Polyphony Limit', 'Polyphony')}
              {kit.named('FX Chain Bypass', 'Effects')}
            </>
          ))
        ))}

        {activeTab === 'other' && <SurgeOtherTab kit={kit} />}
      </div>
    </div>
  );
};

// ============================================================================
// Filter: response picture, drag = cutoff (across) and resonance (up)
// ============================================================================

const SurgeFilterSection: React.FC<{ n: number; kit: Kit; params: VSTBridgeParam[] }> = ({ n, kit, params }) => {
  if (params.length === 0) return null;
  const { scene, value } = kit;
  const prefix = `${scene} Filter ${n}`;
  const type = surgeInt(value(`${prefix} Type`) ?? 0, SURGE_FILTER_TYPES.length - 1);
  const subtype = surgeInt(value(`${prefix} Subtype`) ?? 0, 15);
  const cutoff = value(`${prefix} Cutoff`);
  // Filter 2 can take its cutoff as an offset from Filter 1 and its resonance from Filter 1 (SurgeVoice.cpp).
  const isOffset = n === 2 && surgeBool(value(`${scene} Filter 2 Offset Mode`) ?? 0);
  const isLinked = n === 2 && surgeBool(value(`${scene} Link Resonance`) ?? 0);
  const baseNote = isOffset ? cutoffNote(value(`${scene} Filter 1 Cutoff`) ?? 0) : 0;
  const resonanceName = isLinked ? `${scene} Filter 1 Resonance` : `${prefix} Resonance`;
  const resonance = value(resonanceName) ?? 0;
  const note = cutoff === undefined ? undefined : isOffset ? baseNote + cutoffOffsetNote(cutoff) : cutoffNote(cutoff);
  const points = note === undefined ? null : filterResponsePoints({ type, subtype, note, resonance }, audioSampleRate());
  const octaves = Math.log(FILTER_HZ[1] / FILTER_HZ[0]);

  return kit.section(String(n), `${scene} - Filter ${n}: ${SURGE_FILTER_TYPES[type]}`, (
    <>
      <div data-surge-picture className={PICTURE}>
      {points && note !== undefined ? (
        <Plot
          label={`Response, subtype ${subtype + 1}`}
          points={points}
          xDomain={FILTER_HZ}
          yDomain={FILTER_DB}
          xScale="log"
          readout={`${fmtHertz(noteHertz(note))}  resonance ${fmtPercent(resonance)}`}
          accent={kit.accent}
          handles={[{
            id: `filter-${n}`,
            title: 'Drag across for cutoff, up for resonance',
            x: Math.log(noteHertz(note) / FILTER_HZ[0]) / octaves,
            y: resonance,
            onDrag: (x, y) => {
              const target = 12 * Math.log2((FILTER_HZ[0] * Math.exp(x * octaves)) / 440);
              kit.set(`${prefix} Cutoff`, isOffset ? (target - baseNote + 96) / 192 : (target + 60) / 130);
              kit.set(resonanceName, y);
            },
          }]}
        />
      ) : (
        <p className={NOTE}>
          {type === 0 ? 'Off: nothing to draw.' : 'No response picture for this filter type or subtype: it does not follow from these values alone.'}
        </p>
      )}
      </div>
      {/* Always one line, so the controls below never move */}
      <p className={`${NOTE} h-4 truncate`}>
        {isOffset ? 'Cutoff is an offset from Filter 1. ' : ''}{isLinked ? 'Resonance follows Filter 1.' : ''}
      </p>
      {kit.grid(3, (
        <>
          {kit.named(`${prefix} Type`, 'Type')}
          {kit.named(`${prefix} Subtype`, 'Subtype')}
          {kit.named(`${prefix} Cutoff`, 'Cutoff', { size: 'md' })}
          {kit.named(`${prefix} Resonance`, 'Resonance', { size: 'md' })}
          {kit.named(`${prefix} FEG Mod Amount`, 'Env Depth', { bipolar: true })}
          {kit.named(`${prefix} Keytrack`, 'Keytrack', { bipolar: true })}
          {kit.knobs(params.filter((p) => !/Cutoff|Resonance|FEG Mod Amount|Keytrack| (Type|Subtype)$/.test(p.name)), prefix)}
        </>
      ))}
    </>
  ));
};

// ============================================================================
// Envelope: digital curve, drag = attack, decay + sustain, release
// ============================================================================

const SurgeEnvelopeSection: React.FC<{ egName: string; kit: Kit }> = ({ egName, kit }) => {
  const { scene, value } = kit;
  const prefix = `${scene} ${egName}`;
  const [attack, decay, sustain, release] = ['Attack', 'Decay', 'Sustain', 'Release'].map((stage) => value(`${prefix} ${stage}`));
  const shape = (stage: string) => surgeInt(value(`${prefix} ${stage} Shape`) ?? 0, 2);
  const isAnalog = surgeBool(value(`${prefix} Envelope Mode`) ?? 0);
  const known = attack !== undefined && decay !== undefined && sustain !== undefined && release !== undefined;
  const envelope = known
    ? { attack, decay, sustain, release, attackShape: shape('Attack'), decayShape: shape('Decay'), releaseShape: shape('Release') }
    : null;
  const corners = envelope && envelopeCorners(envelope);
  const id = egName.toLowerCase().replace(/ /g, '-');
  // Analog mode is a simulated circuit: the engine runs it. First the seconds drawn, then the seconds held, then levels.
  const analog = useEnginePicture(kit.picture, 'envelope', sceneIndex(scene), egName === 'Amp EG' ? 0 : 1, PICTURE_VALUES,
    isAnalog && envelope ? kit.watch(kit.allParams.filter((p) => p.name.startsWith(`${prefix} `))) : null);

  return kit.section(egName, `${scene} - ${egName}`, (
    <>
      <div data-surge-picture className={PICTURE}>
      {envelope && corners && !isAnalog ? (
        <Plot
          label="Level over the stages (each stage as wide as its knob)"
          points={envelopePoints(envelope)}
          xDomain={[0, ENVELOPE_SPAN]}
          yDomain={[0, 1]}
          fill
          readout={`A ${fmtSeconds(envelopeSeconds(envelope.attack))}  D ${fmtSeconds(envelopeSeconds(envelope.decay))}  S ${fmtPercent(envelope.sustain)}  R ${fmtSeconds(envelopeSeconds(envelope.release))}`}
          accent={kit.accent}
          handles={[
            { id: `${id}-attack`, title: 'Drag across for attack', x: corners.attack[0] / ENVELOPE_SPAN, y: 1,
              onDrag: (x) => kit.set(`${prefix} Attack`, x * ENVELOPE_SPAN) },
            { id: `${id}-decay`, title: 'Drag across for decay, up for sustain', x: corners.decay[0] / ENVELOPE_SPAN, y: envelope.sustain,
              onDrag: (x, y) => { kit.set(`${prefix} Decay`, x * ENVELOPE_SPAN - envelope.attack); kit.set(`${prefix} Sustain`, y); } },
            { id: `${id}-release`, title: 'Drag across for release', x: corners.release[0] / ENVELOPE_SPAN, y: 0,
              onDrag: (x) => kit.set(`${prefix} Release`, x * ENVELOPE_SPAN - envelope.attack - envelope.decay - ENVELOPE_HOLD) },
          ]}
        />
      ) : isAnalog && analog && analog.length > 2 ? (
        <Plot
          label="Level over time, analog mode (rendered by the engine)"
          points={picturePoints(analog.subarray(2), analog[0])}
          xDomain={[0, analog[0]]}
          yDomain={[0, 1]}
          fill
          readout={`${fmtSeconds(analog[0])} drawn, key released after ${fmtSeconds(analog[1])}`}
          accent={kit.accent}
        />
      ) : isAnalog ? (
        <p className={NOTE}>Waiting for the analog curve from the engine.</p>
      ) : null}
      </div>
      {kit.grid(5, (
        <>
          {kit.named(`${prefix} Attack`, 'Attack', { size: 'md' })}
          {kit.named(`${prefix} Decay`, 'Decay', { size: 'md' })}
          {kit.named(`${prefix} Sustain`, 'Sustain', { size: 'md' })}
          {kit.named(`${prefix} Release`, 'Release', { size: 'md' })}
          {kit.named(`${prefix} Envelope Mode`, 'Mode')}
          {kit.named(`${prefix} Attack Shape`, 'Attack Shape')}
          {kit.named(`${prefix} Decay Shape`, 'Decay Shape')}
          {kit.named(`${prefix} Release Shape`, 'Release Shape')}
        </>
      ))}
    </>
  ));
};

// ============================================================================
// LFO Tab with sub-selector
// ============================================================================

const SurgeLfoTab: React.FC<{ kit: Kit }> = ({ kit }) => {
  const [activeLfo, setActiveLfo] = useState(1);
  const { scene, value } = kit;

  // Surge has voice LFOs 1-6 and scene LFOs 1-6
  const currentLfoName = LFO_LABELS[activeLfo - 1] || 'LFO 1';
  const prefix = `${scene} ${currentLfoName}`;
  const lfoParams = kit.allParams.filter(p => p.name.startsWith(`${prefix} `));
  const read = (name: string) => value(`${prefix} ${name}`) ?? 0;
  const type = surgeInt(read('Type'), SURGE_LFO_TYPES.length - 1);
  const wave = lfoWavePoints(type, read('Phase'), -1 + 2 * read('Deform'), read('Amplitude'), surgeBool(read('Unipolar')));
  const stages = { delay: read('Delay'), attack: read('Attack'), hold: read('Hold'), decay: read('Decay'), sustain: read('Sustain'), release: read('Release') };
  const time = (v: number) => fmtSeconds(envelopeSeconds(v));
  const lfo = activeLfo - 1;
  const stepIds = Array.from({ length: SURGE_STEPS }, (_, step) => surgeStepId(sceneIndex(scene), lfo, step));
  const storedSteps = stepIds.map((id) => kit.storedValue(id));
  const watch = `${kit.watch(lfoParams)}:${storedSteps.join(',')}`;
  // Random, stepped and drawn shapes: the engine renders them, from key down to after the release. First the seconds drawn.
  const engineWave = useEnginePicture(kit.picture, 'lfo', sceneIndex(scene), lfo, 0, wave || type === SURGE_LFO_FORMULA ? null : watch);
  // The 16 steps, then loop start and loop end
  const engineSteps = useEnginePicture(kit.picture, 'steps', sceneIndex(scene), lfo, 0, type === SURGE_LFO_STEP_SEQUENCER ? watch : null);
  const steps = engineSteps && engineSteps.length >= SURGE_STEPS + 2
    ? stepIds.map((_, step) => { const stored = storedSteps[step]; return stored === undefined ? engineSteps[step] : stored * 2 - 1; })
    : null;

  return (
    <>
      <div className="col-span-full flex gap-1 flex-wrap">
        {LFO_LABELS.map((label, i) => (
          <Button variant="default" size="sm" aria-pressed={activeLfo === i + 1} data-ui="button"
            key={label}
            onClick={() => setActiveLfo(i + 1)}
            className={`px-2 py-1 text-[10px] rounded transition-all ${
              activeLfo === i + 1
                ? 'bg-accent-primary text-text-inverse'
                : 'bg-dark-bgTertiary text-text-secondary hover:bg-dark-bgHover'
            }`}
          >
            {label}
          </Button>
        ))}
      </div>

      {lfoParams.length > 0 && kit.section('lfo', `${scene} - ${currentLfoName}: ${SURGE_LFO_TYPES[type]}`, (
        <>
          <div data-surge-picture className={PICTURE}>
          {wave ? (
            <Plot
              label="One cycle (deform drawn as type 1)"
              points={wave}
              xDomain={[0, 1]}
              yDomain={[-1, 1]}
              readout={`${fmtHertz(lfoHertz(read('Rate')))}  amplitude ${fmtPercent(read('Amplitude'))}`}
              accent={kit.accent}
            />
          ) : type === SURGE_LFO_FORMULA ? (
            <p className={NOTE}>No shape picture for Formula: the engine of this build runs no formula code.</p>
          ) : engineWave && engineWave.length > 2 ? (
            <Plot
              label="From key down to after the release (rendered by the engine)"
              points={picturePoints(engineWave.subarray(1), engineWave[0])}
              xDomain={[0, engineWave[0]]}
              yDomain={[-1, 1]}
              readout={`${fmtSeconds(engineWave[0])} drawn  amplitude ${fmtPercent(read('Amplitude'))}`}
              accent={kit.accent}
            />
          ) : (
            <p className={NOTE}>Waiting for the shape of {SURGE_LFO_TYPES[type]} from the engine.</p>
          )}
          </div>
          <div data-surge-picture className={PICTURE}>
          {steps && engineSteps ? (
            <Plot
              label="Steps (drag across the picture to draw them)"
              points={stepPoints(steps)}
              xDomain={[0, SURGE_STEPS]}
              yDomain={[-1, 1]}
              readout={`Loop from step ${engineSteps[SURGE_STEPS] + 1} to ${engineSteps[SURGE_STEPS + 1] + 1}`}
              accent={kit.accent}
              onPaint={(x, y) => kit.setId(stepIds[stepAt(x)], y)}
            />
          ) : (
            <p className={NOTE}>Steps: drawn here when the type is Step Sequencer.</p>
          )}
          </div>
          <Plot
            label="Envelope (each stage as wide as its knob)"
            points={lfoEnvelopePoints(stages)}
            xDomain={[0, LFO_ENVELOPE_SPAN]}
            yDomain={[0, 1]}
            fill
            readout={`Delay ${time(stages.delay)}  A ${time(stages.attack)}  H ${time(stages.hold)}  D ${time(stages.decay)}  S ${fmtPercent(stages.sustain)}  R ${time(stages.release)}`}
            accent={kit.accent}
          />
          {kit.grid(5, kit.knobs(lfoParams, prefix))}
        </>
      ))}
    </>
  );
};

// ============================================================================
// FX Tab — the chain with the effect names, then the knobs of every slot
// ============================================================================

const SurgeFxTab: React.FC<{ kit: Kit }> = ({ kit }) => {
  const slotParams = (slot: string) => kit.allParams.filter(p => p.name.startsWith(`FX ${slot} `));
  const typeName = (slot: string) => SURGE_EFFECT_TYPES[surgeInt(kit.value(`FX ${slot} FX Type`) ?? 0, SURGE_EFFECT_TYPES.length - 1)];
  const groups = EFFECT_GROUPS.map(([title, slots]) => ({ title, slots: slots.filter((slot) => slotParams(slot).length > 0) }))
    .filter((group) => group.slots.length > 0);
  // On a phone one effect is shown at a time, chosen in the chain: all sixteen were one list of 192 knobs.
  const [chosen, setChosen] = useState<string | null>(null);
  const allSlots = groups.flatMap((group) => group.slots);
  const shownSlot = chosen !== null && allSlots.includes(chosen) ? chosen : allSlots[0];
  const shown = kit.phone ? allSlots.filter((slot) => slot === shownSlot) : allSlots;

  if (groups.length === 0) return <>{kit.section('none', 'Effects', <p className={NOTE}>No effect parameters available.</p>)}</>;

  return (
    <>
      {kit.section('chain', 'Effect chain', groups.map((group) => (
        <div key={group.title} className="grid grid-cols-[3.5rem_repeat(4,minmax(0,1fr))] items-center gap-1 mb-1" data-surge-chain={group.title}>
          <span className="text-[10px] text-text-secondary w-14">{group.title}</span>
          {group.slots.map((slot) => {
            const name = typeName(slot);
            if (kit.phone) {
              return (
                <Button key={slot} variant="default" size="sm" aria-pressed={slot === shownSlot} data-surge-effect-slot={slot}
                  title={`${slot} ${name}`} onClick={() => setChosen(slot)}
                  className={`min-w-0 px-1 text-[10px] font-normal ${slot === shownSlot ? 'bg-accent-primary text-text-inverse' : name === 'Off' ? 'text-text-muted' : 'text-text-primary'}`}
                >
                  <span className="truncate">{slot} {name}</span>
                </Button>
              );
            }
            return (
              <span key={slot} title={`${slot} ${name}`} className={`truncate px-2 py-1 rounded border border-dark-borderLight bg-dark-bgTertiary text-[10px] ${name === 'Off' ? 'text-text-muted' : 'text-text-primary'}`}>
                {slot} {name}
              </span>
            );
          })}
        </div>
      )), true)}
      {shown.map((slot) => kit.section(slot, `Effect ${slot}: ${typeName(slot)}`,
        kit.grid(4, kit.knobs(slotParams(slot), `FX ${slot}`))))}
    </>
  );
};

// ============================================================================
// Other (uncategorized) params tab
// ============================================================================

const SurgeOtherTab: React.FC<{ kit: Kit }> = ({ kit }) => {
  const [chosen, setChosen] = useState<string | null>(null);
  const uncategorized = kit.allParams.filter(p => !isSurgeParamCategorized(p.name));

  if (uncategorized.length === 0) {
    return <>{kit.section('none', 'Other', <p className={NOTE}>All parameters are shown in the other tabs.</p>)}</>;
  }

  // Group by first word(s) in the param name
  const groups = new Map<string, VSTBridgeParam[]>();
  for (const p of uncategorized) {
    const words = p.name.split(' ');
    const prefix = words.length > 2 ? words.slice(0, 2).join(' ') : words[0];
    if (!groups.has(prefix)) groups.set(prefix, []);
    groups.get(prefix)!.push(p);
  }

  const names = [...groups.keys()];
  const shownGroup = chosen !== null && groups.has(chosen) ? chosen : names[0];
  // On a phone one group is shown at a time, chosen in a list (there are 23 of them): all of them were one list of about 4200 px.
  const shown = kit.phone ? names.filter((name) => name === shownGroup) : names;

  return (
    <>
      {kit.phone ? (
        <div data-surge-other-chooser className="col-span-full flex items-center gap-2">
          <span className="text-[10px] text-text-secondary">Group</span>
          <CustomSelect value={shownGroup ?? ''} onChange={setChosen} title="Parameter group"
            options={names.map((name) => ({ value: name, label: name }))} className="flex-1 min-w-0" />
        </div>
      ) : (
        <p className="col-span-full text-xs text-text-muted">
          {uncategorized.length} more parameters, not shown in the other tabs
        </p>
      )}
      {shown.map((prefix) => kit.section(prefix, prefix, kit.grid(1, kit.knobs(groups.get(prefix)!, prefix))))}
    </>
  );
};

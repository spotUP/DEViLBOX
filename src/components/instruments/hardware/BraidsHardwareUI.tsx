/**
 * BraidsHardwareUI.tsx - Mutable Instruments Braids faceplate (design: Emilie Gillet, MIT), drawn as the 16 HP
 * module: the four-character display and the click encoder, Fine / Coarse / FM attenuverter, Timbre / Modulation
 * attenuverter / Color, and the six jacks (Trigger, Volt per Octave, FM, Timbre, Color, Out).
 * The display shows the current model code (WAVE page) or the value of the menu page the encoder click selects;
 * turning the encoder edits that page, as on the module. Clicking FM, Timbre or Color steps what is patched in.
 * Edits the same instrument.braids config as BraidsControls.
 * Inventory: thoughts/shared/research/braids-parameter-audit-2026-12-17.md.
 */
import React, { useEffect, useRef, useState } from 'react';
import * as Tone from 'tone';
import { useInstrumentStore } from '@stores/useInstrumentStore';
import {
  BRAIDS_MODEL_CODES, BRAIDS_MODEL_NAMES, BRAIDS_SETTINGS, BRAIDS_SOURCE_NAMES, DEFAULT_BRAIDS, braidsCoarseLabel,
  braidsFineLabel, braidsSettingLabel, type BraidsConfig,
} from '@/engine/braids/BraidsSynth';
import { getToneEngine } from '../../../engine/ToneEngine';
import { Knob } from '@components/controls/Knob';
import { EurorackKnob } from './eurorack/EurorackKnob';
import { Jack, ModulePanel, PanelLabel, PushButton, PANEL_INK } from './eurorack/ModulePanel';

type Key = keyof BraidsConfig;
type Fmt = (v: number) => string;
const pct: Fmt = (v) => `${Math.round(v * 100)}%`;
const amount: Fmt = (v) => `${Math.round((v - 0.5) * 200)}%`;

const PANEL_W = 341; // 16 HP at the scale of the 34 HP Elements panel
const PANEL_H = 540;
/** Cable colour per jack source (decorative, like channel colours); same order as the Elements panel. */
const CABLE = ['#8a8c92', '#d9a441', '#4a90c9', '#b05fc0'] as const;
const NOTE_CABLE = '#c94a4a';
const OUT_CABLE = '#e8e6e0';
const DISPLAY_INK = '#ff5a3c'; // the module's red LED display
const PLAY_NOTE = 'C3';

/** Settings page codes as the module's menu prints them (settings.h order). */
const PAGE_CODES: Partial<Record<Key, string>> = {
  bits: 'BITS', rate: 'RATE', trigDelay: 'TDLY', pitchRange: 'RANG', octave: 'OCTV', scale: 'QNTZ', root: 'ROOT',
  flatten: 'FLAT', drift: 'DRFT', signature: 'SIGN', adAttack: 'ATTK', adDecay: 'DECY', adFm: 'ADFM',
  adTimbre: 'ADTI', adColor: 'ADCO', adVca: 'ADVC',
};
interface Page { code: string; key: Key; label: string; steps: number; text: (v: number) => string }
const SETTING_PAGES: Page[] = Object.keys(PAGE_CODES).map((k) => {
  const s = BRAIDS_SETTINGS.find((x) => x.key === k)!;
  return { code: PAGE_CODES[s.key]!, key: s.key, label: s.label, steps: s.values.length - 1, text: (v: number) => braidsSettingLabel(s.values, v) };
});
const MODELS = BRAIDS_MODEL_NAMES.length - 1;
// eslint-disable-next-line react-refresh/only-export-components
export const BRAIDS_PAGES: Page[] = [
  { code: 'WAVE', key: 'model', label: 'Model', steps: MODELS, text: (v) => BRAIDS_MODEL_CODES[Math.round(v * MODELS)] ?? '????' },
  { code: 'META', key: 'meta', label: 'Meta Mode', steps: 1, text: (v) => (v >= 0.5 ? 'ON' : 'OFF') },
  ...SETTING_PAGES,
];
/** The page value as 0..1: the model and META are stored as integers, the settings as 0..1. */
const pageValue = (p: Page, c: BraidsConfig) => (p.key === 'model' || p.key === 'meta' ? c[p.key] / p.steps : c[p.key]);

export interface BraidsFaceplateProps {
  config: BraidsConfig;
  onChange: (key: Key, value: number) => void;
  /** Trigger jack pressed or released. Absent: the button is drawn but plays nothing. */
  onGate?: (on: boolean) => void;
}

/** The panel itself, store-free so tests and the store adapter share it. */
export const BraidsFaceplate: React.FC<BraidsFaceplateProps> = ({ config, onChange, onGate }) => {
  const [pageIndex, setPageIndex] = useState(0);
  const page = BRAIDS_PAGES[pageIndex];
  const value = pageValue(page, config);
  const display = page.text(value).toUpperCase().slice(0, 4).padEnd(4, ' ');
  const source = (key: Key) => Math.max(0, Math.min(BRAIDS_SOURCE_NAMES.length - 1, Math.round(config[key])));

  const setPage = (v: number) => {
    const step = Math.round(Math.max(0, Math.min(1, v)) * page.steps);
    onChange(page.key, page.key === 'model' || page.key === 'meta' ? step : step / page.steps);
  };
  const pot = (key: Key, label: string, cx: number, cy: number, radius: number, fmt: Fmt, variant?: 'cap' | 'trimmer') => (
    <React.Fragment key={key}>
      <EurorackKnob cx={cx} cy={cy} radius={radius} value={config[key]} onChange={(v) => onChange(key, v)} label={label}
        paramKey={`braids.${key}`} defaultValue={DEFAULT_BRAIDS[key]} formatValue={fmt} variant={variant} />
      <PanelLabel x={cx} y={cy + radius + 14} text={label} size={radius > 15 ? 8 : 7} />
    </React.Fragment>
  );
  const cvJack = (key: Key, label: string, cx: number, cy: number) => {
    const src = source(key);
    return (
      <Jack cx={cx} cy={cy} label={`${label} Jack`} patched={src > 0} cableColor={CABLE[src]}
        detail={`${BRAIDS_SOURCE_NAMES[src]} (click for the next source)`}
        onClick={() => onChange(key, (src + 1) % BRAIDS_SOURCE_NAMES.length)} />
    );
  };
  const setting = (key: Key, label: string, fmt: Fmt) => (
    <Knob value={config[key]} min={0} max={1} onChange={(v) => onChange(key, v)} label={label} size="sm"
      defaultValue={DEFAULT_BRAIDS[key]} paramKey={`braids.${key}`} formatValue={fmt} />
  );
  const jackY = 470;
  const jackX = [36, 90, 144, 198, 252, 306];

  return (
    <div className="braids-panel flex items-start gap-3 p-3 h-full overflow-auto font-mono text-text-primary">
      <ModulePanel width={PANEL_W} height={PANEL_H} title="Braids" credit="Macro oscillator - design Emilie Gillet, Mutable Instruments (MIT)">
        <g role="img" aria-label={`Display ${page.code}: ${display.trim()}`}>
          <title>{`${page.label}: ${page.text(value)}`}</title>
          <rect x={30} y={62} width={150} height={48} rx={4} fill="#1a0b08" stroke={PANEL_INK} strokeWidth={1} />
          <text x={105} y={98} fontSize={30} textAnchor="middle" fill={DISPLAY_INK} fontFamily="monospace" letterSpacing={4}
            style={{ pointerEvents: 'none', whiteSpace: 'pre' }} data-testid="braids-display">{display}</text>
        </g>
        <PanelLabel x={105} y={126} text={page.code} size={8} />

        <EurorackKnob cx={262} cy={86} radius={20} value={value} onChange={setPage} label={`Encoder (${page.label})`}
          paramKey={`braids.${page.key}`} formatValue={(v) => page.text(v)} steps={page.steps} />
        <PushButton cx={262} cy={136} label="Encoder Click" detail="Next menu page"
          onClick={() => setPageIndex((pageIndex + 1) % BRAIDS_PAGES.length)} />
        <PanelLabel x={262} y={160} text="Page" size={7} />

        {pot('fine', 'Fine', 60, 210, 15, braidsFineLabel)}
        {pot('coarse', 'Coarse', 170, 210, 26, braidsCoarseLabel)}
        {pot('fmAmount', 'FM', 280, 210, 15, amount, 'trimmer')}
        {pot('timbre', 'Timbre', 60, 320, 26, pct)}
        {pot('timbreAmount', 'Modulation', 170, 320, 15, amount, 'trimmer')}
        {pot('color', 'Color', 280, 320, 26, pct)}

        <PanelLabel x={jackX[0]} y={jackY - 22} text="Trig" size={7} />
        <Jack cx={jackX[0]} cy={jackY} label="Trigger Jack" patched cableColor={NOTE_CABLE} detail="Note on (click to strike)"
          onClick={() => { if (onGate) { onGate(true); window.setTimeout(() => onGate(false), 300); } }} />
        <PanelLabel x={jackX[1]} y={jackY - 22} text="V/Oct" size={7} />
        <Jack cx={jackX[1]} cy={jackY} label="Volt per Octave Jack" patched cableColor={NOTE_CABLE} detail="Note pitch" />
        <PanelLabel x={jackX[2]} y={jackY - 22} text="FM" size={7} />
        {cvJack('fmSource', 'FM', jackX[2], jackY)}
        <PanelLabel x={jackX[3]} y={jackY - 22} text="Timbre" size={7} />
        {cvJack('timbreSource', 'Timbre', jackX[3], jackY)}
        <PanelLabel x={jackX[4]} y={jackY - 22} text="Color" size={7} />
        {cvJack('colorSource', 'Color', jackX[4], jackY)}
        <rect x={jackX[5] - 24} y={jackY - 34} width={48} height={58} rx={4} fill={PANEL_INK} />
        <PanelLabel x={jackX[5]} y={jackY - 22} text="Out" size={7} inverse />
        <Jack cx={jackX[5]} cy={jackY} label="Output Jack" patched cableColor={OUT_CABLE} detail="Main output" />
      </ModulePanel>

      <div className="flex flex-col gap-2 w-64 shrink-0 p-2 bg-dark-bgSecondary border border-dark-border rounded">
        <span className="text-[10px] text-text-secondary">Display</span>
        <span className="text-[9px] text-text-muted leading-tight">
          Click the encoder button to step the menu page ({BRAIDS_PAGES.map((p) => p.code).join(' ')}); turn the encoder to edit it.
        </span>
        <span className="text-[10px] text-text-primary">{page.label}: {page.text(value)}</span>

        <span className="text-[10px] text-text-secondary border-t border-dark-border pt-2">Jack Sources</span>
        <div className="flex flex-col gap-0.5">
          {BRAIDS_SOURCE_NAMES.slice(1).map((name, i) => (
            <span key={name} className="flex items-center gap-1.5 text-[9px] text-text-muted">
              <span className="w-2 h-2 rounded-full" style={{ background: CABLE[i + 1] }} />{name}
            </span>
          ))}
        </div>
        <div className="flex gap-3">
          {setting('lfoRate', 'Oscillator Rate', pct)}
          {setting('modulationDepth', 'Depth', pct)}
        </div>

        <span className="text-[10px] text-text-secondary border-t border-dark-border pt-2">Voice</span>
        <div className="flex flex-wrap gap-3">
          {setting('damp', 'Damping or Breath', pct)}
          {setting('volume', 'Volume', pct)}
        </div>
        <div className="flex flex-wrap gap-3">
          {setting('attack', 'Attack', pct)}
          {setting('decay', 'Decay', pct)}
          {setting('sustain', 'Sustain', pct)}
          {setting('release', 'Release', pct)}
        </div>
      </div>
    </div>
  );
};

export const BraidsHardwareUI: React.FC<{ instrumentId?: number }> = ({ instrumentId }) => {
  const stored = useInstrumentStore(s => s.instruments.find(i => i.id === instrumentId)?.braids);
  const updateInstrument = useInstrumentStore(s => s.updateInstrument);
  const config: BraidsConfig = { ...DEFAULT_BRAIDS, ...stored };
  const configRef = useRef(config);
  useEffect(() => { configRef.current = config; });

  const onChange = (key: Key, value: number) => {
    if (instrumentId !== undefined) updateInstrument(instrumentId, { braids: { ...configRef.current, [key]: value } });
  };
  // Through the engine, the same way the instrument list auditions: it makes the voice on first use.
  const onGate = (on: boolean) => {
    const instrument = useInstrumentStore.getState().instruments.find(i => i.id === instrumentId);
    if (!instrument) return;
    const engine = getToneEngine();
    if (!on) { engine.triggerNoteRelease(instrument.id, PLAY_NOTE, Tone.now(), instrument); return; }
    void engine.ensureInstrumentReady(instrument).then(() => {
      engine.triggerNoteAttack(instrument.id, PLAY_NOTE, Tone.now(), 0.8, instrument);
    });
  };

  return <BraidsFaceplate config={config} onChange={onChange} onGate={onGate} />;
};

export default BraidsHardwareUI;

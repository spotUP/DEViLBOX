/**
 * LaceHardwareUI.tsx - Lace (the LOOM-8 modal resonator, charlesvestal/fm1-loom, MPL-2.0) drawn as one front panel.
 * LOOM-8 runs on the FM-1, whose four knobs page through the track parameters; this panel lays every Lace page
 * out at once instead: resonator and exciter on top, filter and filter envelope in the middle, amp envelope,
 * voice and sends below, the PLAY button and the jack row at the bottom. Stepped settings (material, exciter,
 * filter type, voice mode, octave) are click-stepped knobs, as on the FM-1 encoders.
 * Edits the same instrument.lace config as LaceControls.
 * Inventory: thoughts/shared/research/lace-parameter-audit-2026-12-17.md.
 */
import React, { useEffect, useRef } from 'react';
import * as Tone from 'tone';
import { useInstrumentStore } from '@stores/useInstrumentStore';
import {
  DEFAULT_LACE, LACE_EXCITER_NAMES, LACE_FILTER_TYPE_NAMES, LACE_MATERIAL_NAMES, LACE_MODE_NAMES, LACE_OCTAVE_NAMES,
  LACE_STEPPED_MAX, LACE_LFO_TYPE_NAMES, LACE_LFO_TARGET_NAMES, LACE_LFO_CONTROL_NAMES, LACE_LFO_SHAPE_NAMES,
  LACE_WOBBLE_SHAPE_NAMES, LACE_MENV_TARGET_NAMES, LACE_CHAR_TYPE_NAMES, LACE_BEND_NAMES, LACE_LOOP_NAMES, type LaceConfig,
} from '@/engine/lace/LaceSynth';
import { LACE_PRESETS, laceFromUpstream, lacePresetIndex } from '@/engine/lace/lacePresets';
import { getToneEngine } from '../../../engine/ToneEngine';
import { CustomSelect } from '@components/common/CustomSelect';
import { EurorackKnob } from './eurorack/EurorackKnob';
import { Jack, MODULE_PANEL_HOST, ModulePanel, PanelLabel, PushButton, PANEL_INK } from './eurorack/ModulePanel';
import { presetIndexOptions } from '@lib/presets/presetGroups';

type Key = keyof LaceConfig;
const pct = (v: number) => `${Math.round(v * 100)}%`;
const NAMES: Partial<Record<Key, readonly string[]>> = {
  material: LACE_MATERIAL_NAMES, exciter: LACE_EXCITER_NAMES, filterType: LACE_FILTER_TYPE_NAMES,
  mode: LACE_MODE_NAMES, octave: LACE_OCTAVE_NAMES, lfoType: LACE_LFO_TYPE_NAMES, lfoTarget: LACE_LFO_TARGET_NAMES,
  lfoShape: LACE_LFO_SHAPE_NAMES, menv1Target: LACE_MENV_TARGET_NAMES, menv1Loop: LACE_LOOP_NAMES,
  menv2Target: LACE_MENV_TARGET_NAMES, menv2Loop: LACE_LOOP_NAMES, charType: LACE_CHAR_TYPE_NAMES, bendRange: LACE_BEND_NAMES,
};
/** lfoControl names follow the LFO target module, lfoShape names follow the LFO type (wobble has its own set). */
const namesFor = (key: Key, config: LaceConfig): readonly string[] | undefined => {
  if (key === 'lfoControl') return LACE_LFO_CONTROL_NAMES[Math.round(config.lfoTarget) & 3];
  if (key === 'lfoShape' && Math.round(config.lfoType) === 2) return LACE_WOBBLE_SHAPE_NAMES;
  return NAMES[key];
};

const STEP = 92; // knob pitch: room for an 11 px value readout up to ~90 px wide ("Character Amount")
const SECTION_GAP = 26;
const MARGIN = 60;
const FIRST_ROW_Y = 112;
const ROW_PITCH = 112;
const NOTE_CABLE = '#c94a4a';
const OUT_CABLE = '#e8e6e0';
const PLAY_NOTE = 'C3';

/** One section: title, then its knobs (key, label). A row holds at most nine knobs so the panel stays near square. */
type Section = readonly [string, readonly (readonly [Key, string])[]];
const ROWS: readonly (readonly Section[])[] = [
  [
    ['Resonator', [['material', 'Material'], ['bright', 'Brightness'], ['damp', 'Damping'], ['position', 'Position']]],
    ['Exciter', [['exciter', 'Exciter'], ['stretch', 'Stretch'], ['spread', 'Spread'], ['hardness', 'Hardness']]],
  ],
  [
    ['Filter', [['filterType', 'Type'], ['cutoff', 'Cutoff'], ['resonance', 'Resonance'], ['keytrack', 'Key Tracking'], ['lowCut', 'Low Cut']]],
    ['Character', [['charType', 'Type'], ['charAmount', 'Amount'], ['charTone', 'Tone'], ['charMix', 'Mix']]],
  ],
  [
    ['Filter Envelope', [['filterEnv', 'Amount'], ['filterAttack', 'Attack'], ['filterDecay', 'Decay'], ['filterSustain', 'Sustain'], ['filterRelease', 'Release']]],
    ['Amp Envelope', [['attack', 'Attack'], ['decay', 'Decay'], ['sustain', 'Sustain'], ['release', 'Release']]],
  ],
  [
    ['Voice', [['mode', 'Mode'], ['octave', 'Octave'], ['glide', 'Glide'], ['pan', 'Pan'], ['volume', 'Volume']]],
    ['Sends', [['delaySend', 'Delay'], ['reverbSend', 'Reverb']]],
    ['Pitch Wheel', [['bendRange', 'Bend Range']]],
  ],
  [
    ['LFO', [['lfoType', 'Type'], ['lfoTarget', 'Target'], ['lfoControl', 'Control'], ['lfoShape', 'Shape'], ['lfoRate', 'Rate'], ['lfoAmount', 'Amount'], ['lfoFade', 'Fade'], ['lfoVolume', 'Tremolo']]],
  ],
  [
    ['Modulation Envelope 1', [['menv1Target', 'Target'], ['menv1Attack', 'Attack'], ['menv1Decay', 'Decay'], ['menv1Sustain', 'Sustain'], ['menv1Release', 'Release'], ['menv1Amount', 'Amount'], ['menv1Loop', 'Loop']]],
  ],
  [
    ['Modulation Envelope 2', [['menv2Target', 'Target'], ['menv2Attack', 'Attack'], ['menv2Decay', 'Decay'], ['menv2Sustain', 'Sustain'], ['menv2Release', 'Release'], ['menv2Amount', 'Amount'], ['menv2Loop', 'Loop']]],
  ],
];
/** Centre-to-centre span of a row, first knob to last. */
const rowSpan = (sections: readonly Section[]) =>
  sections.reduce((w, [, knobs]) => w + (knobs.length - 1) * STEP, 0) + (sections.length - 1) * (STEP + SECTION_GAP);
const PANEL_W = 2 * MARGIN + Math.max(...ROWS.map(rowSpan));
const BOTTOM_Y = FIRST_ROW_Y + ROWS.length * ROW_PITCH - 6;
const PANEL_H = BOTTOM_Y + 56;

export interface LaceFaceplateProps {
  config: LaceConfig;
  onChange: (next: LaceConfig) => void;
  /** PLAY held or released. Absent: the button is drawn but plays nothing. */
  onGate?: (on: boolean) => void;
}

/** The panel itself, store-free so tests and the store adapter share it. */
export const LaceFaceplate: React.FC<LaceFaceplateProps> = ({ config, onChange, onGate }) => {
  const configRef = useRef(config);
  useEffect(() => { configRef.current = config; });
  const held = useRef(false);
  const pressed = useRef(false);
  const gate = (on: boolean) => { if (held.current !== on) { held.current = on; onGate?.(on); } };
  const set = (key: Key, value: number) => onChange({ ...configRef.current, [key]: value });
  const preset = lacePresetIndex(config);

  const knob = (key: Key, label: string, cx: number, cy: number) => {
    const max = LACE_STEPPED_MAX[key];
    const names = namesFor(key, config);
    // Stepped keys hold an index; the knob turns over 0..1 and lands on the nearest step.
    const value = max === undefined ? config[key] : config[key] / max;
    return (
      <React.Fragment key={key}>
        <EurorackKnob cx={cx} cy={cy} radius={max === undefined ? 18 : 14} value={value} label={label}
          onChange={(v) => set(key, max === undefined ? v : Math.round(v * max))}
          paramKey={`lace.${key}`} defaultValue={max === undefined ? DEFAULT_LACE[key] : DEFAULT_LACE[key] / max}
          formatValue={(v) => (names && max !== undefined ? names[Math.round(v * max)] ?? '' : pct(v))}
          variant={max === undefined ? undefined : 'trimmer'} />
        <PanelLabel x={cx} y={cy + 34} text={label} />
        {names && <PanelLabel x={cx} y={cy + 48} text={names[Math.round(config[key])] ?? ''} />}
      </React.Fragment>
    );
  };

  let x0 = 0;
  return (
    <div className={`lace-panel ${MODULE_PANEL_HOST} flex flex-wrap items-start gap-3 p-3 h-full font-mono text-text-primary`}>
      <ModulePanel width={PANEL_W} height={PANEL_H} title="Lace" credit="Modal resonator from LOOM-8 - Charles Vestal (MPL-2.0)">
        {ROWS.map((sections, row) => {
          const y = FIRST_ROW_Y + row * ROW_PITCH;
          x0 = MARGIN;
          return sections.map(([title, knobs]) => {
            const start = x0;
            x0 += knobs.length * STEP + SECTION_GAP;
            const centre = start + ((knobs.length - 1) * STEP) / 2;
            return (
              <React.Fragment key={title}>
                <PanelLabel x={centre} y={y - 38} text={title} size="section" />
                <line x1={start - 36} y1={y - 31} x2={start + (knobs.length - 1) * STEP + 36} y2={y - 31} stroke={PANEL_INK} strokeWidth={0.6} opacity={0.5} />
                {knobs.map(([key, label], i) => knob(key, label, start + i * STEP, y))}
              </React.Fragment>
            );
          });
        })}

        <PushButton cx={MARGIN} cy={BOTTOM_Y} label="Play" detail="Hold to play a note"
          onPress={() => { pressed.current = true; gate(true); }} onRelease={() => gate(false)}
          // Keyboard activation has no press and release: play a short note. The click that ends a pointer press plays nothing more.
          onClick={() => {
            if (pressed.current) { pressed.current = false; return; }
            if (onGate) { onGate(true); window.setTimeout(() => onGate(false), 300); }
          }} />
        <PanelLabel x={MARGIN} y={BOTTOM_Y + 28} text="Play" />
        <PanelLabel x={MARGIN + 82} y={BOTTOM_Y - 20} text="Pitch" />
        <Jack cx={MARGIN + 82} cy={BOTTOM_Y} label="Pitch Jack" patched cableColor={NOTE_CABLE} detail="Note pitch from the keyboard and pattern" />
        <PanelLabel x={MARGIN + 146} y={BOTTOM_Y - 20} text="Gate" />
        <Jack cx={MARGIN + 146} cy={BOTTOM_Y} label="Gate Jack" patched cableColor={NOTE_CABLE} detail="Note on and off, velocity sets strike strength" />

        <rect x={PANEL_W - 168} y={BOTTOM_Y - 32} width={132} height={56} rx={4} fill={PANEL_INK} />
        <PanelLabel x={PANEL_W - 135} y={BOTTOM_Y - 20} text="Out Left" inverse />
        <Jack cx={PANEL_W - 135} cy={BOTTOM_Y} label="Left Output Jack" patched cableColor={OUT_CABLE} detail="Main output" />
        <PanelLabel x={PANEL_W - 67} y={BOTTOM_Y - 20} text="Out Right" inverse />
        <Jack cx={PANEL_W - 67} cy={BOTTOM_Y} label="Right Output Jack" patched cableColor={OUT_CABLE} detail="Main output, right side" />
      </ModulePanel>

      <div className="flex flex-col gap-2 w-56 shrink-0 p-2 bg-dark-bgSecondary border border-dark-border rounded">
        <span className="text-[10px] text-text-secondary">Presets</span>
        <CustomSelect
          value={preset >= 0 ? String(preset) : ''}
          options={presetIndexOptions(LACE_PRESETS)}
          onChange={(v) => { const p = LACE_PRESETS[Number(v)]; if (p) onChange(laceFromUpstream(p)); }}
          placeholder="Edited"
        />
        <span className="text-[9px] text-text-muted leading-tight">
          On the FM-1 the four knobs page through these settings and the jog wheel loads presets. Here every page is on the panel at once.
        </span>
      </div>
    </div>
  );
};

export const LaceHardwareUI: React.FC<{ instrumentId?: number }> = ({ instrumentId }) => {
  const stored = useInstrumentStore(s => s.instruments.find(i => i.id === instrumentId)?.lace);
  const updateInstrument = useInstrumentStore(s => s.updateInstrument);
  const config: LaceConfig = { ...DEFAULT_LACE, ...stored };
  const held = useRef(false);

  const onChange = (next: LaceConfig) => { if (instrumentId !== undefined) updateInstrument(instrumentId, { lace: next }); };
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

  return <LaceFaceplate config={config} onChange={onChange} onGate={onGate} />;
};

export default LaceHardwareUI;

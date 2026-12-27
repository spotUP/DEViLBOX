/**
 * VFXFrontPanel.tsx - drawn front of the VFX (1989): a black case with the wide blue-green display at the left, the
 * block of page buttons at its right and the row of program buttons under the display. No maker's logo.
 * The real unit has no knob for a sound value: it has pages. The engine is the ES5506 voice with 17 values and no
 * pages (thoughts/shared/research/panel-parts-audit-2026-12-27.md), so the case carries the 17 as two rows of knobs,
 * and the page and program buttons are drawn dim, each with the reason it does nothing (`data-inactive`, hover text).
 * Keys and start values: VFX_PARAM_DEFAULTS (engine/vfx/VFXSynth.ts); every value is stored 0..1.
 */
import React from 'react';
import { VFX_PARAM_DEFAULTS, type VFXParamKey } from '@/engine/vfx/VFXSynth';
import { MODULE_PANEL_HOST, ModulePanel } from './eurorack/ModulePanel';
import { PanelRow, rowWidth, type KeyboardPanelProps, type KnobControl, type PanelGroup } from './keyboardPanelParts';
import { RealDefs, RealGlass, RealKey, RealSurface, realKnob } from './realParts';

// Laws of VFXSynth.ts: three wave ROM banks, pitch -24..+24 semitones, fine -100..+100 cents
const bank = (v: number): string => `Bank ${Math.min(2, Math.floor(v * 3)) + 1}`;
const signed = (n: number, unit: string): string => `${n > 0 ? '+' : ''}${n} ${unit}`;
const semitones = (v: number): string => signed(Math.round((v - 0.5) * 48), 'semitones');
const cents = (v: number): string => signed(Math.round((v - 0.5) * 200), 'cents');
const percent = (v: number): string => `${Math.round(v * 100)}%`;

const knob = (key: VFXParamKey, name: string, label: string, format: (v: number) => string = percent): KnobControl =>
  ({ kind: 'knob', key, name, label, default: VFX_PARAM_DEFAULTS[key], min: 0, max: 1, format });

export const VFX_TOP_ROW: PanelGroup[] = [
  { title: 'Wave', controls: [
    knob('wave', 'Wave', 'Wave', bank), knob('wave_start', 'Wave Start', 'Start'), knob('wave_end', 'Wave End', 'End'),
    knob('pitch', 'Pitch', 'Pitch', semitones), knob('fine', 'Fine Tune', 'Fine', cents),
  ] },
  { title: 'Filter', controls: [
    knob('cutoff', 'Filter Cutoff', 'Cutoff'), knob('resonance', 'Filter 2 Cutoff', 'Filter 2'),
    knob('filter_env', 'Filter Envelope Amount', 'Envelope\nAmount'), knob('filter_vel', 'Filter Velocity Amount', 'Velocity\nAmount'),
  ] },
];
export const VFX_BOTTOM_ROW: PanelGroup[] = [
  { title: 'Envelope', controls: [knob('attack', 'Attack', 'Attack'), knob('decay', 'Decay', 'Decay'), knob('sustain', 'Sustain', 'Sustain'), knob('release', 'Release', 'Release')] },
  { title: 'Amplifier', controls: [knob('volume', 'Volume', 'Volume')] },
  // The ES5510 effects processor is not emulated: these three are stored with the patch and change no sound.
  { title: 'Effects (stored, not heard)', controls: [knob('chorus', 'Chorus', 'Chorus'), knob('reverb', 'Reverb', 'Reverb'), knob('delay', 'Delay', 'Delay')] },
];
export const VFX_GROUPS: PanelGroup[] = [...VFX_TOP_ROW, ...VFX_BOTTOM_ROW];

const NO_PAGES = 'the engine has no display pages; every value it takes is a knob on this panel';
const TRACKER = 'the tracker is the sequencer';
/** The parts of the real front the engine cannot serve: [name, reason]. */
export const VFX_PAGE_BUTTONS: ReadonlyArray<readonly [string, string]> = [
  ['Program', NO_PAGES], ['Edit', NO_PAGES], ['Sequencer', TRACKER], ['Song', TRACKER],
  ['Effects', NO_PAGES], ['Cartridge', 'the engine has no cartridge slot'], ['MIDI', 'MIDI is set up in the app, not per instrument'], ['Master', NO_PAGES],
];
const NO_PROGRAMS = 'the engine stores no factory programs';

const WIDTH = 1000;
const HEIGHT = 452;
const KNOB_STEP = 72;
const PRINT = '#d9d6cc';
const GLOW = '#5fe0d0';
const KNOB = realKnob({ skirt: true });

/** A button of the real front with no function here: dim, named, with the reason as hover text. It writes nothing. */
const InactiveButton: React.FC<{ x: number; y: number; width: number; label: string; name?: string; reason: string }> = ({ x, y, width, label, name = label, reason }) => (
  <g role="button" aria-label={name} aria-disabled="true" data-inactive={reason} opacity={0.55} style={{ cursor: 'default' }}>
    <title>{`${name}: ${reason}`}</title>
    <RealKey x={x} y={y} width={width} height={26} color="#3a3c42" well="#0c0c0d" />
    <text x={x + width / 2} y={y + 17} fontSize={11} textAnchor="middle" fill={PRINT}>{label}</text>
  </g>
);

export const VFXFrontPanel: React.FC<KeyboardPanelProps> = ({ parameters, onParamChange }) => {
  const get = (key: VFXParamKey): number => parameters[key] ?? VFX_PARAM_DEFAULTS[key];
  const row = { prefix: 'mamevfx', inverse: true, knobStep: KNOB_STEP, look: KNOB, parameters, onParamChange };
  return (
    <div className={`${MODULE_PANEL_HOST} w-full p-2`}>
      <ModulePanel bare fill width={WIDTH} height={HEIGHT} title="VFX">
        <RealDefs />
        <RealSurface width={WIDTH} height={HEIGHT} rx={6} material="paint" color="#17181b" />
        <g aria-hidden="true" style={{ pointerEvents: 'none' }}>
          <text x={36} y={32} fontSize={20} fontWeight={500} fill={PRINT}>VFX</text>
          <text x={WIDTH - 36} y={32} fontSize={11} textAnchor="end" fill={PRINT} opacity={0.7}>Wavetable voice: 17 values, no display pages</text>
          <rect x={36} y={40} width={WIDTH - 72} height={2} fill={GLOW} opacity={0.6} />
        </g>

        {/* the display: two lines, as the real one; it reads the wave and pitch values in the engine's own units */}
        <RealGlass x={36} y={56} width={500} height={64} tint="#06100f">
          <g data-display style={{ pointerEvents: 'none' }} fill={GLOW} className="font-mono">
            <text x={50} y={82} fontSize={14}>{`Wave ${bank(get('wave'))}   Start ${percent(get('wave_start'))}   End ${percent(get('wave_end'))}`}</text>
            <text x={50} y={106} fontSize={14}>{`Pitch ${semitones(get('pitch'))}   Fine ${cents(get('fine'))}`}</text>
          </g>
        </RealGlass>

        {/* the page buttons, four by two, at the right of the display */}
        {VFX_PAGE_BUTTONS.map(([name, reason], i) => (
          <InactiveButton key={name} x={566 + (i % 4) * 102} y={58 + Math.floor(i / 4) * 36} width={92} label={name} reason={reason} />
        ))}
        {/* the program buttons under the display */}
        {Array.from({ length: 8 }, (_, i) => (
          <InactiveButton key={i} x={36 + i * 63} y={138} width={53} label={String(i + 1)} name={`Program ${i + 1}`} reason={NO_PROGRAMS} />
        ))}

        <line x1={36} y1={182.5} x2={WIDTH - 36} y2={182.5} stroke="#000" strokeOpacity={0.6} />
        <line x1={36} y1={183.5} x2={WIDTH - 36} y2={183.5} stroke="#fff" strokeOpacity={0.08} />
        <PanelRow groups={VFX_TOP_ROW} x={(WIDTH - rowWidth(VFX_TOP_ROW, KNOB_STEP)) / 2} y={252} {...row} />
        <PanelRow groups={VFX_BOTTOM_ROW} x={(WIDTH - rowWidth(VFX_BOTTOM_ROW, KNOB_STEP)) / 2} y={376} {...row} />
      </ModulePanel>
    </div>
  );
};

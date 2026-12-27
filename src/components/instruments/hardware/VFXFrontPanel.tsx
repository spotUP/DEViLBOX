/**
 * VFXFrontPanel.tsx - drawn front of the VFX (1989): a black case with the wide blue-green display at the left, the
 * block of page buttons at its right and the row of program buttons under the display. No maker's logo.
 * The real unit has no knob for a sound value: it has pages. The engine is the ES5506 voice with 14 values and no
 * pages (thoughts/shared/research/panel-parts-audit-2026-12-27.md), so the case carries them as two rows of knobs,
 * and the page and program buttons are drawn dim, each with the reason it does nothing (`data-inactive`, hover text).
 * Under them: the effect chip (ES5510). The effect names and the settings of each effect come from the user's own
 * firmware (engine/vfx/vfxEffectTable.ts, thoughts/shared/research/vfx-effects-parameter-audit-2026-12-27.md); the
 * 12 setting knobs are always there and take the names of the chosen effect's settings.
 * Keys and start values: VFX_PARAM_DEFAULTS (engine/vfx/VFXSynth.ts); every value is stored 0..1.
 */
import React, { useEffect, useState } from 'react';
import { CustomSelect } from '@components/common/CustomSelect';
import { loadVFXFirmware } from '@engine/mame/MAMEROMLoader';
import {
  parseVFXEffectTable, vfxEffectFromUnit, vfxEffectToUnit, vfxFieldFromUnit, vfxFieldText, vfxFieldToUnit,
  VFX_EFFECT_FIELDS, type VFXEffect, vfxEffectDefaults, vfxSourceFed } from '@/engine/vfx/vfxEffectTable';
import { VFX_PARAM_DEFAULTS, type VFXParamKey } from '@/engine/vfx/VFXSynth';
import { CurveCanvas } from '../curves/CurveCanvas';
import { measureOnChip, vfxImpulsePlot, vfxInputPair, vfxSettingBytes, type VFXImpulseMeasure, type VFXImpulsePlot } from '../curves/vfxCurves';
import { MODULE_PANEL_HOST, ModulePanel, PanelLabel } from './eurorack/ModulePanel';
import { EurorackKnob } from './eurorack/EurorackKnob';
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
  // Where the voices go: past the effect, or into its first or second input (ES5506 output pair 1, 2, 3)
  { title: 'Voice Output', controls: [{
    kind: 'select', key: 'output', name: 'Voice Output', label: '', default: VFX_PARAM_DEFAULTS.output,
    options: ['Dry', 'FX1', 'FX2'], values: [0, 0.5, 1], indexOf: (stored) => Math.round(stored * 2),
  }] },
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
const HEIGHT = 752;
const PLOT_Y = 648;
const noMarker = (): number => 0;
const FX_Y = 566;
const PAGE_GAP = 18;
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

let tableLoad: Promise<VFXEffect[] | null> | undefined;
/** The effect menu out of the user's firmware; null while loading and when there is no firmware. */
function useVFXEffectTable(given: VFXEffect[] | null | undefined): VFXEffect[] | null {
  const [table, setTable] = useState<VFXEffect[] | null>(null);
  useEffect(() => {
    if (given !== undefined) return;
    let live = true;
    tableLoad ??= loadVFXFirmware().then((f) => f && parseVFXEffectTable(f.high, f.low)).catch(() => null)
      .then((t) => { if (!t) tableLoad = undefined; return t; });   // no firmware today: look again next time
    void tableLoad.then((t) => { if (live) setTable(t); });
    return () => { live = false; };
  }, [given]);
  return given !== undefined ? given : table;
}

/** A label in lines of at most 11 characters, so it fits under one knob. */
const wrap = (label: string): string => label.split(' ').reduce<string[]>((lines, word) => {
  const last = lines[lines.length - 1];
  if (last !== undefined && `${last} ${word}`.length <= 11) lines[lines.length - 1] = `${last} ${word}`;
  else lines.push(word);
  return lines;
}, []).join('\n');

const NO_FIRMWARE = 'No VFX firmware found (vfx210b-high.bin and vfx210b-low.bin in public/roms/vfx/vfx.zip): the VFX plays without effects.';
const MODULATION_NOTE = 'Modulation Source: Key Gate, Keyboard and Velocity move the effect. The other sources are not connected in this instrument.';
const NOT_CONNECTED = ' (not connected)';

export interface VFXFrontPanelProps extends KeyboardPanelProps {
  /** For tests: the effect menu, in place of the one read from the firmware. */
  effectTable?: VFXEffect[] | null;
  /** For tests: the measurement, in place of the chip in the running engine. */
  measureImpulse?: VFXImpulseMeasure;
}

export const VFXFrontPanel: React.FC<VFXFrontPanelProps> = ({ parameters, onParamChange, effectTable, measureImpulse = measureOnChip }) => {
  const table = useVFXEffectTable(effectTable);
  const effectNumber = vfxEffectFromUnit(parameters.effect ?? VFX_PARAM_DEFAULTS.effect);
  const effect = table?.[effectNumber];
  const chooseEffect = (value: string): void => {
    const chosen = table?.[Number(value)];
    onParamChange('effect', vfxEffectToUnit(chosen ? Number(value) : -1));
    Object.entries(vfxEffectDefaults(chosen)).forEach(([key, unit]) => onParamChange(key, unit));
  };
  // 12 knobs, always: the settings of the chosen effect by name, the rest without a function for this effect
  const slots = Array.from({ length: VFX_EFFECT_FIELDS }, (_, i) => {
    const field = effect?.fields[i];
    return { field, key: `fx${i + 1}`, page: field ? field.page || 'Effect' : effect ? 'Not used by this effect' : 'Effect settings' };
  });
  const pages = slots.filter((slot, i) => i === 0 || slot.page !== slots[i - 1].page).length;
  let knobX = (WIDTH - VFX_EFFECT_FIELDS * KNOB_STEP - (pages - 1) * PAGE_GAP) / 2 - KNOB_STEP / 2;
  const get = (key: VFXParamKey): number => parameters[key] ?? VFX_PARAM_DEFAULTS[key];
  // The plot: the chip's measured answer to one click, taken again when a setting byte, the effect or the input changes.
  // undefined = being measured, null = the chip gave no answer.
  const [plot, setPlot] = useState<VFXImpulsePlot | null>();
  const bus = vfxInputPair(get('output'));
  const bytes = effect ? vfxSettingBytes(effect, slots.map((slot) => parameters[slot.key])).join() : '';
  useEffect(() => {
    if (!bytes) return undefined;
    let live = true;
    // a turning knob asks many times; the chip is asked when it rests
    const timer = setTimeout(() => {
      Promise.resolve(measureImpulse(effectNumber, Uint8Array.from(bytes.split(','), Number), bus)).catch(() => null)
        .then((levels) => { if (live) setPlot(levels && vfxImpulsePlot(levels, bus)); });
    }, 80);
    return () => { live = false; clearTimeout(timer); };
  }, [bytes, bus, effectNumber, measureImpulse]);
  const row = { prefix: 'mamevfx', inverse: true, knobStep: KNOB_STEP, look: KNOB, parameters, onParamChange };
  return (
    <div className={`${MODULE_PANEL_HOST} w-full p-2`}>
      <ModulePanel bare fill width={WIDTH} height={HEIGHT} title="VFX">
        <RealDefs />
        <RealSurface width={WIDTH} height={HEIGHT} rx={6} material="paint" color="#17181b" />
        <g aria-hidden="true" style={{ pointerEvents: 'none' }}>
          <text x={36} y={32} fontSize={20} fontWeight={500} fill={PRINT}>VFX</text>
          <text x={WIDTH - 36} y={32} fontSize={11} textAnchor="end" fill={PRINT} opacity={0.7}>Wavetable voice and effect chip, no display pages</text>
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

        {/* the effect chip: the effect, then its settings under the page titles of the VFX */}
        <line x1={36} y1={444.5} x2={WIDTH - 36} y2={444.5} stroke="#000" strokeOpacity={0.6} />
        <line x1={36} y1={445.5} x2={WIDTH - 36} y2={445.5} stroke="#fff" strokeOpacity={0.08} />
        <text x={36} y={474} fontSize={11} fill={PRINT}>Effect</text>
        <foreignObject x={84} y={456} width={260} height={30}>
          <CustomSelect
            value={String(effect ? effectNumber : -1)}
            onChange={chooseEffect}
            options={[{ value: '-1', label: 'Off' }, ...(table ?? []).map((e, n) => ({ value: String(n), label: e.name }))]}
            title="Effect"
            className="w-full"
          />
        </foreignObject>
        <text x={360} y={474} fontSize={11} fill={PRINT} opacity={0.8} data-effect-note>
          {!table ? NO_FIRMWARE : effect?.fields.some((field) => field.modulation) ? MODULATION_NOTE : ''}
        </text>
        {slots.map(({ field, key, page }, i) => {
          const first = i === 0 || page !== slots[i - 1].page;
          knobX += KNOB_STEP + (first && i > 0 ? PAGE_GAP : 0);
          const members = slots.filter((slot) => slot.page === page).length;
          const stored = parameters[key] ?? (field ? vfxFieldToUnit(field, field.default) : 0);
          return (
            <g key={key}>
              {first && <PanelLabel x={knobX + ((members - 1) * KNOB_STEP) / 2} y={FX_Y - 52} text={page} size="section" inverse />}
              <EurorackKnob
                cx={knobX} cy={FX_Y} radius={16} look={KNOB}
                value={stored}
                onChange={(n) => onParamChange(key, n)}
                label={field ? field.label : `Effect Setting ${i + 1}`}
                paramKey={`mamevfx.${key}`}
                defaultValue={field ? vfxFieldToUnit(field, field.default) : 0}
                steps={field && field.max > field.min ? field.max - field.min : undefined}
                formatValue={(n) => {
                  if (!field) return percent(n);
                  const value = vfxFieldFromUnit(field, n);
                  return vfxFieldText(field, value) + (field.modulation && !vfxSourceFed(value) ? NOT_CONNECTED : '');
                }}
              />
              <PanelLabel x={knobX} y={FX_Y + 36} text={field ? wrap(field.label) : `Setting ${i + 1}`} inverse />
            </g>
          );
        })}
        <text x={36} y={PLOT_Y - 8} fontSize={11} fill={PRINT} opacity={0.8} data-effect-plot-note>
          {!effect ? 'Effect off: nothing to plot' : plot ? 'Effect answer to one click: level (0 to -96 dB) over 2 seconds'
            : plot === null ? 'No answer from the effect chip: no plot' : 'Measuring the effect on the chip'}
        </text>
        {effect && plot && (
          <foreignObject x={36} y={PLOT_Y} width={WIDTH - 72} height={plot.curve.height}>
            <CurveCanvas curve={plot.curve} series={plot.series} readout={plot.readout} accent={GLOW} get={noMarker} darkScreen />
          </foreignObject>
        )}
      </ModulePanel>
    </div>
  );
};

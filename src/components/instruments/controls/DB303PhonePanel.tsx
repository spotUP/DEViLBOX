/**
 * The DB303 panel for a phone in portrait. Same hook (useDB303Panel) and the same Knob, Toggle, CustomSelect and
 * Button components as the desktop panel (JC303StyledKnobPanel); only the layout differs: the classic row stays on
 * screen, the five sections are tabs in two rows, and a section shows every one of its controls at all times
 * (the Korg knobs too: knobs never hide).
 *
 * Inventory: thoughts/shared/research/db303-phone-inventory-2026-12-24.md. A row missing here is a defect.
 */
import React, { memo } from 'react';
import { Knob } from '@components/controls/Knob';
import { Toggle } from '@components/controls/Toggle';
import { CustomSelect } from '@components/common/CustomSelect';
import { Button } from '@components/ui/Button';
import { tb303KnobTone } from './TB303ClassicKnobs';
import { wideCutoffHz, wideEnvModPercent } from '@engine/db303/wideRange';
import { DB303Scope } from './JC303StyledKnobPanel';
import {
  useDB303Panel, CUTOFF_MIN, CUTOFF_MAX, DECAY_MIN, DECAY_MAX, SLIDE_MIN, SLIDE_MAX, LFO_RATE_MIN, LFO_RATE_MAX,
} from './useDB303Panel';
import type { DB303Panel, DB303PanelProps, TB303Tab } from './useDB303Panel';
import { DEFAULT_TB303_MODEL, TB303_MODEL_CONTROLS } from '@engine/db303/tb303Models';
import type { TB303Model } from '@typedefs/instrument/tonejs';

export type DB303PhoneSection = 'header' | 'classic' | TB303Tab;
interface Option { value: string; label: string }
interface Base { label: string; /** enabledParams key; none = disabled on hosts that limit the panel */ key?: string }
export type DB303PhoneControl = Base & (
  | { kind: 'knob'; param?: string; value: number; min: number; max: number; step?: number; def?: number; bipolar?: boolean; set: (v: number) => void; fmt: (v: number) => string }
  | { kind: 'toggle'; value: boolean; set: (v: boolean) => void }
  | { kind: 'select'; value: string; options: React.ComponentProps<typeof CustomSelect>['options']; placeholder?: string; set: (v: string) => void; never?: boolean }
  | { kind: 'buttons'; value: string; options: Option[]; set: (v: string) => void }
);

type KnobControl = Extract<DB303PhoneControl, { kind: 'knob' }>;

const pct = (v: number) => Math.round(v * 100) + '%';
const whole = (v: number) => `${Math.round(v)}%`;
const decayMs = (v: number) => Math.round(DECAY_MIN * Math.pow(DECAY_MAX / DECAY_MIN, v)) + ' ms';
const attackMs = (v: number) => (0.3 * Math.pow(100, v)).toFixed(1) + ' ms';

export const DB303_PHONE_TABS: ReadonlyArray<{ id: TB303Tab; label: string }> = [
  { id: 'osc', label: 'Oscillator' }, { id: 'mojo', label: 'Mojo' }, { id: 'lfo', label: 'LFO' },
  { id: 'devilfish', label: 'Devil Fish' }, { id: 'fx', label: 'Effects' },
];

/** The model names as the Model select prints them, in the order of the one model table (tb303Models.ts). */
const MODEL_NAMES: Record<TB303Model, string> = { original: 'Original', devilFish: 'Devil Fish', moddedOut: 'Modded Out', everything: 'Everything' };
export const TB303_MODEL_OPTIONS: Option[] = (Object.keys(TB303_MODEL_CONTROLS) as TB303Model[]).map((value) => ({ value, label: MODEL_NAMES[value] }));

/**
 * The controls the chosen model has, by section: the panels draw these and nothing else, so a control the model
 * lacks is not on screen (its stored value stays in the config, and DB303Synth takes it out of the sound).
 * The Model select is the one switch for it; hosts whose engine ignores the model have no select and every control.
 */
export function db303PhoneControls(p: DB303Panel, props: DB303PanelProps): Record<DB303PhoneSection, DB303PhoneControl[]> {
  const all = db303AllControls(p, props);
  const sections = Object.fromEntries(Object.entries(all).map(([id, list]) => [id, list.filter((c) => p.has(c.label))])) as typeof all;
  if (p.modelled) {
    sections.header.push({ kind: 'select', label: 'Model', value: p.config.model ?? DEFAULT_TB303_MODEL, options: TB303_MODEL_OPTIONS, set: (v) => props.onChange({ model: v as TB303Model }), never: true });
  }
  return sections;
}

/** The tabs that have a control on the chosen model, and the one that is open (the first when the open one went). */
export function db303Tabs<T extends { id: TB303Tab }>(tabs: readonly T[], controls: Record<DB303PhoneSection, DB303PhoneControl[]>, open: TB303Tab, onCase?: ReadonlySet<DB303PhoneControl>): { tabs: T[]; tab: TB303Tab | undefined } {
  const withControls = tabs.filter((t) => controls[t.id].some((c) => !onCase?.has(c)));
  return { tabs: withControls, tab: (withControls.find((t) => t.id === open) ?? withControls[0])?.id };
}

/** Every control of the DB303 panel, by section; values, ranges, defaults and handlers as on the desktop panel. */
function db303AllControls(p: DB303Panel, props: DB303PanelProps): Record<DB303PhoneSection, DB303PhoneControl[]> {
  const { config } = p;
  const df = config.devilFish;
  const { isBuzz3o3 = false, onChange, resonanceDefault = 0, waveformSwitch, title, presetMenu, hidePresets } = props;
  /** A 0..1 knob whose enable key is also its MIDI parameter. */
  const knob = (label: string, key: string | undefined, value: number, def: number | undefined, set: (v: number) => void,
    fmt: (v: number) => string = pct, extra: { param?: string; min?: number; max?: number; step?: number; bipolar?: boolean } = {}): KnobControl =>
    ({ kind: 'knob', label, key, param: key && p.pk(key), value, min: 0, max: 1, def, set, fmt, ...extra });
  const dfKnob = (label: string, field: keyof NonNullable<typeof df>, fallback: number, key: string | undefined = field, fmt?: (v: number) => string, extra?: Parameters<typeof knob>[6]) =>
    knob(label, key, (df?.[field] as number | undefined) ?? fallback, fallback, (v) => p.updateDevilFish(field, v), fmt, extra);
  const toggle = (label: string, key: string | undefined, value: boolean, set: (v: boolean) => void): DB303PhoneControl => ({ kind: 'toggle', label, key, value, set });
  const lfo = (label: string, field: 'rate' | 'contour' | 'pwmDepth' | 'pitchDepth' | 'filterDepth' | 'stiffDepth', fmt?: (v: number) => string, extra?: Parameters<typeof knob>[6]) =>
    knob(label, `lfo${field[0].toUpperCase()}${field.slice(1)}`, config.lfo?.[field] ?? 0, 0, (v) => p.updateLfo({ enabled: true, [field]: v }), fmt, extra);
  const blend = config.oscillator.waveformBlend;
  const chorusMode = (config.chorus?.enabled && (config.chorus?.mode ?? 0) > 0) ? (config.chorus?.mode ?? 0) : 0;

  return {
    header: [
      ...(title ? [] : [{ kind: 'select', label: 'Engine', value: config.engineType ?? 'db303', options: [{ value: 'db303', label: 'DB-303' }, { value: 'jc303', label: 'JC-303' }], set: (v: string) => onChange({ engineType: v as 'jc303' | 'db303' }) } satisfies DB303PhoneControl]),
      ...(hidePresets ? [] : [{ kind: 'select', label: 'Preset', value: presetMenu?.value ?? p.shownPreset, options: presetMenu?.options ?? p.presetOptions, placeholder: 'Load Preset...', set: p.selectPreset, never: true } satisfies DB303PhoneControl]),
    ],
    classic: [
      knob('Cutoff', 'cutoff', config.filter.cutoff, 0.5, (v) => p.updateFilter('cutoff', v), (v) => Math.round(df?.extendedCutoff ? wideCutoffHz(v) : CUTOFF_MIN * Math.pow(CUTOFF_MAX / CUTOFF_MIN, v)) + ' Hz'),
      knob('Resonance', 'resonance', config.filter.resonance, resonanceDefault, (v) => p.updateFilter('resonance', v)),
      knob('Envelope Modulation', 'envMod', config.filterEnvelope.envMod, 0.5, (v) => p.updateFilterEnvelope('envMod', v), (v) => Math.round(df?.extendedEnvMod ? wideEnvModPercent(v) : v * 100) + '%'),
      knob('Decay', 'decay', config.filterEnvelope.decay, 0.5, (v) => p.updateFilterEnvelope('decay', v), decayMs),
      knob('Accent', 'accent', config.accent.amount, 0.5, (v) => p.updateAccent('amount', v)),
      knob('Tone', 'tuning', config.tuning ?? 0.5, 0.5, p.updateTuning, (v) => (v - 0.5 > 0 ? '+' : '') + Math.round((v - 0.5) * 100) + 'c', { bipolar: true }),
      knob('Level', 'volume', config.volume ?? 0.75, 0.75, (v) => onChange({ volume: v })),
      toggle('Wide Cutoff', undefined, df?.extendedCutoff || false, (v) => p.updateDevilFish('extendedCutoff', v)),
      toggle('Wide Envelope Modulation', undefined, df?.extendedEnvMod || false, (v) => p.updateDevilFish('extendedEnvMod', v)),
    ],
    osc: [
      waveformSwitch
        ? toggle((blend ?? 0) >= 0.5 ? 'Pulse' : 'Saw', 'waveform', (blend ?? 0) >= 0.5, (on) => p.updateOscillatorParam('waveformBlend', on ? 1 : 0))
        : knob('Waveform', 'waveform', blend ?? (config.oscillator.type === 'square' ? 1 : 0), 0, (v) => p.updateOscillatorParam('waveformBlend', v), (v) => v < 0.05 ? 'SAW' : v > 0.95 ? 'SQR' : Math.round(v * 100) + '%'),
      knob('Pulse Width', 'pulseWidth', config.oscillator.pulseWidth ?? 0, 0, (v) => p.updateOscillatorParam('pulseWidth', v), (v) => Math.round(50 + v * 49) + '%'),
      knob('Pitch to Pulse Width', 'pitchToPw', config.oscillator.pitchToPw ?? 0, 0, (v) => p.updateOscillatorParam('pitchToPw', v)),
      knob('Sub Oscillator', 'subOscGain', config.oscillator.subOscGain ?? 0, 0, (v) => p.updateOscillatorParam('subOscGain', v)),
      knob('Sub Wave', 'subOscBlend', config.oscillator.subOscBlend ?? 1, 1, (v) => p.updateOscillatorParam('subOscBlend', v), (v) => v < 0.5 ? '-2 Oct' : '-1 Oct'),
    ],
    mojo: [
      dfKnob('Bass', 'passbandCompensation', 0.9),
      dfKnob('Rez', 'resTracking', 0.7),
      dfKnob('Saturation', 'filterInputDrive', 0, undefined, (v) => (v * 10).toFixed(1)),
      dfKnob('Bite', 'diodeCharacter', 0),
      dfKnob('Tension', 'duffingAmount', 0, undefined, pct, { min: -1, bipolar: true }),
      dfKnob('Low Pass / Band Pass', 'lpBpMix', 0, undefined, (v) => v < 0.05 ? 'LP' : v > 0.95 ? 'BP' : 'Mix'),
      dfKnob('Stage Nonlinearity', 'stageNLAmount', 0),
      { kind: 'select', label: 'Filter', value: String(df?.filterSelect ?? 1), options: [{ value: '0', label: 'DiodeLadder' }, { value: '5', label: 'MissThang-20' }], set: (v) => p.updateDevilFish('filterSelect', parseInt(v)) },
      toggle('Korg Filter On', undefined, df?.korgEnabled ?? false, (v) => p.updateDevilFish('korgEnabled', v)),
      dfKnob('Korg Bite', 'korgBite', 0),
      dfKnob('Korg Clip', 'korgClip', 0),
      dfKnob('Korg Cross Modulation', 'korgCrossmod', 0),
      dfKnob('Korg Q-Sag', 'korgQSag', 0),
      dfKnob('Korg Sharp', 'korgSharpness', 0),
      { ...dfKnob('Korg Stiff', 'korgStiffness', 0), key: undefined, param: undefined },
      { ...dfKnob('Korg Warm', 'korgWarmth', 0), key: undefined, param: undefined },
      { ...dfKnob('Korg Filter FM', 'korgFilterFm', 0), key: undefined, param: undefined },
    ],
    lfo: [
      toggle('LFO On', undefined, config.lfo?.enabled ?? false, (v) => p.updateLfo({ enabled: v })),
      { kind: 'buttons', label: 'Wave', value: String(config.lfo?.waveform), options: ['Triangle', 'Saw Up', 'Saw Down', 'Square', 'Sample and Hold', 'Noise'].map((label, w) => ({ value: String(w), label })), set: (v) => p.updateLfo({ enabled: true, waveform: parseInt(v) }) },
      lfo('Rate', 'rate', (v) => { const r = LFO_RATE_MIN * Math.pow(LFO_RATE_MAX / LFO_RATE_MIN, v); return r >= 10 ? r.toFixed(1) + 'Hz' : r.toFixed(2) + 'Hz'; }),
      lfo('Contour', 'contour', pct, { min: -1, bipolar: true }),
      lfo('Pulse Width Modulation', 'pwmDepth'),
      lfo('Pitch', 'pitchDepth', (v) => '+' + Math.round(v * 12) + ' semi'),
      lfo('Filter', 'filterDepth', (v) => '+' + (v * 2).toFixed(1) + ' oct'),
      lfo('Tension', 'stiffDepth'),
    ],
    devilfish: [
      dfKnob('Filter FM', 'filterFmDepth', 0),
      dfKnob('Filter Tracking', 'filterTracking', 0),
      knob('Slide', 'slideTime', config.slide?.time ?? 0.17, 0.17, p.updateSlide, (v) => Math.round(SLIDE_MIN * Math.pow(SLIDE_MAX / SLIDE_MIN, v)) + ' ms'),
      { kind: 'buttons', label: 'Slide Curve', value: config.slide?.mode ?? '', options: [{ value: 'linear', label: 'Linear' }, { value: 'exponential', label: 'Exponential' }], set: (v) => p.updateSlideMode(v as 'linear' | 'exponential') },
      dfKnob('Soft Attack', 'softAttack', 0, undefined, attackMs),
      { ...dfKnob('Accent Attack', 'accentAttack', 0, undefined, attackMs), key: undefined, param: undefined },
      dfKnob('Normal Decay', 'normalDecay', 0.5, undefined, decayMs),
      dfKnob('Accent Decay', 'accentDecay', 0.5, undefined, decayMs),
      dfKnob('Accent Soft Attack', 'accentSoftAttack', 0.5),
      dfKnob('Volume Envelope Decay', 'vegDecay', 0.5, undefined, (v) => Math.round(16 + v * 2984) + ' ms'),
      dfKnob('Volume Envelope Sustain', 'vegSustain', 0),
      dfKnob('Ensemble', 'ensembleAmount', 0),
      toggle('Accent Sweep', 'accentSweepEnabled', df?.accentSweepEnabled ?? true, (v) => p.updateDevilFish('accentSweepEnabled', v)),
      toggle('High Resonance', 'highResonance', df?.highResonance ?? false, (v) => p.updateDevilFish('highResonance', v)),
      toggle('Tempo Relative', undefined, config.tempoRelative ?? false, (v) => onChange({ tempoRelative: v })),
      { kind: 'select', label: 'Speed', key: 'sweepSpeed', value: df?.sweepSpeed ?? 'normal', options: [{ value: 'fast', label: 'Fast' }, { value: 'normal', label: 'Normal' }, { value: 'slow', label: 'Slow' }], set: (v) => p.updateDevilFish('sweepSpeed', v) },
      { kind: 'select', label: 'Muffler', key: 'muffler', value: df?.muffler ?? 'off', options: [{ value: 'off', label: 'Off' }, { value: 'soft', label: 'Soft' }, { value: 'hard', label: 'Hard' }, ...(isBuzz3o3 ? [] : [{ value: 'dark', label: 'Dark' }, { value: 'mid', label: 'Mid' }, { value: 'bright', label: 'Bright' }])], set: (v) => p.updateDevilFish('muffler', v) },
      { kind: 'select', label: 'Oversampling', value: String(df?.oversamplingOrder ?? 2), options: [{ value: '0', label: 'None' }, { value: '1', label: '2x' }, { value: '2', label: '4x' }, { value: '3', label: '8x' }, { value: '4', label: '16x' }], set: (v) => p.updateDevilFish('oversamplingOrder', parseInt(v)) },
    ],
    fx: [
      { kind: 'buttons', label: 'Dimension Mode', value: String(chorusMode), options: ['Off', '1', '2', '3', '4'].map((label, m) => ({ value: String(m), label })), set: (v) => p.updateChorus({ mode: parseInt(v), enabled: parseInt(v) > 0 }) },
      knob('Dimension Mix', undefined, config.chorus?.mix ?? 0.5, undefined, (v) => p.updateChorus({ mix: v }), pct, { param: p.pk('chorusMix'), step: 0.01 }),
      toggle('Phaser On', undefined, config.phaser?.enabled ?? false, (v) => p.updatePhaser('enabled', v)),
      knob('Phaser Rate', undefined, config.phaser?.rate ?? 50, undefined, (v) => p.updatePhaser('rate', v), (v) => `${Math.round(v)}`, { param: 'phaserRate', max: 100, step: 1 }),
      knob('Phaser Depth', undefined, config.phaser?.depth ?? 70, undefined, (v) => p.updatePhaser('depth', v), whole, { param: 'phaserWidth', max: 100, step: 1 }),
      knob('Phaser Feedback', undefined, config.phaser?.feedback ?? 0, undefined, (v) => p.updatePhaser('feedback', v), whole, { param: 'phaserFeedback', max: 100, step: 1 }),
      knob('Phaser Mix', undefined, config.phaser?.mix ?? 0, undefined, (v) => p.updatePhaser('mix', v), whole, { param: 'phaserMix', max: 100, step: 1 }),
      knob('Delay Time', undefined, config.delay?.time ?? 3, undefined, (v) => p.updateDelay('time', v), (v) => `${v} 16ths`, { param: 'delayTime', max: 16, step: 1 }),
      knob('Delay Feedback', undefined, config.delay?.feedback ?? 0.3, undefined, (v) => p.updateDelay('feedback', v), pct, { param: 'delayFeedback', step: 0.01 }),
      knob('Delay Tone', undefined, config.delay?.tone ?? 0.5, undefined, (v) => p.updateDelay('tone', v), (v) => v < 0.4 ? 'LP' : v > 0.6 ? 'HP' : 'Bypass', { param: 'delayTone', step: 0.01 }),
      knob('Delay Mix', undefined, config.delay?.mix ?? 0, undefined, (v) => p.updateDelay('mix', v), pct, { param: 'delayMix', step: 0.01 }),
      knob('Delay Spread', undefined, config.delay?.stereo ?? 0.75, undefined, (v) => p.updateDelay('stereo', v), pct, { param: 'delaySpread', step: 0.01 }),
      knob('Overdrive Amount', undefined, config.overdrive?.amount ?? 0, undefined, (v) => p.updateOverdrive('amount', v), whole, { max: 100, step: 1 }),
      knob('Overdrive Dry / Wet', undefined, config.overdrive?.dryWet ?? 100, undefined, (v) => p.updateOverdrive('dryWet', v), whole, { max: 100, step: 1 }),
      knob('Overdrive Model', undefined, config.overdrive?.modelIndex ?? 0, undefined, (v) => p.updateOverdrive('modelIndex', v), (v) => (v >= 1 ? 'RAT' : 'Soft'), { step: 1 }),
    ],
  };
}

const FIELD_LABEL = 'text-[10px] text-text-secondary text-center leading-tight';
const SELECT = 'w-full min-h-[44px] bg-dark-bgTertiary border border-dark-borderLight rounded text-text-primary text-[11px] px-2';

export const DB303ControlView: React.FC<{ control: DB303PhoneControl; off: DB303Panel['off'] }> = ({ control: c, off }) => {
  const disabled = c.kind === 'select' && c.never ? false : off(c.key);
  switch (c.kind) {
    case 'knob':
      return <Knob disabled={disabled} paramKey={c.param} value={c.value} min={c.min} max={c.max} step={c.step} defaultValue={c.def} bipolar={c.bipolar}
        onChange={c.set} label={c.label} size="md" tone={c.key ? tb303KnobTone(c.key) : undefined} formatValue={c.fmt} />;
    case 'toggle':
      return <div className="flex flex-col items-center justify-end"><Toggle disabled={disabled} label={c.label} value={c.value} onChange={c.set} /></div>;
    case 'select':
      return (
        <label className="col-span-2 flex flex-col gap-1">
          <span className={FIELD_LABEL}>{c.label}</span>
          <CustomSelect disabled={disabled} value={c.value} onChange={c.set} options={c.options} placeholder={c.placeholder} title={c.label} className={SELECT} />
        </label>
      );
    case 'buttons':
      return (
        <div role="group" aria-label={c.label} className="col-span-4 flex flex-col gap-1">
          <span className={FIELD_LABEL}>{c.label}</span>
          <div className="flex flex-wrap justify-center gap-1">
            {c.options.map((o) => (
              <Button key={o.value} variant={c.value === o.value ? 'primary' : 'default'} size="sm" aria-pressed={c.value === o.value} disabled={disabled}
                onClick={() => c.set(o.value)} className="min-h-[44px] flex-1 font-normal">{o.label}</Button>
            ))}
          </div>
        </div>
      );
  }
};

// Knob labels wrap under the knob (full English words are longer than the desktop print).
const GRID = 'grid grid-cols-4 gap-x-1 gap-y-3 justify-items-center items-end [&>*]:min-w-0 [&_.knob-label]:whitespace-normal [&_.knob-label]:text-center [&_.knob-label]:leading-tight';
const SECTION = 'rounded bg-dark-bgSecondary border border-dark-border p-2';

export const DB303PhonePanel: React.FC<DB303PanelProps> = memo((props) => {
  const p = useDB303Panel(props);
  const { title, instrumentId, headerActions, isBuzz3o3 = false } = props;
  const controls = db303PhoneControls(p, props);
  const { tabs, tab } = db303Tabs(DB303_PHONE_TABS.filter((t) => !(isBuzz3o3 && (t.id === 'lfo' || t.id === 'fx'))), controls, p.effectiveTab);
  const grid = (section: DB303PhoneSection) => controls[section].map((c) => <DB303ControlView key={c.label} control={c} off={p.off} />);

  return (
    <div className="db303-phone w-full flex flex-col gap-2 p-2 bg-dark-bg text-text-primary select-none" data-db303-phone>
      <div className="flex items-center gap-2">
        <span className="text-sm font-medium">{title ?? ((p.config.engineType ?? 'db303') === 'jc303' ? 'JC-303' : 'DB-303')}</span>
        {headerActions && <div className="ml-auto flex items-center gap-1">{headerActions}</div>}
      </div>
      <div className="grid grid-cols-4 gap-x-2" data-section="header">{grid('header')}</div>
      {instrumentId !== undefined && (
        <div className="rounded border border-dark-border overflow-hidden pointer-events-none"><DB303Scope config={p.config} instrumentId={instrumentId} /></div>
      )}
      <div className={`${SECTION} ${GRID}`} data-section="classic">{grid('classic')}</div>
      {tab && <>
        <div role="tablist" className="grid grid-cols-3 gap-1">
          {tabs.map((t) => (
            <Button key={t.id} role="tab" aria-selected={tab === t.id} variant={tab === t.id ? 'primary' : 'default'}
              onClick={() => p.setActiveTab(t.id)} className="min-h-[44px] font-normal">{t.label}</Button>
          ))}
        </div>
        <div role="tabpanel" className={`${SECTION} ${GRID}`} data-section={tab}>{grid(tab)}</div>
      </>}
    </div>
  );
});
DB303PhonePanel.displayName = 'DB303PhonePanel';

/**
 * DOMSynthPanel — generic synth control panel driven by a layout descriptor.
 * Renders SynthPanelLayout descriptors as React DOM controls styled like effect pedals.
 * Used for synths that have declarative layouts but no dedicated *Controls component.
 */

import React, { useCallback, useRef, useEffect, useState } from 'react';
import { deepGet, deepSet } from './configPath';
import { Knob } from '@components/controls/Knob';
import { CustomSelect } from '@components/common/CustomSelect';
import type { SynthPanelLayout, SectionDescriptor, ControlDescriptor } from '@/types/synthPanel';
import { CurveCanvas, type ResolvedCurve } from '../curves/CurveCanvas';
import { KNOB_GRID_FONT, SELECT_WIDTH, TOGGLE_CELL, knobCellCss, sectionFlexBasis } from './synthPanelSizing';
import { Button } from '../../ui/Button';
import { BADGE_ALPHA, themeHue } from '../../ui/controlColor';
import { useKnobLanes } from '@hooks/useInstrumentModulators';
import { KnobModulation } from '../modulation/KnobModulation';
type ModulationTarget = NonNullable<ReturnType<ReturnType<typeof useKnobLanes>>>;

interface DOMSynthPanelProps {
  layout: SynthPanelLayout;
  config: Record<string, unknown>;
  onChange: (updates: Record<string, unknown>) => void;
  /** The edited instrument's id: curve markers follow that instrument's live voice. */
  instrumentId?: number;
}

// ─── Enclosure color system (matches effect pedal styling) ─────────────────
interface EnclosureColors { bg: string; bgEnd: string; accent: string; border: string }

// Section accent colors — cycling palette for visual variety
const SECTION_ACCENTS = [
  '#22d3ee', // cyan
  '#a78bfa', // violet
  '#f59e0b', // amber
  '#ec4899', // pink
  '#10b981', // emerald
  '#f97316', // orange
  '#3b82f6', // blue
  '#ef4444', // red
];

// eslint-disable-next-line react-refresh/only-export-components
export function getSynthEnclosure(synthName: string): EnclosureColors {
  const name = synthName.toLowerCase();
  if (name.includes('bass') || name.includes('wobble'))
    return { bg: '#1a0a22', bgEnd: '#100618', accent: '#a855f7', border: 'var(--color-border)' };
  if (name.includes('drum') || name.includes('808') || name.includes('membrane'))
    return { bg: '#2a1008', bgEnd: '#1a0a04', accent: '#ef4444', border: 'var(--color-warning)' };
  if (name.includes('fm') || name.includes('dx') || name.includes('dexed'))
    return { bg: '#081420', bgEnd: '#040e18', accent: '#22d3ee', border: 'var(--color-border)' };
  if (name.includes('pad') || name.includes('ambient') || name.includes('space'))
    return { bg: '#0e0a20', bgEnd: '#080618', accent: '#6366f1', border: 'var(--color-border)' };
  if (name.includes('lead') || name.includes('mono'))
    return { bg: '#200a18', bgEnd: '#180614', accent: '#ec4899', border: 'var(--color-border)' };
  if (name.includes('organ') || name.includes('piano') || name.includes('key'))
    return { bg: '#081a0a', bgEnd: '#041204', accent: '#10b981', border: 'var(--color-border)' };
  if (name.includes('pluck') || name.includes('string') || name.includes('guitar'))
    return { bg: '#201408', bgEnd: '#180e04', accent: '#f59e0b', border: 'var(--color-border)' };
  if (name.includes('noise') || name.includes('metal'))
    return { bg: '#141414', bgEnd: '#0a0a0a', accent: '#94a3b8', border: 'var(--color-border)' };
  // Default — deep purple
  return { bg: '#120a1a', bgEnd: '#0a0612', accent: '#8b5cf6', border: 'var(--color-border)' };
}

const ENCLOSURE_SHADOW = [
  '0 6px 16px rgba(0,0,0,0.5)',
  '0 2px 4px rgba(0,0,0,0.7)',
  'inset 0 1px 0 rgba(255,255,255,0.06)',
  'inset 0 -1px 0 rgba(0,0,0,0.4)',
].join(', ');

/**
 * How a layout's controls read and write the instrument: the key path, the stored value, the write and the
 * modulation lane. Shared by this panel and the drawn one (hardware/GenericHardware), so both edit the same state.
 */
// eslint-disable-next-line react-refresh/only-export-components
export function useLayoutParams(
  layout: SynthPanelLayout,
  config: Record<string, unknown>,
  onChange: (updates: Record<string, unknown>) => void,
  instrumentId?: number,
) {
  const configRef = useRef(config);
  useEffect(() => { configRef.current = config; });

  const resolveKey = (key: string): string => {
    if (key.startsWith('~')) return key.slice(1);
    return layout.configKey ? `${layout.configKey}.${key}` : key;
  };

  const updateParam = useCallback((key: string, value: unknown) => {
    const full = resolveKey(key);
    const parts = full.split('.');
    if (parts.length === 1) {
      onChange({ [parts[0]]: value });
    } else {
      const [root, ...rest] = parts;
      const newRoot = deepSet(configRef.current[root], rest, value);
      // A second edit before the next render builds on this one.
      configRef.current = { ...configRef.current, [root]: newRoot };
      onChange({ [root]: newRoot });
    }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [onChange, layout.configKey]);

  const getValue = (key: string): unknown => deepGet(config, resolveKey(key));

  // The lane name of a knob, when macros and modulators can move it: such a knob carries a travel bar.
  const laneAt = useKnobLanes(instrumentId);
  const laneOf = (key: string): ModulationTarget | null => laneAt(resolveKey(key));
  return { getValue, updateParam, laneOf };
}

export const DOMSynthPanel: React.FC<DOMSynthPanelProps> = ({ layout, config, onChange, instrumentId }) => {
  const { getValue, updateParam, laneOf } = useLayoutParams(layout, config, onChange, instrumentId);
  const [activeTab, setActiveTab] = useState(layout.tabs?.[0]?.id ?? '');
  const enc = getSynthEnclosure(layout.name);

  // Get sections for current view
  const sections: SectionDescriptor[] = layout.tabs
    ? (layout.tabs.find((t: { id: string; label: string; sections: SectionDescriptor[] }) => t.id === activeTab)?.sections ?? layout.tabs[0]?.sections ?? [])
    : (layout.sections ?? []);

  const sectionBases = sections.map(sectionFlexBasis);

  return (
    <div
      className="synth-editor-container rounded-xl overflow-hidden select-none"
      style={{
        // The panel is as tall as its sections. synth-editor-container says height 100%, which clips the sections
        // below the first rows whenever the parent has a fixed height; the parent scrolls instead.
        height: 'auto',
        flexShrink: 0, // in a flex column, overflow hidden lets the panel shrink to the space left and clip its bottom
        background: `linear-gradient(170deg, ${enc.bg} 0%, ${enc.bgEnd} 100%)`,
        border: `2px solid ${enc.border}`,
        boxShadow: ENCLOSURE_SHADOW,
      }}
    >
      {/* Header */}
      <div
        className="px-4 py-2.5 flex items-center gap-3"
        style={{
          background: 'linear-gradient(180deg, rgba(255,255,255,0.04) 0%, transparent 100%)',
          borderBottom: `1px solid ${enc.border}`,
        }}
      >
        <div
          data-ui="swatch" className="w-7 h-7 rounded-lg flex items-center justify-center text-[11px] font-black"
          style={{
            background: `color-mix(in srgb, ${themeHue(enc.accent)} ${BADGE_ALPHA.bg * 100}%, transparent)`,
            border: `1px solid color-mix(in srgb, ${themeHue(enc.accent)} ${BADGE_ALPHA.border * 100}%, transparent)`,
            color: themeHue(enc.accent),
          }}
        >
          ♪
        </div>
        <div className="flex-1 min-w-0">
          <div className="text-sm font-black text-text-primary tracking-wide truncate">{layout.name}</div>
        </div>
        {/* LED */}
        <div
          data-ui="swatch" className="w-2 h-2 rounded-full flex-shrink-0"
          style={{
            backgroundColor: 'var(--color-success)',
            boxShadow: '0 0 4px 1px rgba(34,255,68,0.5), 0 0 10px 3px rgba(34,255,68,0.15)',
          }}
        />
      </div>

      {/* Tab bar */}
      {layout.tabs && layout.tabs.length > 1 && (
        <div className="flex gap-0 border-b" style={{ borderColor: enc.border }}>
          {layout.tabs.map((tab: { id: string; label: string; sections: SectionDescriptor[] }) => (
            <Button variant="default" size="sm"
              key={tab.id}
              onClick={() => setActiveTab(tab.id)}
              role="tab"
              aria-selected={activeTab === tab.id}
              className={`flex-1 px-3 py-1.5 text-[10px] uppercase tracking-wider transition-colors border-b-2 ${
                activeTab === tab.id
                  ? 'border-accent-primary text-accent-primary bg-dark-bgSecondary'
                  : 'border-transparent text-text-muted hover:text-text-secondary'
              }`}
            >
              {tab.label}
            </Button>
          ))}
        </div>
      )}

      {/* Sections — flex-wrap, each section sized to its knob content */}
      <div data-editor-sections className="p-3 flex flex-wrap gap-3">
        {sections.map((section, sIdx) => (
          <DOMSynthSection
            key={`${activeTab}-${sIdx}`}
            section={section}
            flexBasis={sectionBases[sIdx]}
            getValue={getValue}
            updateParam={updateParam}
            accent={SECTION_ACCENTS[sIdx % SECTION_ACCENTS.length]}
            enclosure={enc}
            instrumentId={instrumentId}
            laneOf={laneOf}
          />
        ))}
      </div>
    </div>
  );
};

// ─── Section renderer ──────────────────────────────────────────────────────

interface SectionProps {
  section: SectionDescriptor;
  flexBasis: number;
  getValue: (key: string) => unknown;
  updateParam: (key: string, value: unknown) => void;
  accent: string;
  enclosure: EnclosureColors;
  instrumentId?: number;
  laneOf: (key: string) => ModulationTarget | null;
}

const DOMSynthSection: React.FC<SectionProps> = ({ section, flexBasis, getValue, updateParam, accent, enclosure, instrumentId, laneOf }) => {
  const knobs = section.controls.filter((c: ControlDescriptor) => c.type === 'knob' || c.type === 'slider');
  const switches = section.controls.filter((c: ControlDescriptor) => c.type === 'toggle' || c.type === 'switch3way');
  const selects = section.controls.filter((c: ControlDescriptor) => c.type === 'select');
  // One track width for every knob of the section: the widest label decides, so the rows are columns too.
  const longestLabel = knobs.reduce((a, c) => (c.label.length > a.length ? c.label : a), '');

  return (
    <div
      className="rounded-lg p-3 backdrop-blur-sm bg-dark-bg/30"
      style={{
        flex: `1 1 ${flexBasis}px`,
        minWidth: flexBasis,
        border: `1px solid ${enclosure.border}`,
        boxShadow: 'inset 0 1px 0 rgba(255,255,255,0.03)',
      }}
    >
      {/* Section header with glowing dot */}
      <div className="flex items-center gap-2 mb-3">
        <div
          data-ui="swatch" className="w-1.5 h-4 rounded-full"
          style={{ backgroundColor: themeHue(accent) }}
        />
        <span data-section-title className="text-[10px] font-black uppercase tracking-[0.15em] text-text-primary">
          {section.label}
        </span>
      </div>

      {/* Curves: what this section's knobs do to the sound, redrawn as a knob moves */}
      {section.curves && section.curves.length > 0 && (
        <div className="flex flex-col gap-2 mb-3">
          {section.curves.map((curve) => {
            // A value the config does not hold (the tracker side panel passes the bare instrument) reads as 0, never NaN.
            const get = (key: string): number => { const n = Number(getValue(key)); return Number.isFinite(n) ? n : 0; };
            // getText reads '' for a key the config does not hold, which lets a curve tell "unset" from 0 (the DX7's sparse config).
            const getText = (key: string): string => String(getValue(key) ?? '');
            const resolved: ResolvedCurve = {
              ...curve,
              xDomain: typeof curve.xDomain === 'function' ? curve.xDomain(get, getText) : curve.xDomain,
              yDomain: typeof curve.yDomain === 'function' ? curve.yDomain(get, getText) : curve.yDomain,
            };
            return (
              <CurveCanvas key={curve.label} curve={resolved} series={curve.series(get, getText)} readout={curve.readout?.(get, getText)} accent={accent} get={get} instrumentId={instrumentId} />
            );
          })}
        </div>
      )}

      {/* Knobs + sliders — auto-sized columns, centered so they don't stretch */}
      {knobs.length > 0 && (
        <div
          className={`grid justify-center justify-items-center gap-2 ${KNOB_GRID_FONT}`}
          style={{ gridTemplateColumns: `repeat(auto-fill, ${knobCellCss(longestLabel)})` }}
        >
          {knobs.map((ctrl: ControlDescriptor) => (
            <DOMSynthControl
              key={ctrl.key}
              descriptor={ctrl}
              value={getValue(ctrl.key)}
              onChange={(v) => updateParam(ctrl.key, v)}
              accent={accent}
              instrumentId={instrumentId}
              lane={ctrl.type === 'knob' || ctrl.type === 'slider' ? laneOf(ctrl.key) : null}
            />
          ))}
        </div>
      )}

      {/* Toggles + switches: one grid, every cell the same size, so the buttons line up row to row and column to column */}
      {switches.length > 0 && (
        <div
          className="grid justify-center justify-items-center gap-x-2 gap-y-3 mt-3 pt-3"
          style={{ borderTop: `1px solid ${enclosure.border}`, gridTemplateColumns: `repeat(auto-fill, ${TOGGLE_CELL}px)` }}
        >
          {switches.map((ctrl: ControlDescriptor) => (
            <DOMSynthControl
              key={ctrl.key}
              descriptor={ctrl}
              value={getValue(ctrl.key)}
              onChange={(v) => updateParam(ctrl.key, v)}
              accent={accent}
            />
          ))}
        </div>
      )}

      {/* Selects: full-width rows of one size */}
      {selects.length > 0 && (
        <div
          className="grid gap-2 mt-3 pt-3"
          style={{ borderTop: `1px solid ${enclosure.border}`, gridTemplateColumns: `repeat(auto-fill, minmax(${SELECT_WIDTH}px, 1fr))` }}
        >
          {selects.map((ctrl: ControlDescriptor) => (
            <DOMSynthControl
              key={ctrl.key}
              descriptor={ctrl}
              value={getValue(ctrl.key)}
              onChange={(v) => updateParam(ctrl.key, v)}
              accent={accent}
            />
          ))}
        </div>
      )}
    </div>
  );
};

// ─── Control renderer ───────────────────────────────────────────────────────

interface ControlProps {
  descriptor: ControlDescriptor;
  value: unknown;
  onChange: (v: unknown) => void;
  accent: string;
  instrumentId?: number;
  /** Lane and name of a knob that macros and modulators can move. */
  lane?: ModulationTarget | null;
}

const DOMSynthControl: React.FC<ControlProps> = ({ descriptor, value, onChange, accent, instrumentId, lane }) => {
  switch (descriptor.type) {
    case 'knob': {
      const numVal = typeof value === 'number' ? value : (descriptor.defaultValue ?? 0.5);
      return (
        <div className="flex flex-col items-center" style={{ minWidth: knobCellCss(descriptor.label) }}>
          <Knob
            value={numVal}
            min={descriptor.min ?? 0}
            max={descriptor.max ?? 1}
            step={descriptor.step}
            defaultValue={descriptor.defaultValue}
            onChange={(v) => onChange(v)}
            label={descriptor.label}
            color={descriptor.color ?? accent}
            formatValue={descriptor.formatValue}
            modulationLane={lane?.parameter}
          />
          {lane && instrumentId !== undefined && <KnobModulation instrumentId={instrumentId} parameter={lane.parameter} name={lane.name} />}
        </div>
      );
    }

    case 'toggle': {
      const active = Boolean(value);
      return (
        <div className="flex flex-col items-center gap-1">
          <Button variant="default" size="sm"
            onClick={() => onChange(!active)}
            aria-pressed={active}
            data-ui="button"
            className={`w-14 py-1 text-[9px] uppercase tracking-wider rounded border transition-colors ${active ? 'bg-accent-primary text-text-inverse border-accent-primary' : 'bg-dark-bgTertiary text-text-muted border-dark-borderLight'}`}
          >
            {active ? (descriptor.labels?.[1] ?? 'ON') : (descriptor.labels?.[0] ?? 'OFF')}
          </Button>
          <div className="text-[8px] text-text-muted uppercase tracking-wider text-center leading-tight">{descriptor.label}</div>
        </div>
      );
    }

    case 'slider': {
      const numVal = typeof value === 'number' ? value : 0.5;
      const min = descriptor.min ?? 0;
      const max = descriptor.max ?? 1;
      return (
        <div className="flex flex-col items-center gap-1">
          <Knob value={numVal} min={min} max={max} step={(max - min) / 100} onChange={onChange} size="sm" hideValue modulationLane={lane?.parameter} />
          <div className="text-[8px] text-text-muted uppercase tracking-wider">{descriptor.label}</div>
        </div>
      );
    }

    case 'switch3way': {
      const numVal = (typeof value === 'number' ? value : 0) as 0 | 1 | 2;
      return (
        <div className="flex flex-col items-center gap-1">
          <div className="flex gap-px rounded overflow-hidden border border-dark-borderLight">
            {descriptor.labels.map((label: string, i: number) => (
              <Button variant="default" size="sm"
                key={i}
                onClick={() => onChange(i)}
                aria-pressed={numVal === i}
                data-ui="button"
                className={`px-2 py-0.5 text-[8px] uppercase tracking-wider transition-colors ${numVal === i ? 'bg-accent-primary text-text-inverse' : 'bg-dark-bgTertiary text-text-muted'}`}
              >
                {label}
              </Button>
            ))}
          </div>
          <div className="text-[8px] text-text-muted uppercase tracking-wider">{descriptor.label}</div>
        </div>
      );
    }

    case 'select': {
      const strVal = String(value ?? (typeof descriptor.options[0]?.value === 'number' ? 0 : ''));
      return (
        <div className="flex flex-col gap-1">
          <div className="text-[8px] text-text-muted uppercase tracking-wider">{descriptor.label}</div>
          <CustomSelect
            value={strVal}
            onChange={(v) => onChange(descriptor.options.find((opt) => String(opt.value) === v)?.value ?? v)}
            options={descriptor.options.map((opt) => ({ value: String(opt.value), label: opt.label }))}
            className="px-2 py-1 text-[10px] rounded border transition-colors focus:outline-none"
            style={{
              background: 'rgba(0,0,0,0.3)',
              borderColor: 'rgba(255,255,255,0.1)',
              color: 'var(--color-text)',
            }}
          />
        </div>
      );
    }

    default:
      return null;
  }
};

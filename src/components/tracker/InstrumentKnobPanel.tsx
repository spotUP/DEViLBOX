/**
 * InstrumentKnobPanel — Unified synth parameter panel that follows the cursor channel.
 * Replaces the old TB303KnobPanel + SCKnobPanel: shows appropriate controls
 * based on the instrument assigned to the channel under the cursor.
 *
 * - TB303 → Full JC303StyledKnobPanel (hardware UI)
 * - SuperCollider → SC parameter sliders
 * - Other synths → Generic oscillator/envelope/filter knobs
 */

import { effectDisplayName } from '@constants/unifiedEffects';
import React, { useCallback, useRef, memo, useState, useMemo, Suspense, lazy } from 'react';
import { useInstrumentStore, useUIStore, useMIDIStore } from '@stores';
import { useAudioStore } from '@stores/useAudioStore';
import { useShallow } from 'zustand/react/shallow';
import { ChevronDown, ChevronUp, ChevronLeft, ChevronRight, Plus } from 'lucide-react';
import { Button } from '@components/ui/Button';
import { Badge } from '@components/ui/Badge';
import { themeHue } from '@components/ui/controlColor';
import { JC303_PANEL_HEIGHT } from '@components/instruments/controls/JC303StyledKnobPanel';
import { DB303ResponsivePanel } from '@components/instruments/controls/DB303ResponsivePanel';
import { WithAcidSteps } from '@components/instruments/hardware/AcidStepRow';
import { usePhonePortrait } from '@hooks/useBreakpoint';
import { ShownEffectContext } from '@hooks/useFrameGate';
import { ScrollLockContainer } from '@components/ui/ScrollLockContainer';
import { Knob } from '@components/controls/Knob';
import { resolveParamKey } from '@components/controls/resolveParamKey';
import { SynthControlsRouter } from './SynthControlsRouter';
import { FormatDocsHelp } from '@components/instruments/shared/FormatDocsHelp';
import { AssignableKnobs } from '@components/instruments/modulation/AssignableKnobs';
import { getInstrumentSynthInfo } from '@constants/synthCategories';
import { isMAMEChipType } from '@constants/chipParameters';
import { SynthRegistry } from '@engine/registry/SynthRegistry';
import { lemusTableOf } from '@engine/lemus/lemusMachines';
import { PresetDropdown } from '@components/instruments/presets/PresetDropdown';
import { rebuildStoredEffects } from '@components/instruments/presets/rebuildStoredEffects';
import { useSongCapabilities } from '@hooks/useSongCapabilities';
import type { TB303Config, EffectConfig, InstrumentConfig, SynthType } from '@typedefs/instrument';
import type { InstrumentEffectsPanelHandle } from '@components/effects/InstrumentEffectsPanel';
import type { MasterEffectsPanelHandle } from '@components/effects/MasterEffectsPanel';
import { RevealHold } from '@lib/startup/revealGate';

// Lazy-load FX panels (heavy: DnD kit, visual effect editors, etc.)
const InstrumentEffectsPanel = lazy(() =>
  import('@components/effects/InstrumentEffectsPanel').then((m) => ({ default: m.InstrumentEffectsPanel }))
);
const MasterEffectsPanel = lazy(() =>
  import('@components/effects/MasterEffectsPanel').then((m) => ({ default: m.MasterEffectsPanel }))
);

// Synth types that have the full JC303 hardware UI
const TB303_TYPES: SynthType[] = ['TB303'];
/** Beside the MAME chips: synths whose strip header holds the preset dropdown. */
const PRESET_HEADER_TYPES: SynthType[] = ['TB303', 'PinkTrombone', 'DX7'];

// Synth types that use the SC parameter slider panel
const SC_TYPES: SynthType[] = ['SuperCollider'];

// Height constants
const COLLAPSED_HEIGHT = 40;
const SECTION_HEADER_HEIGHT = 24;
// Step keys with their buttons on two lines, as in the column of a 1440 px window. A wider column gives the rest to the panel.
const ACID_STEPS_HEIGHT = 110;
// Panel height plus its py-2 wrapper, the section header and the step keys.
const TB303_EXPANDED_HEIGHT = JC303_PANEL_HEIGHT + 32 + ACID_STEPS_HEIGHT;

// ─── Tabbed FX Pane ──────────────────────────────────────────────────────────
// Shows one effect at a time with tab buttons when there are multiple effects
export const TabbedFxPane: React.FC<{
  effects: EffectConfig[];
  children: React.ReactNode;
}> = ({ effects, children }) => {
  const [selectedIdx, setSelectedIdx] = useState(0);
  const contentRef = useRef<HTMLDivElement>(null);
  const safeIdx = Math.min(selectedIdx, Math.max(0, effects.length - 1));

  // Hide all effect items except the selected one
  React.useEffect(() => {
    // One effect runs too: it may be the card a second tab had hidden.
    if (!contentRef.current || effects.length === 0) return;

    const applyVisibility = () => {
      if (!contentRef.current) return;
      // Only the chain lists (marked data-fx-chain), never the effect picker or other scroll areas.
      const containers = contentRef.current.querySelectorAll('[data-fx-chain]');
      containers.forEach(container => {
        const items = Array.from(container.children) as HTMLElement[];
        items.forEach((item, i) => {
          item.style.display = i === safeIdx ? '' : 'none';
        });
      });
    };

    applyVisibility();

    // Re-apply when lazy content loads (Suspense resolves)
    const observer = new MutationObserver(applyVisibility);
    observer.observe(contentRef.current, { childList: true, subtree: true });
    return () => observer.disconnect();
  }, [safeIdx, effects.length, effects]);

  return (
    <div className="flex flex-col flex-1 min-h-0">
      {/* Tab bar. shrink-0: .btn-sm has a 20px min-width, so a shrinking tab gets narrower than its text. */}
      {effects.length > 1 && <div data-fx-tabs className="flex flex-wrap gap-0.5 px-2 pt-1 pb-0 flex-shrink-0">
        {effects.map((fx, i) => (
          <Button variant="default" size="sm"
            key={fx.id}
            onClick={() => setSelectedIdx(i)}
            className={`shrink-0 px-2 py-0.5 rounded-t transition-colors whitespace-nowrap ${
              i === safeIdx
                ? 'bg-dark-bgTertiary text-accent-highlight border border-b-0 border-dark-border'
                : 'text-text-muted hover:text-text-secondary'
            }`}
          >
            {effectDisplayName(fx)}
          </Button>
        ))}
      </div>}
      {/* Content. Scrolls here: with a 303 the panel has a fixed height and clips. */}
      <div ref={contentRef} data-fx-scroll className="flex-1 min-h-0 overflow-auto">
        <ShownEffectContext.Provider value={effects[safeIdx]?.id ?? null}>{children}</ShownEffectContext.Provider>
      </div>
    </div>
  );
};

// ─── Generic Synth Knobs ─────────────────────────────────────────────────────
// Shows oscillator, envelope, filter knobs for Tone.js-based synths
const PEDAL_SHADOW = '0 6px 16px rgba(0,0,0,0.5), 0 2px 4px rgba(0,0,0,0.7), inset 0 1px 0 rgba(255,255,255,0.06), inset 0 -1px 0 rgba(0,0,0,0.4)';

const GenericSynthKnobs: React.FC<{
  instrument: InstrumentConfig;
  onUpdate: (updates: Partial<InstrumentConfig>) => void;
}> = memo(({ instrument, onUpdate }) => {
  const osc = instrument.oscillator;
  const env = instrument.envelope;
  const filter = instrument.filter;
  const filterEnv = instrument.filterEnvelope;

  const updateOsc = useCallback((key: string, value: number | string) => {
    onUpdate({ oscillator: { ...instrument.oscillator!, [key]: value } });
  }, [instrument.oscillator, onUpdate]);

  const updateEnv = useCallback((key: string, value: number) => {
    onUpdate({ envelope: { ...instrument.envelope!, [key]: value } });
  }, [instrument.envelope, onUpdate]);

  const updateFilter = useCallback((key: string, value: number) => {
    onUpdate({ filter: { ...instrument.filter!, [key]: value } });
  }, [instrument.filter, onUpdate]);

  const updateFilterEnv = useCallback((key: string, value: number) => {
    onUpdate({ filterEnvelope: { ...instrument.filterEnvelope!, [key]: value } });
  }, [instrument.filterEnvelope, onUpdate]);

  const hasOsc = !!osc;
  // Hide groups the song's format cannot use; an out-of-family instrument keeps its full editor (plan answer 7).
  const caps = useSongCapabilities();
  const gated = caps.instrumentFits(instrument.synthType);
  const hasEnv = !!env && (!gated || caps.has('envelopes'));
  const hasFilter = !!filter && (!gated || caps.has('filter'));
  const hasFilterEnv = !!filterEnv && (!gated || caps.has('filter'));

  if (!hasOsc && !hasEnv && !hasFilter) {
    return (
      <div className="flex items-center justify-center h-full text-text-muted text-xs">
        No editable parameters for {getInstrumentSynthInfo(instrument).name}
      </div>
    );
  }

  // Section config: label, color, bg tints
  const sections: { show: boolean; label: string; accent: string; bg: string; bgEnd: string; border: string; content: React.ReactNode }[] = [
    {
      show: hasOsc,
      label: 'Oscillator', accent: '#22d3ee', bg: 'var(--color-bg-secondary)', bgEnd: 'var(--color-bg)', border: `color-mix(in srgb, ${themeHue('#22d3ee')} 30%, var(--color-border))`,
      content: (
        <div className="flex items-end gap-3">
          <Knob paramKey={resolveParamKey(instrument.synthType, 'oscillator.detune')} value={osc?.detune ?? 0} min={-100} max={100} onChange={(v) => updateOsc('detune', v)} label="Detune" color="#22d3ee" size="sm" formatValue={(v) => `${Math.round(v)}¢`} />
        </div>
      ),
    },
    {
      show: hasEnv,
      label: 'Envelope', accent: '#4ade80', bg: 'var(--color-bg-secondary)', bgEnd: 'var(--color-bg)', border: `color-mix(in srgb, ${themeHue('#4ade80')} 30%, var(--color-border))`,
      content: (
        <div className="flex items-end gap-3">
          <Knob paramKey={resolveParamKey(instrument.synthType, 'envelope.attack')} value={env?.attack ?? 10} min={0} max={2000} onChange={(v) => updateEnv('attack', v)} label="Attack" color="#4ade80" size="sm" formatValue={(v) => v >= 1000 ? `${(v / 1000).toFixed(1)}s` : `${Math.round(v)}ms`} />
          <Knob paramKey={resolveParamKey(instrument.synthType, 'envelope.decay')} value={env?.decay ?? 100} min={0} max={2000} onChange={(v) => updateEnv('decay', v)} label="Decay" color="#4ade80" size="sm" formatValue={(v) => v >= 1000 ? `${(v / 1000).toFixed(1)}s` : `${Math.round(v)}ms`} />
          <Knob paramKey={resolveParamKey(instrument.synthType, 'envelope.sustain')} value={env?.sustain ?? 70} min={0} max={100} onChange={(v) => updateEnv('sustain', v)} label="Sustain" color="#4ade80" size="sm" formatValue={(v) => `${Math.round(v)}%`} />
          <Knob paramKey={resolveParamKey(instrument.synthType, 'envelope.release')} value={env?.release ?? 200} min={0} max={5000} onChange={(v) => updateEnv('release', v)} label="Release" color="#4ade80" size="sm" formatValue={(v) => v >= 1000 ? `${(v / 1000).toFixed(1)}s` : `${Math.round(v)}ms`} />
        </div>
      ),
    },
    {
      show: hasFilter,
      label: 'Filter', accent: '#fb923c', bg: 'var(--color-bg-secondary)', bgEnd: 'var(--color-bg)', border: `color-mix(in srgb, ${themeHue('#fb923c')} 30%, var(--color-border))`,
      content: (
        <div className="flex items-end gap-3">
          <Knob paramKey={resolveParamKey(instrument.synthType, 'filter.frequency')} value={filter?.frequency ?? 2000} min={20} max={20000} logarithmic onChange={(v) => updateFilter('frequency', v)} label="Cutoff" color="#fb923c" size="sm" formatValue={(v) => v >= 1000 ? `${(v / 1000).toFixed(1)}k` : `${Math.round(v)}`} />
          <Knob paramKey={resolveParamKey(instrument.synthType, 'filter.Q')} value={filter?.Q ?? 1} min={0} max={100} onChange={(v) => updateFilter('Q', v)} label="Resonance" color="#fb923c" size="sm" formatValue={(v) => v.toFixed(1)} />
        </div>
      ),
    },
    {
      show: hasFilterEnv,
      label: 'Filter Env', accent: '#c084fc', bg: 'var(--color-bg-secondary)', bgEnd: 'var(--color-bg)', border: `color-mix(in srgb, ${themeHue('#c084fc')} 30%, var(--color-border))`,
      content: (
        <div className="flex items-end gap-3">
          <Knob paramKey={resolveParamKey(instrument.synthType, 'filterEnvelope.octaves')} value={filterEnv?.octaves ?? 2} min={0} max={8} onChange={(v) => updateFilterEnv('octaves', v)} label="Amount" color="#c084fc" size="sm" formatValue={(v) => v.toFixed(1)} />
          <Knob paramKey={resolveParamKey(instrument.synthType, 'filterEnvelope.attack')} value={filterEnv?.attack ?? 10} min={0} max={2000} onChange={(v) => updateFilterEnv('attack', v)} label="Attack" color="#c084fc" size="sm" formatValue={(v) => v >= 1000 ? `${(v / 1000).toFixed(1)}s` : `${Math.round(v)}ms`} />
          <Knob paramKey={resolveParamKey(instrument.synthType, 'filterEnvelope.decay')} value={filterEnv?.decay ?? 200} min={0} max={2000} onChange={(v) => updateFilterEnv('decay', v)} label="Decay" color="#c084fc" size="sm" formatValue={(v) => v >= 1000 ? `${(v / 1000).toFixed(1)}s` : `${Math.round(v)}ms`} />
        </div>
      ),
    },
  ];

  return (
    <div className="flex items-start gap-3 px-3 py-3 overflow-x-auto">
      {sections.filter(s => s.show).map((s) => (
        <div
          key={s.label}
          className="rounded-xl overflow-hidden flex-shrink-0"
          style={{
            background: `linear-gradient(170deg, ${s.bg} 0%, ${s.bgEnd} 100%)`,
            border: `2px solid ${s.border}`,
            boxShadow: PEDAL_SHADOW,
          }}
        >
          {/* Section header */}
          <div
            className="px-3 py-1.5 flex items-center gap-2"
            style={{
              background: 'linear-gradient(180deg, rgba(255,255,255,0.04) 0%, transparent 100%)',
              borderBottom: `1px solid ${s.border}`,
            }}
          >
            <div
              data-ui="swatch" className="w-1.5 h-4 rounded-full"
              style={{ backgroundColor: themeHue(s.accent) }}
            />
            <span className="text-[10px] font-black uppercase tracking-[0.15em] text-text-primary">{s.label}</span>
          </div>
          {/* Controls */}
          <div className="p-3">
            {s.content}
          </div>
        </div>
      ))}
    </div>
  );
});
GenericSynthKnobs.displayName = 'GenericSynthKnobs';

// ─── SuperCollider Param Sliders ─────────────────────────────────────────────
const SCParamSliders: React.FC<{
  instrument: InstrumentConfig;
  onUpdate: (updates: Partial<InstrumentConfig>) => void;
}> = memo(({ instrument, onUpdate }) => {
  const scConfig = instrument.superCollider;
  const params = scConfig?.params ?? [];
  const synthDefName = scConfig?.synthDefName ?? 'SC';

  const [paramPage, setParamPage] = useState(0);
  const KNOBS_PER_PAGE = 8;
  const totalPages = Math.max(1, Math.ceil(params.length / KNOBS_PER_PAGE));
  const visibleParams = params.slice(
    paramPage * KNOBS_PER_PAGE,
    (paramPage + 1) * KNOBS_PER_PAGE
  );

  const handleParamChange = useCallback(
    (paramName: string, value: number) => {
      if (!scConfig) return;
      const latest = useInstrumentStore
        .getState()
        .instruments.find((i) => i.id === instrument.id);
      if (!latest?.superCollider) return;
      const updatedParams = latest.superCollider.params.map((p) =>
        p.name === paramName ? { ...p, value } : p
      );
      onUpdate({
        superCollider: { ...latest.superCollider, params: updatedParams },
      });
    },
    [scConfig, instrument.id, onUpdate]
  );

  return (
    <div className="px-3 py-2">
      <div className="flex items-center gap-2 mb-2">
        <Badge color={themeHue('#00cc66')} className="text-xs">SC</Badge>
        <span className="text-xs text-text-primary font-bold">{synthDefName}</span>
        <span className="text-[10px] text-text-muted">{params.length} params</span>
        <div className="flex-1" />
        {totalPages > 1 && (
          <div className="flex items-center gap-1">
            <Button variant="ghost" size="sm" className="text-text-secondary hover:text-text-primary disabled:opacity-30 p-0.5"
              onClick={() => setParamPage(Math.max(0, paramPage - 1))} disabled={paramPage === 0}>
              <ChevronLeft size={12} />
            </Button>
            <span className="text-[10px] text-text-muted">{paramPage + 1}/{totalPages}</span>
            <Button variant="ghost" size="sm" className="text-text-secondary hover:text-text-primary disabled:opacity-30 p-0.5"
              onClick={() => setParamPage(Math.min(totalPages - 1, paramPage + 1))} disabled={paramPage >= totalPages - 1}>
              <ChevronRight size={12} />
            </Button>
          </div>
        )}
      </div>
      <div className="flex items-center gap-3 overflow-x-auto">
        {visibleParams.map((param) => (
          <div key={param.name} className="flex flex-col items-center gap-1 min-w-[64px]">
            <input
              type="range"
              className="w-14 accent-green-500"
              min={param.min}
              max={param.max}
              step={(param.max - param.min) / 127}
              value={param.value}
              onChange={(e) => handleParamChange(param.name, parseFloat(e.target.value))}
            />
            <span className="text-[10px] text-text-secondary truncate max-w-[64px] text-center">{param.name}</span>
            <span className="text-[9px] text-text-muted">{Number(param.value.toPrecision(3))}</span>
          </div>
        ))}
        {params.length === 0 && (
          <span className="text-xs text-text-muted">Compile SynthDef to see params</span>
        )}
      </div>
    </div>
  );
});
SCParamSliders.displayName = 'SCParamSliders';

// ─── Synth badge color ───────────────────────────────────────────────────────
function getSynthColor(synthType: SynthType | undefined): string {
  if (!synthType) return 'var(--color-text-muted)';
  if (TB303_TYPES.includes(synthType)) return '#ff6600';
  if (SC_TYPES.includes(synthType)) return '#00cc66';
  if (synthType.startsWith('Furnace')) return '#ff4444';
  if (synthType.startsWith('MAME')) return '#aa44ff';
  if (synthType.startsWith('Buzz')) return '#ffcc00';
  // Tone.js synths
  switch (synthType) {
    case 'FMSynth': return '#22d3ee';
    case 'ToneAM': return '#14b8a6';
    case 'MonoSynth': return '#a78bfa';
    case 'DuoSynth': return '#f472b6';
    case 'PluckSynth': return '#f59e0b';
    case 'MetalSynth': return '#94a3b8';
    case 'MembraneSynth': return '#ef4444';
    case 'NoiseSynth': return 'var(--color-text-muted)';
    case 'Sampler': case 'Player': return '#3b82f6';
    default: return '#8b5cf6';
  }
}

// ─── Section Header ──────────────────────────────────────────────────────────
const SectionHeader: React.FC<{
  label: string;
  badge?: string;
  color?: string;
  actions?: React.ReactNode;
}> = memo(({ label, badge, color, actions }) => (
  <div
    className="flex flex-wrap items-center gap-1.5 px-2 border-b border-dark-border flex-shrink-0 select-none"
    style={{ minHeight: `${SECTION_HEADER_HEIGHT}px` }}
  >
    {color && (
      <span data-ui="swatch" className="w-2 h-2 rounded-full flex-shrink-0" style={{ backgroundColor: color }} />
    )}
    <span className="text-[10px] font-bold uppercase tracking-wider text-text-muted">{label}</span>
    {badge && (
      <span data-ui="badge" className="px-1 py-0 text-[9px] rounded font-bold bg-accent-highlight/20 text-accent-highlight">{badge}</span>
    )}
    {actions && <><div className="flex-1" />{actions}</>}
  </div>
));
SectionHeader.displayName = 'SectionHeader';

// ─── FX Loading Fallback ─────────────────────────────────────────────────────
const FxLoadingFallback = () => (
  <div className="flex items-center justify-center h-full text-text-muted text-xs"><RevealHold part="effects-panel" />Loading effects...</div>
);

// ─── Main Component ──────────────────────────────────────────────────────────
export const InstrumentKnobPanel: React.FC = memo(() => {
  // ALL HOOKS AT THE TOP
  const { instruments, updateInstrument, updateInstrumentRealtime, currentInstrumentId } = useInstrumentStore(
    useShallow((state) => ({
      instruments: state.instruments,
      updateInstrument: state.updateInstrument,
      updateInstrumentRealtime: state.updateInstrumentRealtime,
      currentInstrumentId: state.currentInstrumentId,
    }))
  );

  const { knobPanelCollapsed, toggleKnobPanelCollapsed } = useUIStore(
    useShallow((state) => ({
      knobPanelCollapsed: state.knobPanelCollapsed,
      toggleKnobPanelCollapsed: state.toggleKnobPanelCollapsed,
    }))
  );

  const { controlledInstrumentId } = useMIDIStore();
  const masterEffects = useAudioStore(s => s.masterEffects);
  const stacked = usePhonePortrait();
  const contentRef = useRef<HTMLDivElement>(null);
  const instFxRef = useRef<InstrumentEffectsPanelHandle>(null);
  const masterFxRef = useRef<MasterEffectsPanelHandle>(null);

  // Determine which instrument to show — follows the selected instrument
  const targetInstrument = useMemo(() => {
    // MIDI-controlled instrument takes priority
    if (controlledInstrumentId) {
      const midiInst = instruments.find((i) => i.id === controlledInstrumentId);
      if (midiInst) return midiInst;
    }

    // Follow the currently selected instrument in the instrument list
    if (currentInstrumentId != null) {
      const inst = instruments.find((i) => i.id === currentInstrumentId);
      if (inst) return inst;
    }

    // Fallback: first instrument
    return instruments[0] ?? null;
  }, [controlledInstrumentId, currentInstrumentId, instruments]);

  const synthType = targetInstrument?.synthType;
  const isTB303 = synthType ? TB303_TYPES.includes(synthType) : false;
  const isSC = synthType ? SC_TYPES.includes(synthType) : false;

  // TB-303 config change handler
  const handleTB303ConfigChange = useCallback((updates: Partial<TB303Config>) => {
    if (!targetInstrument) return;
    const latest = useInstrumentStore.getState().instruments.find((i) => i.id === targetInstrument.id);
    if (!latest?.tb303) return;
    updateInstrumentRealtime(targetInstrument.id, {
      tb303: { ...latest.tb303, ...updates },
    });
  }, [targetInstrument, updateInstrumentRealtime]);

  // Generic instrument update handler
  const handleGenericUpdate = useCallback((updates: Partial<InstrumentConfig>) => {
    if (!targetInstrument) return;
    updateInstrumentRealtime(targetInstrument.id, updates);
  }, [targetInstrument, updateInstrumentRealtime]);

  // A preset is stored whole; the store hands it to the running synth
  const handlePreset = useCallback(async (updates: Partial<InstrumentConfig>) => {
    if (!targetInstrument) return;
    updateInstrument(targetInstrument.id, updates);
    if (updates.effects) await rebuildStoredEffects(targetInstrument.id);
  }, [targetInstrument, updateInstrument]);

  // Right-side content for tab bar — action buttons for FX tabs
  const instFxActions = useMemo(() => (
    <Button variant="compact" onClick={() => instFxRef.current?.toggleBrowser()} title="Add effect">
      <Plus size={9} />
      Add
    </Button>
  ), []);

  const masterFxActions = useMemo(() => (
    <div className="flex flex-wrap items-center gap-1">
      <Button variant="compact" onClick={() => masterFxRef.current?.togglePresetMenu()} title="Master effect presets">
        Presets
      </Button>
      <Button variant="compact" onClick={() => masterFxRef.current?.toggleAddMenu()} title="Add master effect">
        <Plus size={9} />
        Add
      </Button>
      <Button variant="compact" onClick={toggleKnobPanelCollapsed} title="Collapse synth panel">
        <ChevronUp size={9} />
        Collapse Synth
      </Button>
    </div>
  ), [toggleKnobPanelCollapsed]);

  // No instrument on this channel — render nothing
  if (!targetInstrument) {
    return null;
  }

  const instNum = String(targetInstrument.id).padStart(2, '0');
  const instrumentName = `${instNum}: ${targetInstrument.name?.trim() || synthType}`;
  const fxCount = targetInstrument.effects?.length ?? 0;


  // ─── Inline panel with collapse/expand animation ───────────────────────────
  // A phone in portrait stacks the three columns; its sheet scrolls, so the panel takes the height it needs.
  const isTB303Height = isTB303 && !stacked;
  const fxColumn = `${stacked ? 'border-t' : 'flex-1 border-l'} min-w-0 flex flex-col border-dark-border`;

  return (
    <div
      className="tb303-knob-panel"
      style={{
        position: 'relative',
        width: '100%',
        height: knobPanelCollapsed ? `${COLLAPSED_HEIGHT}px` : (isTB303Height ? `${TB303_EXPANDED_HEIGHT}px` : 'auto'),
        maxHeight: knobPanelCollapsed ? `${COLLAPSED_HEIGHT}px` : (isTB303Height || stacked ? undefined : '50vh'),
        background: 'var(--color-bg-tertiary)',
        borderTop: '1px solid var(--color-border-light)',
        overflow: knobPanelCollapsed ? 'hidden' : (isTB303Height ? 'hidden' : 'auto'),
        transition: isTB303Height ? 'height 300ms cubic-bezier(0.4, 0, 0.2, 1)' : undefined,
      }}
    >
      {/* Collapsed header — always visible */}
      <div
        className="absolute top-0 left-0 p-2 text-xs font-mono flex items-center gap-2 cursor-pointer select-none"
        style={{ opacity: knobPanelCollapsed ? 1 : 0, transition: 'opacity 200ms ease', pointerEvents: knobPanelCollapsed ? 'auto' : 'none' }}
        onClick={toggleKnobPanelCollapsed}
      >
        <Badge color={themeHue(getSynthColor(synthType))} className="text-[10px]">
          {getInstrumentSynthInfo(targetInstrument).name}
        </Badge>
        <span className="text-text-muted">#{instNum}</span>
        <span className="text-text-secondary">{targetInstrument.name}</span>
      </div>

      {/* Expand button, collapsed only. Expanded, the collapse button sits in the Master FX header
          so it never draws over the panel content (owner 2026-12-13). */}
      {knobPanelCollapsed && (
        <div className="absolute top-1 right-1 z-20 flex items-center gap-1">
          <Button variant="primary" size="sm"
            className="font-mono text-[10px]"
            onClick={toggleKnobPanelCollapsed}
            title="Expand synth panel"
          >
            <ChevronDown size={14} />
            Expand Synth
          </Button>
        </div>
      )}

      {/* Full panel content — always in DOM, clipped when collapsed */}
      <div ref={contentRef} style={{
        opacity: knobPanelCollapsed ? 0 : 1,
        transition: 'opacity 200ms ease',
        pointerEvents: knobPanelCollapsed ? 'none' : 'auto',
        display: 'flex',
        flexDirection: 'column',
        // .tb303-knob-panel is a flex row (index.css); without these the wrapper takes its
        // max-content width and long text or wide synth UIs push the panel screens wide.
        width: '100%',
        minWidth: 0,
        ...(isTB303Height ? { height: '100%' } : {}),
      }}>
        {/* Horizontal layout — synth controls, inst FX, master FX side by side */}
        <div className={`flex overflow-hidden ${stacked ? 'flex-col' : ''} ${isTB303Height ? 'flex-1 min-h-0' : ''}`}>
          {/* Synth controls — takes more space */}
          <div className={`${stacked ? '' : 'flex-[2]'} min-w-0 flex flex-col`}>
            <SectionHeader label={synthType === 'TB303' ? 'TB-303' : (targetInstrument ? getInstrumentSynthInfo(targetInstrument).name : 'Synth')} color={themeHue(getSynthColor(synthType))} actions={<>
              {targetInstrument && (isMAMEChipType(targetInstrument.synthType) || PRESET_HEADER_TYPES.includes(targetInstrument.synthType) || (SynthRegistry.packageOf(targetInstrument.synthType) ?? lemusTableOf(targetInstrument.synthType))?.factoryPresets) && (
                <PresetDropdown key={targetInstrument.id} synthType={targetInstrument.synthType} instrumentId={targetInstrument.id} currentPresetName={targetInstrument.name} onChange={handlePreset} floating />
              )}
              <FormatDocsHelp />
            </>} />
            <div className={isTB303Height ? 'flex-1 min-h-0 overflow-auto' : 'overflow-x-auto'}>
              {isTB303 && targetInstrument.tb303 ? (
                <WithAcidSteps key={targetInstrument.id} instrumentId={targetInstrument.id}>
                  <ScrollLockContainer className="w-full">
                    <DB303ResponsivePanel
                      config={targetInstrument.tb303}
                      onChange={handleTB303ConfigChange}
                      hidePresets
                      instrumentId={targetInstrument.id}
                    />
                  </ScrollLockContainer>
                </WithAcidSteps>
              ) : (
                <AssignableKnobs instrumentId={targetInstrument.id}>
                  <SynthControlsRouter instrument={targetInstrument} onUpdate={handleGenericUpdate} fallback={isSC ? <SCParamSliders instrument={targetInstrument} onUpdate={handleGenericUpdate} /> : <GenericSynthKnobs instrument={targetInstrument} onUpdate={handleGenericUpdate} />} />
                </AssignableKnobs>
              )}
            </div>
          </div>

          {/* Instrument FX — tabbed when multiple effects */}
          <div className={fxColumn}>
            <SectionHeader label="Inst FX" badge={fxCount > 0 ? String(fxCount) : undefined} actions={instFxActions} />
            <TabbedFxPane effects={targetInstrument.effects || []}>
              <Suspense fallback={<FxLoadingFallback />}>
                <div className="fx-horizontal-layout p-2">
                  <InstrumentEffectsPanel
                    ref={instFxRef}
                    instrumentId={targetInstrument.id}
                    instrumentName={instrumentName}
                    effects={targetInstrument.effects || []}
                    hideHeader
                  />
                </div>
              </Suspense>
            </TabbedFxPane>
          </div>

          {/* Master FX — tabbed when multiple effects */}
          <div className={fxColumn}>
            <SectionHeader label="Master FX" actions={masterFxActions} />
            <TabbedFxPane effects={masterEffects}>
              <Suspense fallback={<FxLoadingFallback />}>
                <div className="fx-horizontal-layout p-2">
                  <MasterEffectsPanel ref={masterFxRef} hideHeader />
                </div>
              </Suspense>
            </TabbedFxPane>
          </div>
        </div>
      </div>
    </div>
  );
});

InstrumentKnobPanel.displayName = 'InstrumentKnobPanel';

/**
 * EditorHeader - Common header component for all instrument editors
 *
 * Provides consistent UX across all instrument types:
 * - Synth icon and type dropdown with categories
 * - Synth description
 * - Preset dropdown
 * - Visualization toggle (Oscilloscope/Spectrum)
 * - Level meter
 */

import { useAllowedSynthTypes } from '@hooks/useAllowedSynthTypes';
import React, { createContext, useCallback, useContext, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import * as LucideIcons from 'lucide-react';
import { Activity, BarChart2, HelpCircle, Layers, Radio, Flame, History, Loader2, Download, Zap } from 'lucide-react';
import { VisualizerFrame } from '@components/visualization/VisualizerFrame';
import { CustomSelect } from '@components/common/CustomSelect';
import { getSynthInfo, getInstrumentSynthInfo, SYNTH_CATEGORIES } from '@constants/synthCategories';
import { getSynthHelp } from '@constants/synthHelp';
import { ToneEngine } from '@engine/ToneEngine';
import { PresetDropdown } from '../presets/PresetDropdown';
import {
  InstrumentOscilloscope,
  InstrumentSpectrum,
  InstrumentSpectrogram,
  InstrumentLissajous,
} from '@components/visualization';
import type { InstrumentConfig, SynthType } from '@typedefs/instrument';
import type { PresetBank } from '@lib/presets/presetGroups';
import {
  DEFAULT_TB303,
  DEFAULT_DRUM_MACHINE,
  DEFAULT_CHIP_SYNTH,
  DEFAULT_PWM_SYNTH,
  DEFAULT_WAVETABLE,
  DEFAULT_GRANULAR,
  DEFAULT_SUPERSAW,
  DEFAULT_POLYSYNTH,
  DEFAULT_ORGAN,
  DEFAULT_STRING_MACHINE,
  DEFAULT_FORMANT_SYNTH,
  DEFAULT_FURNACE,
  defaultBuzzmachineFor,
  DEFAULT_WOBBLE_BASS,
  DEFAULT_DRUMKIT,
  DEFAULT_DUB_SIREN,
  DEFAULT_SPACE_LASER,
  DEFAULT_SYNARE,
} from '@/types/instrument';

import { SynthTypeTile } from './SynthTypeTile';
import { Button } from '../../ui/Button';
import { Toggle } from '@components/controls/Toggle';
import { FormatDocsHelp } from './FormatDocsHelp';
import { ModulationPanel } from '../modulation/ModulationPanel';
import { AssignableKnobs } from '../modulation/AssignableKnobs';
import { useModulationAssign } from '../modulation/modulationAssign';
import { modulationTargets, useInstrumentModulators } from '@hooks/useInstrumentModulators';
import { VerticalResizeHandle } from '@components/ui/VerticalResizeHandle';
import { useInstrumentStore } from '@stores/useInstrumentStore';
import { useUIStore } from '@stores/useUIStore';
import { BottomSheet } from '@components/ui/BottomSheet';
import { useAfterPointerRelease } from '@hooks/useAfterPointerRelease';
import { PhoneEditorTabsContext, PHONE_MODULATORS_TAB, PHONE_SCOPE_TAB, SidewaysEditorContext } from '../mobile/phoneEditorTabs';

/**
 * The macro and modulator panel, with its bottom edge to drag. It is as high as its content and the editor around it
 * scrolls: no LFO, envelope or sequencer is ever cut off. A dragged height stays until something is added that it would
 * hide, or until an instrument with modulators opens: from then on it is only the least height, until the next drag.
 */
const ResizableModulationPanel: React.FC<{ instrumentId: number; phone?: boolean }> = ({ instrumentId, phone = false }) => {
  const ref = useRef<HTMLDivElement>(null);
  const height = useUIStore((s) => s.modulationPanelHeight);
  const setHeight = useUIStore((s) => s.setModulationPanelHeight);
  const open = useUIStore((s) => s.modulationPanelOpen);
  // The edit dialog's new instrument and a drum pad's sound are not in the song: nothing to show, so no edge either.
  const inSong = useInstrumentStore((s) => s.instruments.some((i) => i.id === instrumentId));

  const { sources, routes } = useInstrumentModulators(instrumentId);
  const [least, setLeast] = useState<number | null>(() => (sources.some((s) => s.kind !== 'macro') ? height : null));
  const seen = useRef({ instrumentId, sources: sources.length, routes: routes.length });
  useLayoutEffect(() => {
    const before = seen.current;
    seen.current = { instrumentId, sources: sources.length, routes: routes.length };
    const el = ref.current;
    if (!el || before.instrumentId !== instrumentId) return;
    const added = sources.length > before.sources ? sources.at(-1)?.id : routes.length > before.routes ? routes.at(-1)?.sourceId : undefined;
    if (added === undefined) return;
    if (height !== null && el.scrollHeight > el.clientHeight) setLeast(el.offsetHeight);
    el.querySelector(`[data-source="${added}"]`)?.scrollIntoView?.({ block: 'nearest' });
  }, [instrumentId, sources, routes, height]);

  // What to do next, and the list of further knobs, stand at the top.
  const assigning = useModulationAssign((s) => s.assigning?.instrumentId === instrumentId);
  useLayoutEffect(() => {
    if (!assigning) return;
    const el = ref.current;
    el?.querySelector('[role="status"]')?.scrollIntoView?.({ block: 'nearest' });
    // Then the first knob that can be clicked: a tall panel must not leave the marked knobs below the edge.
    [...(el?.closest('[role="dialog"]') ?? el?.ownerDocument)?.querySelectorAll('[data-choosable]') ?? []]
      .find((knob) => !el?.contains(knob))?.scrollIntoView?.({ block: 'nearest' });
  }, [assigning]);

  if (!inSong) return null;
  // Phone: a tab of its own, as high as its content; the tab's page scrolls, and there is no edge to drag.
  if (phone) return <div ref={ref} className="p-2 bg-dark-bg"><ModulationPanel instrumentId={instrumentId} fixedOpen /></div>;
  return (
    <>
      <div
        ref={ref}
        className="px-3 py-2 overflow-y-auto scrollbar-always flex-shrink-0 bg-dark-bg"
        style={!open || height === null ? undefined : least !== null ? { minHeight: least } : { height }}
      >
        <ModulationPanel instrumentId={instrumentId} />
      </div>
      {open && (
        <VerticalResizeHandle
          height={height ?? 0}
          panelRef={ref}
          label="Resize macros and modulators"
          onResize={(h) => { setLeast(null); setHeight(h); }}
          onReset={() => { setLeast(null); setHeight(null); }}
        />
      )}
    </>
  );
};

const hasMacros = (instrument: InstrumentConfig): boolean =>
  instrument.modulators !== undefined || modulationTargets(instrument).length > 0;

/** A header calls this while it is on screen; it returns the way to sign off. */
const HeaderDrawsMacros = createContext<(() => () => void) | null>(null);

/**
 * Every instrument editor stands in this. An EditorHeader inside draws the macro panel below itself; an editor without
 * one (Geonkick, the modular) gets the panel here, above it. So a new editor cannot miss it, and none has two.
 */
export const EditorWithMacros: React.FC<{ instrument: InstrumentConfig; children: React.ReactNode }> = ({ instrument, children }) => {
  const headers = useRef(0);
  const [headerDraws, setHeaderDraws] = useState(true);
  const signOn = useCallback(() => {
    headers.current++;
    setHeaderDraws(true);
    return () => {
      headers.current--;
      setHeaderDraws(headers.current > 0);
    };
  }, []);
  const macrosShown = useAfterPointerRelease(hasMacros(instrument));
  // The headers inside have signed on by now: their effects run before this one, and both before the first paint.
  useLayoutEffect(() => setHeaderDraws(headers.current > 0), []);
  return (
    <HeaderDrawsMacros.Provider value={signOn}>
      <AssignableKnobs instrumentId={instrument.id}>
        {!headerDraws && macrosShown && <ResizableModulationPanel key={instrument.id} instrumentId={instrument.id} />}
        {children}
      </AssignableKnobs>
    </HeaderDrawsMacros.Provider>
  );
};

export type VizMode = 'oscilloscope' | 'spectrum' | 'spectrogram' | 'lissajous';

export interface EditorHeaderProps {
  instrument: InstrumentConfig;
  onChange: (updates: Partial<InstrumentConfig>) => void;
  vizMode: VizMode;
  onVizModeChange: (mode: VizMode) => void;
  /** Hide visualization section (for sample-based if needed) */
  hideVisualization?: boolean;
  /** On a phone the scope is a tab even when `hideVisualization` keeps its row off the desktop (a drawn editor). */
  scopeTabOnPhone?: boolean;
  /** Show help button and expandable help panel */
  showHelpButton?: boolean;
  /** External help panel state */
  showHelp?: boolean;
  onHelpToggle?: () => void;
  /** Custom header content (for TB303's distinctive branding) */
  customHeader?: React.ReactNode;
  /** Custom header controls (injected into default header) */
  customHeaderControls?: React.ReactNode;
  /** The editor's own preset list instead of the factory presets */
  presetBank?: PresetBank;
  /** Compact mode for specialized editors */
  compact?: boolean;
  /** Precalc/Bake functionality */
  onBake?: () => void;
  onBakePro?: () => void;
  onUnbake?: () => void;
  isBaked?: boolean;
  isBaking?: boolean;
}

/** Check if synth type uses Sample editor */
function isSampleType(synthType: SynthType): boolean {
  return ['Sampler', 'Player', 'GranularSynth', 'DrumKit', 'ChiptuneModule'].includes(synthType);
}

/**
 * Handle synth type change - clears old configs and initializes new defaults
 */
function handleSynthTypeChange(
  instrument: InstrumentConfig,
  newType: SynthType,
  onChange: (updates: Partial<InstrumentConfig>) => void
) {
  if (newType === instrument.synthType) return;

  // Invalidate ToneEngine cache so it recreates the instrument
  ToneEngine.getInstance().invalidateInstrument(instrument.id);

  // Build update with cleared configs and new type
  const newSynthInfo = getSynthInfo(newType);
  const updates: Partial<InstrumentConfig> = {
    synthType: newType,
    name: newSynthInfo.name,
    // Clear all synth-specific configs
    tb303: undefined,
    drumMachine: undefined,
    chipSynth: undefined,
    pwmSynth: undefined,
    wavetable: undefined,
    granular: undefined,
    superSaw: undefined,
    polySynth: undefined,
    organ: undefined,
    stringMachine: undefined,
    formantSynth: undefined,
    furnace: undefined,
    wobbleBass: undefined,
    drumKit: undefined,
    buzzmachine: undefined,
    dubSiren: undefined,
    spaceLaser: undefined,
    synare: undefined,
    effects: [],
  };

  // Initialize appropriate default config
  switch (newType) {
    case 'TB303': updates.tb303 = { ...DEFAULT_TB303 }; break;
    // The Oomek Aggressor 3o3 is edited with the 303 panel, which needs tb303:
    // switching to it cleared tb303 above and set none - "shows no ui".
    case 'Buzz3o3': updates.tb303 = { ...DEFAULT_TB303 }; break;
    case 'Buzz3o3DF': updates.tb303 = { ...DEFAULT_TB303 }; break;
    case 'DrumMachine': updates.drumMachine = { ...DEFAULT_DRUM_MACHINE }; break;
    case 'ChipSynth': updates.chipSynth = { ...DEFAULT_CHIP_SYNTH }; break;
    case 'PWMSynth': updates.pwmSynth = { ...DEFAULT_PWM_SYNTH }; break;
    case 'Wavetable': updates.wavetable = { ...DEFAULT_WAVETABLE }; break;
    case 'GranularSynth': updates.granular = { ...DEFAULT_GRANULAR }; break;
    case 'SuperSaw': updates.superSaw = { ...DEFAULT_SUPERSAW }; break;
    case 'PolySynth': updates.polySynth = { ...DEFAULT_POLYSYNTH }; break;
    case 'Organ': updates.organ = { ...DEFAULT_ORGAN }; break;
    case 'StringMachine': updates.stringMachine = { ...DEFAULT_STRING_MACHINE }; break;
    case 'FormantSynth': updates.formantSynth = { ...DEFAULT_FORMANT_SYNTH }; break;
    case 'WobbleBass': updates.wobbleBass = { ...DEFAULT_WOBBLE_BASS }; break;
    case 'DrumKit': updates.drumKit = { ...DEFAULT_DRUMKIT }; break;
    case 'DubSiren': 
      updates.dubSiren = { ...DEFAULT_DUB_SIREN };
      // Add default dub effects
      updates.effects = [
        {
          id: Math.random().toString(36).substring(7),
          category: 'tonejs',
          type: 'SpaceEcho',
          enabled: true,
          wet: 80,
          parameters: {
            mode: 4,
            rate: 350,
            intensity: 0.6,
            echoVolume: 0.8,
            reverbVolume: 0.3,
          }
        },
        {
          id: Math.random().toString(36).substring(7),
          category: 'tonejs',
          type: 'DubFilter',
          enabled: true,
          wet: 100,
          parameters: {
            cutoff: 45, // Resonant lowpass
            resonance: 4,
            gain: 1.2,
          }
        }
      ];
      break;
    case 'SpaceLaser':
      updates.spaceLaser = { ...DEFAULT_SPACE_LASER };
      break;
    case 'Synare':
      updates.synare = { ...DEFAULT_SYNARE };
      // Add a bit of reverb for Synare
      updates.effects = [
        {
          id: Math.random().toString(36).substring(7),
          category: 'tonejs',
          type: 'Reverb',
          enabled: true,
          wet: 30,
          parameters: {
            decay: 2.5,
            preDelay: 0.01,
          }
        }
      ];
      break;
  }
  // Furnace types get default furnace config
  if (newType.startsWith('Furnace')) {
    updates.furnace = { ...DEFAULT_FURNACE };
  }
  // Buzzmachine types get default buzzmachine config
  if (newType === 'Buzzmachine' || newType.startsWith('Buzz')) {
    updates.buzzmachine = defaultBuzzmachineFor(newType);
  }

  onChange(updates);
}

/** What of an own header is a control that Options does not have already: not its Live button, not its preset list. */
const OWN_CONTROL = "button, select, input, [role='combobox'], [role='switch']";

/**
 * An editor's own header inside the phone's Options. The stylesheet takes its name, picture, Live button and preset
 * list out (index.css, data-phone-own-header); a header that held nothing else leaves no empty block.
 */
const OwnHeaderInOptions: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const ref = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const box = ref.current;
    if (!box) return;
    const check = () => {
      box.hidden = ![...box.querySelectorAll(OWN_CONTROL)].some((el) => !el.closest('[data-preset-dropdown]') && !el.querySelector(':scope > .lucide-radio'));
    };
    check();
    const observer = new MutationObserver(check);
    observer.observe(box, { childList: true, subtree: true });
    return () => observer.disconnect();
  }, []);
  return <div ref={ref} data-phone-own-header="" className="pt-1 border-t border-dark-border [&_button:not(.toggle-switch)]:min-h-[44px]">{children}</div>;
};

export const EditorHeader: React.FC<EditorHeaderProps> = ({
  instrument,
  onChange,
  vizMode,
  onVizModeChange,
  hideVisualization = false,
  scopeTabOnPhone = false,
  showHelpButton = true,
  showHelp: showHelpProp = false,
  onHelpToggle: onHelpToggleProp,
  customHeader,
  customHeaderControls,
  presetBank,
  compact = false,
  onBake,
  onBakePro,
  onUnbake,
  isBaked,
  isBaking,
}) => {
  const synthLock = useAllowedSynthTypes();
  const synthInfo = getInstrumentSynthInfo(instrument);
  const synthHelp = getSynthHelp(instrument.synthType);
  // The header keeps the open state itself unless the editor around it does: a header nobody wired still opens its help.
  const [ownHelp, setOwnHelp] = useState(false);
  const showHelp = onHelpToggleProp ? showHelpProp : ownHelp;
  const onHelpToggle = onHelpToggleProp ?? (() => setOwnHelp((v) => !v));
  // One mark for both header paths: editors with their own header still show it.
  const notExportable = synthLock.isAllowed(instrument.synthType) ? null : (
    <span
      className="px-1.5 py-0.5 rounded border border-accent-warning/50 bg-accent-warning/10 text-accent-warning text-[9px] font-mono"
      title={`${synthLock.disabledReason(instrument.synthType)}, so the song export cannot write it`}
    >
      Not exportable
    </span>
  );

  const signOn = useContext(HeaderDrawsMacros);
  useLayoutEffect(() => signOn?.(), [signOn]);
  // Always visible, whatever draws the knobs. Editors without this header: EditorWithMacros.
  // Phone: one view (mobile/phoneEditorTabs.ts). The panels below become tabs, the header a preset row.
  const hasPresets = instrument.synthType !== 'SunVoxSynth' && instrument.synthType !== 'SunVoxModular';
  const phoneTabs = useContext(PhoneEditorTabsContext);
  const phone = phoneTabs !== null;
  // Held sideways the preset button and Options stand in the editor's one top row.
  const presetSlot = useContext(SidewaysEditorContext)?.presetSlot;
  const [optionsOpen, setOptionsOpen] = useState(false);
  // Not under a held pointer: the first value a knob stores can be what gives the instrument its first target.
  const macrosShown = useAfterPointerRelease(hasMacros(instrument));
  const macrosPanel = macrosShown && (
    <ResizableModulationPanel key={instrument.id} instrumentId={instrument.id} phone={phone} />
  );
  const phonePanels = phone && (
    <>
      <div data-phone-tab={PHONE_MODULATORS_TAB} hidden>{macrosPanel}</div>
      {(!hideVisualization || scopeTabOnPhone) && (
        <div data-phone-tab={PHONE_SCOPE_TAB} hidden>
          {/* Drawn only while its tab is on screen: a hidden scope would still cost frames */}
          {phoneTabs.tab === PHONE_SCOPE_TAB
            ? <VisualizationRow instrument={instrument} vizMode={vizMode} onVizModeChange={onVizModeChange} phone />
            : <span />}
        </div>
      )}
      <span data-phone-header-end hidden />
    </>
  );

  // If custom header is provided, render it instead of the default
  if (phone) {
    const baking = (onBake || onUnbake || onBakePro) && !isSampleType(instrument.synthType);
    const row = 'flex w-full items-center gap-3 min-h-[44px]';
    const wide = 'w-full min-h-[44px] !justify-start gap-3 px-3 text-[13px] font-normal';
    const presetRow = (
        <div data-phone-preset-row="" className={`flex items-center gap-1 ${presetSlot ? 'min-w-0' : 'shrink-0 p-1 border-b border-dark-border bg-dark-bgSecondary'}`}>
          {hasPresets && (
            <PresetDropdown
              synthType={instrument.synthType}
              machineType={instrument.buzzmachine?.machineType} instrumentId={instrument.id}
              currentPresetName={instrument.name}
              onChange={onChange}
              bank={presetBank}
              phone
            />
          )}
          <Button variant="default" size="sm" aria-haspopup="dialog" aria-expanded={optionsOpen} onClick={() => setOptionsOpen(true)}
            title="Synth type, Monophonic, Live mode, Bake and this editor's own buttons"
            className={`h-11 px-3 justify-center text-[11px] font-normal ${hasPresets ? 'shrink-0' : 'flex-1'}`}>
            Options
          </Button>
        </div>
    );
    return (
      <>
        {presetSlot ? createPortal(presetRow, presetSlot) : presetRow}
        <BottomSheet isOpen={optionsOpen} onClose={() => setOptionsOpen(false)} title="Instrument options" snapPoints={[0.85]}>
          <div data-phone-editor-options="" className="p-3 space-y-3">
            <div className="flex items-center gap-3">
              <SynthTypeTile synthType={instrument.synthType}>
                <SynthIconDisplay iconName={synthInfo.icon} size={20} />
              </SynthTypeTile>
              <div className="flex-1 min-w-0">
                <CustomSelect
                  prefix="Synth"
                  value={instrument.synthType}
                  onChange={(v) => handleSynthTypeChange(instrument, v as SynthType, onChange)}
                  className="w-full min-h-[44px] px-3 bg-dark-bgTertiary border border-dark-borderLight rounded text-text-primary text-[13px] text-left"
                  title="Switch synth type"
                  placeholder={synthInfo.name}
                  zIndex={100000}
                  options={SYNTH_CATEGORIES.map((category) => ({
                    label: category.name,
                    options: [...category.synths]
                      .sort((a, b) => a.name.localeCompare(b.name))
                      .map((synth) => ({
                        value: synth.type,
                        label: synth.type === instrument.synthType ? synthInfo.name : synth.name,
                        disabled: !synthLock.isAllowed(synth.type),
                      })),
                  }))}
                />
              </div>
            </div>
            <p className="text-[11px] text-text-secondary">{synthInfo.description}</p>
            {notExportable}
            <div className={row}>
              <span className="flex-1 min-w-0">
                <span className="block text-[13px] text-text-primary">Monophonic</span>
                <span className="block text-[11px] text-text-muted">One note at a time: a new note ends the one before.</span>
              </span>
              <Toggle label="Monophonic" hideLabel size="sm" value={!!instrument.monophonic} onChange={(monophonic) => onChange({ monophonic })} />
            </div>
            <div className={row}>
              <span className="flex-1 min-w-0">
                <span className="block text-[13px] text-text-primary">Live mode</span>
                <span className="block text-[11px] text-text-muted">Plays at once, without the look-ahead buffer. For playing by hand.</span>
              </span>
              <Toggle label="Live mode" hideLabel size="sm" value={!!instrument.isLive} onChange={(isLive) => onChange({ isLive })} />
            </div>
            {/* An editor with a header of its own (owner 2026-12-30: "Common preset row, name only once"): the header is
                not drawn on a phone. Its buttons and switches are here; its name, picture, Live button and preset list
                are not, since the rows above and the preset row are those (index.css, data-phone-own-header). */}
            {customHeader && <OwnHeaderInOptions>{customHeader}</OwnHeaderInOptions>}
            {customHeaderControls && (
              <div data-phone-editor-own-controls="" className="flex flex-wrap items-center gap-2 pt-1 border-t border-dark-border [&_button:not(.toggle-switch)]:min-h-[44px]">{customHeaderControls}</div>
            )}
            <FormatDocsHelp />
            {baking && (
              <div className="space-y-1 pt-1 border-t border-dark-border">
                {isBaked ? (
                  <>
                    {onUnbake && <Button variant="ghost" size="sm" className={wide} disabled={isBaking} onClick={onUnbake}><History size={16} className="text-accent-warning" /> Unbake: back to the live synth</Button>}
                    {instrument.sample?.url && (
                      <Button variant="ghost" size="sm" className={wide} onClick={() => {
                        const link = document.createElement('a');
                        link.href = instrument.sample!.url;
                        link.download = `${instrument.name || 'baked-sample'}.wav`;
                        document.body.appendChild(link);
                        link.click();
                        document.body.removeChild(link);
                      }}><Download size={16} className="text-accent-primary" /> Download the baked sample as WAV</Button>
                    )}
                  </>
                ) : (
                  <>
                    {onBake && <Button variant="ghost" size="sm" className={wide} disabled={isBaking} onClick={onBake}>{isBaking ? <Loader2 size={16} className="animate-spin" /> : <Flame size={16} className="text-accent-primary" />} Bake to one sample (fast, small)</Button>}
                    {onBakePro && <Button variant="ghost" size="sm" className={wide} disabled={isBaking} onClick={onBakePro}><Zap size={16} className="text-accent-warning" /> Bake every note the song uses (exact)</Button>}
                  </>
                )}
              </div>
            )}
            {showHelpButton && synthHelp && (
              <div className="pt-2 border-t border-dark-border text-[11px] text-text-secondary space-y-1">
                <p>{synthHelp.overview}</p>
                {synthHelp.tips.slice(0, 3).map((tip, i) => <p key={i} className="text-text-muted">{tip}</p>)}
              </div>
            )}
          </div>
        </BottomSheet>
        {phonePanels}
      </>
    );
  }

  if (customHeader) {
    return (
      <>
        {customHeader}
        <div className="flex items-center gap-2 px-4 empty:hidden bg-dark-bgSecondary">{notExportable}<FormatDocsHelp /></div>
        {macrosPanel}
        {!hideVisualization && (
          <VisualizationRow
            instrument={instrument}
            vizMode={vizMode}
            onVizModeChange={onVizModeChange}
            compact={compact}
          />
        )}
      </>
    );
  }

  return (
    <>
      {/* Synth Info Header */}
      <div className="synth-editor-header px-4 py-3 bg-dark-bgSecondary">
        <div className="flex flex-wrap items-center gap-3">
          <SynthTypeTile synthType={instrument.synthType}>
            <SynthIconDisplay iconName={synthInfo.icon} size={20} />
          </SynthTypeTile>
          <div className="flex-1 min-w-[180px]">
            <div className="flex items-center gap-2">
              {/* Synth Type Selector with Categories */}
              <CustomSelect
                value={instrument.synthType}
                onChange={(v) => handleSynthTypeChange(instrument, v as SynthType, onChange)}
                className="h-6 px-2 py-0 text-sm font-medium bg-dark-bgTertiary border border-dark-borderLight rounded text-text-primary hover:border-dark-borderLight focus:border-accent-primary focus:outline-none cursor-pointer"
                title="Switch synth type"
                placeholder={synthInfo.name}
                options={SYNTH_CATEGORIES.map((category) => ({
                  label: category.name,
                  options: category.synths
                    .sort((a, b) => a.name.localeCompare(b.name))
                    .map((synth) => ({
                      value: synth.type,
                      // The current type is shown under the instrument's variant name (AHX, Audio Sculpture).
                      label: synth.type === instrument.synthType ? synthInfo.name : synth.name,
                      disabled: !synthLock.isAllowed(synth.type),
                    })),
                }))}
              />
              {notExportable}
            </div>
            <p className="text-xs text-text-secondary truncate">{synthInfo.description}</p>
          </div>
          <div className="flex flex-wrap items-center gap-2 flex-shrink-0 max-w-full">
            {/* Custom Header Controls (injected from parent) */}
            {customHeaderControls}
            <FormatDocsHelp />

            {/* Live Mode Toggle */}
            <Button variant="default" size="sm"
              onClick={() => onChange({ isLive: !instrument.isLive })}
              className={`h-6 py-0 rounded transition-all flex items-center gap-1.5 px-2 ${
                instrument.isLive
                  ? 'bg-accent-success/20 text-accent-success ring-1 ring-accent-success/50 animate-pulse-glow'
                  : 'bg-dark-bgTertiary text-text-muted hover:text-text-secondary border border-dark-borderLight'
              }`}
              title={instrument.isLive ? 'Live Mode Active: Bypasses lookahead for zero-latency jamming' : 'Enable Live Mode: Bypasses lookahead buffer'}
            >
              <Radio size={14} className={instrument.isLive ? 'animate-pulse' : ''} />
              <span className="text-[10px] uppercase tracking-tight">
                {instrument.isLive ? 'LIVE' : 'STD'}
              </span>
            </Button>

            {/* Polyphony Toggle */}
            <span className="flex items-center gap-1.5 text-[11px] text-text-secondary">
              <Toggle
                label="Monophonic"
                hideLabel
                size="sm"
                value={!!instrument.monophonic}
                onChange={(monophonic) => onChange({ monophonic })}
                title={instrument.monophonic ? 'Switch to Polyphonic' : 'Switch to Monophonic'}
              />
              Monophonic
            </span>

            {/* Precalc/Bake Button */}
            {(onBake || onUnbake) && !isSampleType(instrument.synthType) && (
              <Button variant="default" size="sm"
                onClick={isBaked ? onUnbake : onBake}
                disabled={isBaking}
                className={`h-6 py-0 rounded transition-all flex items-center gap-1.5 px-2 ${
                  isBaked
                    ? 'bg-accent-warning/20 text-accent-warning ring-1 ring-accent-warning/50 hover:bg-accent-warning/30'
                    : 'bg-dark-bgTertiary text-text-secondary hover:text-text-primary hover:bg-dark-bgHover border border-dark-borderLight'
                } ${isBaking ? 'opacity-50 cursor-not-allowed' : ''}`}
                title={isBaked 
                  ? 'Unbake: Revert to live synth engine' 
                  : 'Lite Bake: Render single C-4 sample (fast & small)'}
              >
                {isBaking ? (
                  <Loader2 size={14} className="animate-spin" />
                ) : isBaked ? (
                  <History size={14} />
                ) : (
                  <Flame size={14} />
                )}
                <span className="text-[10px] uppercase tracking-tight">
                  {isBaking ? 'BAKING' : isBaked ? 'UNBAKE' : 'BAKE'}
                </span>
              </Button>
            )}

            {/* Pro Bake Button */}
            {!isBaked && onBakePro && !isSampleType(instrument.synthType) && (
              <Button variant="default" size="sm" data-ui="button"
                onClick={onBakePro}
                disabled={isBaking}
                className={`h-6 py-0 rounded transition-all flex items-center gap-1.5 px-2 bg-dark-bgTertiary text-text-secondary hover:text-text-primary hover:bg-dark-bgHover border border-dark-borderLight ${isBaking ? 'opacity-50 cursor-not-allowed' : ''}`}
                title="Pro Bake: Render every unique note used in the song for maximum accuracy"
              >
                {isBaking ? <Loader2 size={14} className="animate-spin" /> : <Zap size={14} className="text-accent-warning" />}
                <span className="text-[10px] uppercase tracking-tight">PRO</span>
              </Button>
            )}

            {/* Download Baked Sample Button */}
            {isBaked && instrument.sample?.url && (
              <Button variant="default" size="sm" data-ui="button"
                onClick={() => {
                  const link = document.createElement('a');
                  link.href = instrument.sample!.url;
                  link.download = `${instrument.name || 'baked-sample'}.wav`;
                  document.body.appendChild(link);
                  link.click();
                  document.body.removeChild(link);
                }}
                className="h-6 py-0 rounded bg-dark-bgTertiary text-text-secondary hover:text-text-primary hover:bg-dark-bgHover border border-dark-borderLight transition-all flex items-center gap-1.5 px-2"
                title="Download baked sample as WAV"
              >
                <Download size={14} />
                <span className="text-[10px] uppercase tracking-tight">WAV</span>
              </Button>
            )}

            {/* SunVox presets are .sunsynth files: its editor passes its own picker (SunVoxPresetSelect) */}
            {hasPresets && (
              <PresetDropdown
                synthType={instrument.synthType}
                machineType={instrument.buzzmachine?.machineType} instrumentId={instrument.id}
                currentPresetName={instrument.name}
                onChange={onChange}
                bank={presetBank}
              />
            )}
            {showHelpButton && synthHelp && (
              <Button variant="default" size="sm" data-ui="button" aria-pressed={showHelp}
                onClick={onHelpToggle}
                className={`h-6 w-6 p-0 rounded transition-all ${
                  showHelp
                    ? 'bg-accent-primary/20 text-accent-primary ring-1 ring-accent-primary'
                    : 'bg-dark-bgTertiary text-text-secondary hover:text-text-primary hover:bg-dark-bgHover'
                }`}
                title="Show help"
              >
                <HelpCircle size={16} />
              </Button>
            )}
          </div>
        </div>
      </div>

      {/* Help Panel (collapsible) */}
      {showHelp && synthHelp && (
        <div className="px-4 py-3 bg-gradient-to-r from-accent-primary/10 to-accent-secondary/10 border-b border-dark-border text-xs">
          <p className="text-text-secondary mb-2">{synthHelp.overview}</p>
          {synthHelp.tips.length > 0 && (
            <ul className="flex flex-wrap gap-2">
              {synthHelp.tips.slice(0, 3).map((tip, i) => (
                <li key={i} className="text-text-secondary bg-dark-bg/30 px-2 py-1 rounded">
                  {tip}
                </li>
              ))}
            </ul>
          )}
        </div>
      )}

      {macrosPanel}

      {/* Visualization Row */}
      {!hideVisualization && (
        <VisualizationRow
          instrument={instrument}
          vizMode={vizMode}
          onVizModeChange={onVizModeChange}
          compact={compact}
        />
      )}
    </>
  );
};

/**
 * VisualizationRow - Oscilloscope/Spectrum toggle and displays
 * Can be used independently or as part of EditorHeader
 */
interface VisualizationRowProps {
  instrument: InstrumentConfig;
  vizMode: VizMode;
  onVizModeChange: (mode: VizMode) => void;
  compact?: boolean;
  /** Custom height for the visualization */
  height?: number;
  /** Phone tab: the four modes as one row of 44 px buttons, the picture below at full width. */
  phone?: boolean;
}

export const VisualizationRow: React.FC<VisualizationRowProps> = ({
  instrument,
  vizMode,
  onVizModeChange,
  compact = false,
  height = 60,
  phone = false,
}) => {
  const vizHeight = phone ? 220 : compact ? 48 : height;

  return (
    <div className={phone ? 'flex flex-col gap-2 p-2' : 'synth-editor-viz-header'}>
      {/* Visualization Mode Toggle */}
      <div className={phone ? 'flex bg-dark-bgSecondary rounded p-0.5 [&>button]:flex-1 [&>button]:h-11 [&>button]:justify-center' : 'flex bg-dark-bgSecondary rounded p-0.5'}>
        <Button variant="default" size="sm" data-ui="button"
          onClick={() => onVizModeChange('oscilloscope')}
          className={`px-2 py-1 text-xs font-medium rounded transition-all ${
            vizMode === 'oscilloscope'
              ? 'bg-dark-bgHover text-text-primary'
              : 'text-text-muted hover:text-text-secondary'
          }`}
          title="Oscilloscope"
        >
          <Activity size={12} className="inline mr-1" />
          Scope
        </Button>
        <Button variant="default" size="sm" data-ui="button"
          onClick={() => onVizModeChange('spectrum')}
          className={`px-2 py-1 text-xs font-medium rounded transition-all ${
            vizMode === 'spectrum'
              ? 'bg-dark-bgHover text-text-primary'
              : 'text-text-muted hover:text-text-secondary'
          }`}
          title="Frequency Spectrum"
        >
          <BarChart2 size={12} className="inline mr-1" />
          FFT
        </Button>
        <Button variant="default" size="sm" data-ui="button"
          onClick={() => onVizModeChange('spectrogram')}
          className={`px-2 py-1 text-xs font-medium rounded transition-all ${
            vizMode === 'spectrogram'
              ? 'bg-dark-bgHover text-text-primary'
              : 'text-text-muted hover:text-text-secondary'
          }`}
          title="Spectrogram (time-frequency heatmap)"
        >
          <Layers size={12} className="inline mr-1" />
          Gram
        </Button>
        <Button variant="default" size="sm" data-ui="button"
          onClick={() => onVizModeChange('lissajous')}
          className={`px-2 py-1 text-xs font-medium rounded transition-all ${
            vizMode === 'lissajous'
              ? 'bg-dark-bgHover text-text-primary'
              : 'text-text-muted hover:text-text-secondary'
          }`}
          title="Lissajous / Phase Scope"
        >
          <Radio size={12} className="inline mr-1" />
          X/Y
        </Button>
      </div>

      {/* Visualization Display */}
      <VisualizerFrame variant="compact" className={phone ? 'w-full' : 'flex-1'} style={{ height: vizHeight }}>
        {vizMode === 'oscilloscope' ? (
          <InstrumentOscilloscope
            instrumentId={instrument.id}
            width="auto"
            height={vizHeight}
            color="#4ade80"
            backgroundColor="#000000"
          />
        ) : vizMode === 'spectrum' ? (
          <InstrumentSpectrum
            instrumentId={instrument.id}
            width="auto"
            height={vizHeight}
            barCount={48}
            color="#22c55e"
            colorEnd="#ef4444"
            backgroundColor="#000000"
          />
        ) : vizMode === 'spectrogram' ? (
          <InstrumentSpectrogram
            instrumentId={instrument.id}
            width="auto"
            height={vizHeight}
            backgroundColor="#000000"
          />
        ) : (
          <InstrumentLissajous
            instrumentId={instrument.id}
            width="auto"
            height={vizHeight}
            color="#4ade80"
            backgroundColor="#000000"
          />
        )}
      </VisualizerFrame>
    </div>
  );
};

/** Static sub-component to avoid creating icon components during render */
const SynthIconDisplay: React.FC<{ iconName: string; size: number }> = ({ iconName, size }) => {
  const Icon = (LucideIcons as unknown as Record<string, LucideIcons.LucideIcon>)[iconName] || LucideIcons.Music2;
  return React.createElement(Icon, { size });
};

export default EditorHeader;

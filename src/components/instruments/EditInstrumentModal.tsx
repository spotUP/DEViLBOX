/**
 * EditInstrumentModal - Unified modal for creating and editing instruments
 * Supports both "create" mode (with synth selection) and "edit" mode (direct editing)
 *
 * On a phone it is no modal but the Instruments page (owner 2027-01-01: "The instrument dialog needs to be it's own
 * page on mobile", and of what it shows first: "The sound"): a view in the page's own flow, drawn by App while
 * useUIStore.instrumentsPage is set. The editor of the current instrument, its name at the top leading to the
 * instrument list, which is a part of the same page (PhoneInstrumentListPage). No Close: the bar of the views leaves it.
 *
 * Routes to specialized VST-style editors based on synth type:
 * - TB303 → VisualTB303Editor
 * - Furnace/FurnaceXXX → FurnaceEditor
 * - Buzzmachine/BuzzXXX → BuzzmachineEditor
 * - Sampler/Player/GranularSynth → SampleEditor
 * - Everything else → VisualSynthEditor
 */

import React, { useState, useCallback, useEffect, useLayoutEffect, useMemo, useRef } from 'react';
import { useInstrumentStore, buildInstrumentConfig, routeEngineUpdate, withOpenSettingsKept } from '@stores/useInstrumentStore';
import { applySynthTypeDefaults } from '@stores/instrument/synthTypeDefaults';
import { SYNTH_INFO, ALL_SYNTH_TYPES, getSynthInfo, getInstrumentSynthInfo } from '@constants/synthCategories';
import { UnifiedInstrumentEditor } from './editors';
import { TestKeyboard, CategorizedSynthSelector } from './shared';
import { hasBuiltInInput, hardwareUIIsDefault } from './hardware/HardwareUIWrapper';
import { useVibePanelShown } from './hardware/vibeView';
import { SavePresetDialog } from './presets';
import { InstrumentList } from './InstrumentList';
import * as LucideIcons from 'lucide-react';
import { X, Check, Search, Settings, Sparkles, Music2, Save, Keyboard, ChevronDown, ChevronUp, ChevronLeft, ChevronRight, ExternalLink, Plus } from 'lucide-react';
import { useUIStore } from '@stores/useUIStore';
import { isPanelPoppedOut, setPanelPoppedOut } from '@stores/useDockLayoutStore';
import { useSongCapabilities } from '@hooks/useSongCapabilities';
import { useResponsiveSafe } from '@/contexts/ResponsiveContext';
import { focusPopout } from '@components/ui/PopOutWindow';
import { CollapsedPanelStrip } from '@components/ui/CollapsedPanelStrip';
import { editorKeys, instrumentTouchLayout } from './mobile/instrumentTouchLayout';
import type { InstrumentConfig, SynthType } from '@typedefs/instrument';
import { ToneEngine } from '@engine/ToneEngine';
import { instrumentDisplayName } from '@/lib/instruments/instrumentDisplayName';
import { useInstrumentColorTable } from '@hooks/useInstrumentCategoryColor';
import { ChannelColorPicker } from '@components/tracker/ChannelColorPicker';
import { PhoneEditorHeader } from './mobile/PhoneEditorHeader';
import { PhoneSubPage } from './mobile/PhoneSubPage';
import { PhoneInstrumentListPage } from './mobile/PhoneInstrumentListPage';
import { SidewaysEditorContext } from './mobile/phoneEditorTabs';
import { SidewaysInstrumentKeys, UprightInstrumentKeys } from './mobile/PhoneInstrumentKeys';
import { useEditorStore } from '@stores/useEditorStore';
import { useModalClose } from '@hooks/useDialogKeyboard';
import { measureInstrumentEditorFirstPaint } from '@/lib/perf/instrumentEditorOpenMarks';
import { InstrumentEffectsModal } from '@components/effects/InstrumentEffectsModal';

import { Button } from '../ui/Button';
// ============================================================================
// SYNTH TYPE CATEGORIZATION HELPERS
// ============================================================================

type EditorTab = 'sound' | 'effects';

/** Static sub-component to avoid creating icon components during render */
const SynthIconDisplay: React.FC<{ iconName: string; size: number }> = ({ iconName, size }) => {
  const Icon = (LucideIcons as unknown as Record<string, React.ComponentType<{ size?: number; className?: string }>>)[iconName] || LucideIcons.Music2;
  return React.createElement(Icon, { size });
};

interface EditInstrumentModalProps {
  isOpen: boolean;
  onClose: () => void;
  /** Start in create mode with synth selection */
  createMode?: boolean;
}

export const EditInstrumentModal: React.FC<EditInstrumentModalProps> = ({
  isOpen,
  onClose,
  createMode = false,
}) => {
  // D1 phone-layout signal (coarse pointer + small screen), not raw width.
  const responsive = useResponsiveSafe();
  const { isPhone } = responsive;
  // Phone: a page in the flow, the list a part of it. Phone and tablet: 44 px targets (class instrument-touch). Desktop: unchanged.
  const touch = instrumentTouchLayout(responsive);
  // Held sideways: one top row, tabs at the left, keys below, beside the rail of the views.
  const sideways = isPhone && responsive.width > responsive.height;
  const [presetSlot, setPresetSlot] = useState<HTMLElement | null>(null);
  const sidewaysEditor = useMemo(() => (sideways ? { presetSlot } : null), [sideways, presetSlot]);
  const touchRoot = touch.touch ? ' instrument-touch pb-[env(safe-area-inset-bottom)]' : '';
  // Phone: the instrument list takes the page, and gives it back.
  const listShown = useUIStore((s) => s.instrumentsPage === 'list') && isPhone;
  const showList = useCallback((shown: boolean) => useUIStore.getState().showInstrumentsPage(shown ? 'list' : 'sound'), []);
  const { nameLength } = useSongCapabilities();
  const instruments = useInstrumentStore((state) => state.instruments);
  const currentInstrumentId = useInstrumentStore((state) => state.currentInstrumentId);
  const createInstrument = useInstrumentStore((state) => state.createInstrument);
  const updateInstrument = useInstrumentStore((state) => state.updateInstrument);
  const updateInstrumentRealtime = useInstrumentStore((state) => state.updateInstrumentRealtime);
  const instrumentColors = useInstrumentColorTable();
  const setPreviewInstrument = useInstrumentStore((state) => state.setPreviewInstrument);
  const setCurrentInstrument = useInstrumentStore((state) => state.setCurrentInstrument);

  // Compute currentInstrument from instruments and currentInstrumentId
  const currentInstrument = instruments.find((inst) => inst.id === currentInstrumentId) || null;

  // Create mode state
  const [isCreating, setIsCreating] = useState(createMode);
  const [selectedSynthType, setSelectedSynthType] = useState<SynthType>('Sampler');
  const [synthSearch, setSynthSearch] = useState('');
  const [instrumentName, setInstrumentName] = useState('Sampler');
  const [tempInstrument, setTempInstrument] = useState<InstrumentConfig | null>(null);
  const vibePanelShown = useVibePanelShown((isCreating ? tempInstrument : currentInstrument)?.synthType);
  // An upright phone always has its keys; elsewhere a panel with its own note input does without (editorKeys)
  const keysUnder = editorKeys({
    isPhone, sideways,
    ownInput: vibePanelShown || (!!currentInstrument && hasBuiltInInput(currentInstrument.synthType as SynthType)),
  });

  // Edit mode state
  const [activeTab, setActiveTab] = useState<EditorTab>('sound');
  // null = no click yet: a SuperCollider instrument has no other way to be heard, so it opens.
  const [keyboardChoice, setShowKeyboard] = useState<boolean | null>(null);
  const showKeyboard = keyboardChoice ?? currentInstrument?.synthType === 'SuperCollider';
  const [showSaveDialog, setShowSaveDialog] = useState(false);
  // Local, so the FX dialog stacks over this editor instead of replacing it in the global modal slot.
  const [showFx, setShowFx] = useState(false);
  const [showSynthBrowser, setShowSynthBrowser] = useState(false);
  // Add Instrument is drawn by an instrument list, and on a phone no list is on screen beside the sound: the
  // header's entry opened nothing, and the dialog came up later, with the next list. So the entry brings the page's
  // list with it, and the list leaves again with the dialog.
  const addDialogShown = useUIStore((s) => s.showNewInstrumentBrowser);
  const listCameWithAdd = useRef(false);
  const addFromPhoneHeader = useCallback(() => {
    listCameWithAdd.current = true;
    showList(true);
    useUIStore.getState().setShowNewInstrumentBrowser(true);
  }, [showList]);
  useEffect(() => {
    if (addDialogShown || !listCameWithAdd.current) return;
    listCameWithAdd.current = false;
    showList(false);
  }, [addDialogShown, showList]);

  // Left panel collapsed state (persisted)
  const [leftPanelCollapsed, setLeftPanelCollapsed] = useState(() => {
    try {
      const saved = localStorage.getItem('devilbox-editor-left-panel-collapsed');
      return saved === null ? true : saved === 'true'; // Default collapsed
    } catch {
      return true;
    }
  });

  // Persist left panel state
  useEffect(() => {
    try {
      localStorage.setItem('devilbox-editor-left-panel-collapsed', String(leftPanelCollapsed));
    } catch {
      // Ignore storage errors
    }
  }, [leftPanelCollapsed]);

  // Timing mark: start (useUIStore.openModal) -> first painted frame.
  useEffect(() => { measureInstrumentEditorFirstPaint(); }, []);

  const handleStartCreate = useCallback(() => {
    setIsCreating(true);
    setSelectedSynthType('Sampler');
    setInstrumentName('Sampler');
    setTempInstrument(createTempInstrument('Sampler'));
  }, []);

  // Start fresh when the dialog opens, and only then: a song change must not take the chosen synth away
  useEffect(() => {
    if (!isOpen) return;
    const frame = requestAnimationFrame(() => {
      if (createMode) {
        handleStartCreate();
      } else {
        setIsCreating(false);
        setTempInstrument(null);
      }
    });
    return () => cancelAnimationFrame(frame);
  }, [isOpen, createMode, handleStartCreate]);

  // Edit mode always has an instrument: the first when the chosen one is gone, a new one when there is none.
  // A phone's page says that the song has none and offers Add instead of starting one unasked.
  const firstInstrumentId = instruments[0]?.id;
  const needsInstrument = isOpen && !createMode && !isCreating && !currentInstrument;
  useEffect(() => {
    if (!needsInstrument) return;
    const frame = requestAnimationFrame(() => {
      if (firstInstrumentId !== undefined) setCurrentInstrument(firstInstrumentId);
      else if (!isPhone) handleStartCreate();
    });
    return () => cancelAnimationFrame(frame);
  }, [needsInstrument, firstInstrumentId, handleStartCreate, setCurrentInstrument, isPhone]);

  // Set preview instrument for MIDI keyboard in create mode
  useEffect(() => {
    if (isCreating && tempInstrument) {
      setPreviewInstrument(tempInstrument);
    }
  }, [isCreating, tempInstrument, setPreviewInstrument]);
  // Only on leaving create mode: clearing the preview disposes its synth, so never between two knob steps
  useEffect(() => {
    if (isCreating) return () => setPreviewInstrument(null);
  }, [isCreating, setPreviewInstrument]);

  // Handle close
  const handleClose = () => {
    setPreviewInstrument(null);
    setIsCreating(false);
    setTempInstrument(null);
    onClose();
  };

  // The synth browser lies over the editor and takes Escape first, the way every dialog does (document, capture, stopped
  // there). Without it the editor's own listener below was the only one: Escape closed browser and editor together.
  useModalClose({ isOpen: isOpen && showSynthBrowser, onClose: () => setShowSynthBrowser(false), enableEnter: false });

  // Handle Escape key to close modal. A phone's page has nothing to close but its list.
  useEffect(() => {
    if (!isOpen) return;

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        if (isPhone) {
          if (useUIStore.getState().instrumentsPage === 'list') { e.preventDefault(); showList(false); }
          return;
        }
        e.preventDefault();
        handleClose();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isOpen, handleClose, isPhone, showList]);

  // getIcon removed - using SynthIconDisplay sub-component at module scope instead

  // Filter synths based on search
  const filteredSynths = ALL_SYNTH_TYPES.filter((synthType) => {
    if (!synthSearch.trim()) return true;
    const synth = SYNTH_INFO[synthType];
    const query = synthSearch.toLowerCase();
    return (
      synth.name.toLowerCase().includes(query) ||
      synth.shortName.toLowerCase().includes(query) ||
      synth.description.toLowerCase().includes(query) ||
      synth.bestFor.some((tag) => tag.toLowerCase().includes(query))
    );
  });

  // Handle synth type selection in create mode
  const handleSelectSynth = (synthType: SynthType) => {
    ToneEngine.getInstance().invalidateInstrument(-1);
    setSelectedSynthType(synthType);
    setTempInstrument(createTempInstrument(synthType));
    setInstrumentName(getSynthInfo(synthType).name);
  };

  // Handle saving new instrument
  const handleSaveNew = () => {
    setPreviewInstrument(null);
    const newId = createInstrument();
    if (tempInstrument) {
      updateInstrument(newId, {
        ...tempInstrument,
        name: instrumentName,
      });
    }
    setCurrentInstrument(newId);
    setIsCreating(false);
    setTempInstrument(null);
  };

  // Handle pop-out: if hardware UI → pop out just the HW canvas, otherwise full editor
  const handlePopOut = () => {
    const inst = isCreating ? tempInstrument : currentInstrument;
    const isHW = inst && hardwareUIIsDefault(inst.synthType);

    if (isHW) {
      // Pop out just the hardware UI (compact canvas window)
      if (isPanelPoppedOut('hardware-ui')) {
        focusPopout('DEViLBOX — Hardware UI');
        onClose();
        return;
      }
      onClose();
      setPanelPoppedOut('hardware-ui', true, { w: 900, h: 750 });
    } else {
      // Pop out full instrument editor
      if (isPanelPoppedOut('instrument-editor')) {
        focusPopout('DEViLBOX — Instrument Editor');
        onClose();
        return;
      }
      setPreviewInstrument(null);
      setIsCreating(false);
      setTempInstrument(null);
      onClose();
      setPanelPoppedOut('instrument-editor', true, { w: 1000, h: 800 });
    }
  };

  // Update temp instrument in create mode
  const tempInstrumentRef = useRef(tempInstrument);
  // Layout effect: set in the commit that shows the panel, so an edit right after it is not dropped
  useLayoutEffect(() => { tempInstrumentRef.current = tempInstrument; }, [tempInstrument]);
  const handleUpdateTempInstrument = useCallback((updates: Partial<InstrumentConfig>) => {
    const prev = tempInstrumentRef.current;
    if (!prev) return;
    updates = withOpenSettingsKept(prev, updates);
    // The chip panels send only the knob that moved: merged key by key, as updateInstrument does
    const merged: InstrumentConfig = {
      ...prev, ...updates, ...(updates.parameters && { parameters: { ...prev.parameters, ...updates.parameters } }),
    };
    tempInstrumentRef.current = merged; // the next knob step can come before the render
    setTempInstrument(merged);

    // A knob goes to the sounding preview voice; only a change it cannot take live builds the voice again
    const engine = ToneEngine.getInstance();
    if (Object.keys(updates).every((key) => key === 'volume' || key === 'pan' || key === 'name')) {
      if (updates.volume !== undefined) engine.setInstrumentVolume(-1, merged.synthType, merged.volume);
      return;
    }
    let live = false;
    try {
      live = !updates.synthType && routeEngineUpdate(engine, -1, merged, updates, prev) !== null;
    } catch (error) {
      console.warn('[EditInstrumentModal] Live update of the preview failed, building it again:', error);
    }
    if (!live) engine.invalidateInstrument(-1);
  }, []);

  // Handle synth type change from browse tab
  const handleSynthTypeChange = useCallback(() => {
    setActiveTab('sound');
  }, [setActiveTab]) as (synthType: SynthType) => void;

  // Navigate to previous/next instrument
  const sortedInstruments = [...instruments].sort((a, b) => a.id - b.id);
  const currentIndex = sortedInstruments.findIndex((i) => i.id === currentInstrumentId);

  const handlePrevInstrument = useCallback(() => {
    if (currentIndex > 0) {
      setCurrentInstrument(sortedInstruments[currentIndex - 1].id);
    } else if (sortedInstruments.length > 0) {
      // Wrap to last instrument
      setCurrentInstrument(sortedInstruments[sortedInstruments.length - 1].id);
    }
  }, [currentIndex, sortedInstruments, setCurrentInstrument]);

  const handleNextInstrument = useCallback(() => {
    if (currentIndex < sortedInstruments.length - 1) {
      setCurrentInstrument(sortedInstruments[currentIndex + 1].id);
    } else if (sortedInstruments.length > 0) {
      // Wrap to first instrument
      setCurrentInstrument(sortedInstruments[0].id);
    }
  }, [currentIndex, sortedInstruments, setCurrentInstrument]);

  if (!isOpen) return null;

  // Get current instrument info
  const instrument = isCreating ? tempInstrument : currentInstrument;
  const synthInfo = instrument?.synthType ? getInstrumentSynthInfo(instrument) : getSynthInfo('Sampler');
  // Icon rendered via SynthIconDisplay sub-component (module scope)

  // CREATE MODE UI
  if (isCreating) {
    return (
      <div className="fixed inset-0 z-[99990] flex items-center justify-center bg-dark-bg/90">
        <div className={`w-full h-full bg-dark-bg flex flex-col overflow-hidden${touchRoot}`}>
          {/* Header */}
          <div className="flex flex-wrap items-center justify-between gap-2 px-4 py-2 bg-dark-bgSecondary border-b border-dark-border shrink-0">
            <div className="flex items-center gap-3 min-w-0">
              <div className={`p-1.5 rounded ${synthInfo.color} bg-dark-bgTertiary`}>
                <SynthIconDisplay iconName={synthInfo.icon} size={18} />
              </div>
              <div className="flex flex-wrap items-center gap-x-3 gap-y-1 min-w-0">
                <h2 className="text-text-primary font-bold text-sm">CREATE INSTRUMENT</h2>
                <input
                  type="text"
                  value={instrumentName}
                  maxLength={nameLength ?? undefined}
                  onChange={(e) => setInstrumentName(e.target.value)}
                  className="min-w-0 px-3 py-1 text-sm bg-dark-bg border border-dark-border text-text-primary rounded focus:border-accent-primary focus:outline-none font-mono"
                  placeholder="Instrument name..."
                />
              </div>
            </div>
            <div className="flex items-center gap-3">
              <Button variant="ghost" size="sm"
                onClick={handleClose}
                className="flex items-center gap-1.5 px-4 py-2 bg-accent-error/30 text-accent-error text-sm hover:bg-accent-error/35 hover:text-accent-error transition-colors rounded border border-accent-error"
              >
                <X size={14} />
                Cancel
              </Button>
              <Button variant="ghost" size="sm"
                onClick={handleSaveNew}
                disabled={!instrumentName.trim()}
                className="flex items-center gap-1.5 px-4 py-2 bg-accent-success text-text-inverse text-sm hover:bg-accent-success transition-colors rounded disabled:opacity-50 disabled:cursor-not-allowed"
              >
                <Check size={14} />
                Add Instrument
              </Button>
            </div>
          </div>

          {/* Main Content - Two Column Layout */}
          <div className={`flex-1 flex overflow-hidden ${isPhone ? 'flex-col' : ''}`}>
            {/* Left: Synth Selection (phone: a strip above the editor, so Cancel and Add Instrument stay on screen) */}
            <div className={`shrink-0 bg-dark-bgSecondary border-dark-border flex flex-col ${isPhone ? 'w-full max-h-[30vh] border-b' : 'w-64 border-r'}`}>
              {/* Search */}
              <div className="p-2 border-b border-dark-border">
                <div className="relative">
                  <Search size={14} className="absolute left-2 top-1/2 -translate-y-1/2 text-text-muted" />
                  <input
                    type="text"
                    value={synthSearch}
                    onChange={(e) => setSynthSearch(e.target.value)}
                    placeholder="Search synths..."
                    className="w-full pl-7 pr-2 py-1.5 text-xs bg-dark-bg border border-dark-border text-text-primary rounded focus:border-accent-primary focus:outline-none"
                  />
                </div>
              </div>

              {/* Synth List */}
              <div className="flex-1 overflow-y-auto scrollbar-modern">
                {filteredSynths.map((synthType) => {
                  const synth = SYNTH_INFO[synthType];
                  const isSelected = selectedSynthType === synthType;

                  return (
                    <Button variant="default" size="sm"
                      key={synthType}
                      onClick={() => handleSelectSynth(synthType)}
                      className={`
                        w-full px-2 py-1.5 text-left transition-all flex items-center gap-2 border-b border-dark-border
                        ${isSelected
                          ? 'bg-accent-primary text-dark-bg'
                          : 'hover:bg-dark-bgTertiary'
                        }
                      `}
                    >
                      <SynthIconDisplay iconName={synth.icon} size={14} />
                      <div className="flex-1 min-w-0">
                        <div className={`font-bold text-xs truncate ${isSelected ? 'text-dark-bg' : 'text-text-primary'}`}>
                          {synth.shortName}
                        </div>
                        <div className={`text-[10px] truncate ${isSelected ? 'text-dark-bg/70' : 'text-text-muted'}`}>
                          {synth.bestFor[0]}
                        </div>
                      </div>
                    </Button>
                  );
                })}
                {filteredSynths.length === 0 && (
                  <div className="text-center py-4 text-text-muted text-xs">
                    No synths found
                  </div>
                )}
              </div>
            </div>

            {/* Right: Editor + Keyboard */}
            <div className="flex-1 flex flex-col overflow-hidden">
              {/* Editor - Route to specialized editor based on synth type */}
              <div className="flex-1 overflow-y-auto scrollbar-modern">
                {tempInstrument && (
                  <InstrumentEditor
                    instrument={tempInstrument}
                    onChange={handleUpdateTempInstrument}
                  />
                )}
              </div>

              {/* Test Keyboard — hidden when hardware UI has its own step sequencer/keyboard */}
              {tempInstrument && !hasBuiltInInput(tempInstrument.synthType as SynthType) && !vibePanelShown && (
                <div className="p-2 border-t border-dark-border bg-dark-bgSecondary shrink-0">
                  <TestKeyboard instrument={tempInstrument} />
                </div>
              )}
            </div>
          </div>
        </div>
      </div>
    );
  }

  // Tab definitions
  const tabs = [
    { id: 'sound' as const, label: 'Sound', icon: Settings },
    { id: 'effects' as const, label: 'Effects', icon: Sparkles },
  ];

  // Phone: a part of the page (the list, the synth browser) lies over the sound, which stays mounted under it.
  const covered = isPhone && (listShown || showSynthBrowser);
  const content = (
      <>
        <div className={isPhone ? `flex flex-1 min-h-0${covered ? ' invisible' : ''}` : 'flex h-full'} inert={covered}>
          {/* Left Sidebar: Instrument List (Collapsible) — hidden on mobile */}
          {!isPhone && <div className={`border-r border-dark-border flex-shrink-0 bg-dark-bgSecondary transition-all duration-200 ${leftPanelCollapsed ? (touch.touch ? 'w-11' : 'w-8') : 'w-fit min-w-52 max-w-[26rem]'}`}>
            {leftPanelCollapsed ? (
              // Collapsed state - just show expand button
              <CollapsedPanelStrip
                side="left"
                label="Instruments"
                onClick={() => setLeftPanelCollapsed(false)}
                title="Show instrument list"
              />
            ) : (
              // Expanded state - show instrument list with collapse button
              <div className="h-full flex flex-col">
                <div className="flex items-center justify-between px-2 py-1 border-b border-dark-border">
                  <span className="text-xs font-medium text-text-muted">Instruments</span>
                  <Button variant="default" size="sm"
                    onClick={() => setLeftPanelCollapsed(true)}
                    className="p-1 text-text-muted hover:text-text-primary hover:bg-dark-bgTertiary rounded transition-colors"
                    title="Hide instrument list"
                  >
                    <ChevronLeft size={14} />
                  </Button>
                </div>
                <div className="flex-1 overflow-hidden">
                  <InstrumentList
                    maxHeight="100%"
                    showActions={true}
                    onCreateNew={handleStartCreate}
                  />
                </div>
              </div>
            )}
          </div>}

          {/* Main Content Area */}
          <div data-lit-plate className="flex-1 flex flex-col min-w-0">
            {currentInstrument ? (
              <>
                {/* Header with integrated Sound/Effects tabs */}
                {touch.list === 'sheet' ? (
                  /* Phone, upright or sideways: one row, the rest in its menu */
                  <PhoneEditorHeader
                    slot={currentInstrument.id.toString(16).toUpperCase().padStart(2, '0')}
                    slotColor={instrumentColors[currentInstrument.id]?.[1]}
                    displayName={instrumentDisplayName(currentInstrument)}
                    name={currentInstrument.name}
                    nameLength={nameLength}
                    typeName={synthInfo?.name || currentInstrument.synthType}
                    color={currentInstrument.color ?? null}
                    single={sortedInstruments.length < 2}
                    onPrev={handlePrevInstrument}
                    onNext={handleNextInstrument}
                    onOpenList={() => showList(true)}
                    onEffects={() => setShowFx(true)}
                    onRename={(name) => updateInstrument(currentInstrument.id, { name })}
                    onBrowseSynths={() => setShowSynthBrowser(true)}
                    onAddInstrument={addFromPhoneHeader}
                    onSavePreset={() => setShowSaveDialog(true)}
                    onColor={(color) => updateInstrument(currentInstrument.id, { color: color ?? undefined })}
                    onPopOut={handlePopOut}
                    presetSlot={sideways ? setPresetSlot : undefined}
                    onOctave={sideways ? (by) => { const s = useEditorStore.getState(); s.setCurrentOctave(s.currentOctave + by); } : undefined}
                  />
                ) : (
                <div className="flex flex-wrap items-center justify-between gap-2 px-4 py-2 border-b border-dark-border bg-dark-bgSecondary shrink-0">
                  <div className="flex flex-wrap items-center gap-2 min-w-0">
                    {/* Previous Instrument Button */}
                    <Button variant="default" size="sm"
                      onClick={handlePrevInstrument}
                      className="p-1.5 rounded hover:bg-dark-bgTertiary text-text-muted hover:text-text-primary transition-colors"
                      title="Previous instrument"
                    >
                      <ChevronLeft size={20} />
                    </Button>

                    <div data-lamp-print className={`p-2 rounded-lg bg-dark-bg ${synthInfo?.color || 'text-text-primary'}`}>
                      <SynthIconDisplay iconName={synthInfo.icon} size={20} />
                    </div>
                    <div>
                      <div className="flex items-center gap-1">
                        <input
                          type="text"
                          value={currentInstrument.name}
                          maxLength={nameLength ?? undefined}
                          placeholder={instrumentDisplayName(currentInstrument)}
                          onChange={(e) => updateInstrument(currentInstrument.id, { name: e.target.value })}
                          className="bg-transparent text-text-primary font-semibold text-lg focus:outline-none focus:ring-1 focus:ring-accent-primary rounded px-1 -ml-1"
                        />
                        <span className="text-xs text-text-muted font-mono">
                          ({currentIndex + 1}/{sortedInstruments.length})
                        </span>
                      </div>
                      <p className="text-xs text-text-muted">
                        {synthInfo?.name || currentInstrument.synthType} <span className="opacity-50">|</span> ID: <span style={{ color: instrumentColors[currentInstrument.id]?.[1] }}>{currentInstrument.id.toString(16).toUpperCase().padStart(2, '0')}</span>
                        <ChannelColorPicker
                          title="Instrument Color"
                          resetLabel="Reset to category colour"
                          currentColor={currentInstrument.color ?? null}
                          onColorSelect={(color) => updateInstrument(currentInstrument.id, { color: color ?? undefined })}
                        />
                      </p>
                    </div>

                    {/* Next Instrument Button */}
                    <Button variant="default" size="sm"
                      onClick={handleNextInstrument}
                      className="p-1.5 rounded hover:bg-dark-bgTertiary text-text-muted hover:text-text-primary transition-colors"
                      title="Next instrument"
                    >
                      <ChevronRight size={20} />
                    </Button>

                    {/* Sound / Effects tabs — integrated into header */}
                    <div className="flex items-center gap-1 ml-4 pl-4 border-l border-dark-border">
                      {tabs.map((tab) => {
                        const TabIcon = tab.icon;
                        const isActive = activeTab === tab.id;

                        return (
                          <Button variant="default" size="sm" data-ui="button" aria-pressed={isActive}
                            key={tab.id}
                            // Effects opens the same full FX editor as Ctrl+Shift+F; closing it returns here (modalReturn).
                            onClick={() => (tab.id === 'effects' ? setShowFx(true) : setActiveTab(tab.id))}
                            className={`
                              flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-sm font-medium transition-all border
                              ${isActive
                                ? 'bg-dark-bg text-accent-primary border-accent-primary'
                                : 'text-text-muted hover:text-text-primary hover:bg-dark-bg border-transparent'
                              }
                            `}
                          >
                            <TabIcon size={14} />
                            {tab.label}
                          </Button>
                        );
                      })}
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center justify-end gap-2 min-w-0 ml-auto">
                    <Button variant="default" size="sm" data-ui="button"
                      onClick={() => setShowSynthBrowser(true)}
                      className="flex items-center gap-1.5 px-3 py-1.5 rounded bg-dark-bg hover:bg-dark-bgTertiary text-text-primary transition-colors text-sm border border-dark-border"
                      title="Change synth type"
                    >
                      <Music2 size={14} />
                      Browse Synths
                    </Button>
                    <Button variant="default" size="sm" data-ui="button"
                      onClick={() => useUIStore.getState().setShowNewInstrumentBrowser(true)}
                      className="flex items-center gap-1.5 px-3 py-1.5 rounded bg-dark-bg hover:bg-dark-bgTertiary text-accent-success transition-colors text-sm border border-accent-success/30 hover:border-accent-success"
                      title="Add new instrument"
                    >
                      <Plus size={14} />
                      Add Instrument
                    </Button>
                    <Button variant="default" size="sm" data-ui="button"
                      onClick={() => setShowSaveDialog(true)}
                      className="flex items-center gap-1.5 px-3 py-1.5 rounded bg-dark-bg hover:bg-dark-bgTertiary text-text-primary transition-colors text-sm border border-dark-border"
                      title="Save as preset"
                    >
                      <Save size={14} />
                      Save
                    </Button>
                    <Button variant="default" size="sm" data-ui="button"
                      onClick={handlePopOut}
                      className="flex items-center gap-1.5 px-3 py-1.5 rounded bg-dark-bg hover:bg-dark-bgTertiary text-text-primary transition-colors text-sm border border-dark-border"
                      title="Pop out to separate window"
                    >
                      <ExternalLink size={14} />
                      Pop Out
                    </Button>
                    <Button variant="default" size="sm" data-ui="button"
                      onClick={handleClose}
                      className="flex items-center gap-2 px-3 py-1.5 rounded-lg bg-dark-bg hover:bg-dark-bgHover transition-colors text-text-muted hover:text-text-primary border border-dark-border"
                      title="Close (Escape)"
                    >
                      <X size={18} />
                      <span className="text-sm font-medium">Close</span>
                    </Button>
                  </div>
                </div>
                )}

                {/* Tab Content */}
                <div data-editor-scroll="" className={`flex-1 overflow-y-auto scrollbar-modern${sideways ? ' min-h-0' : ''}`}>
                  {activeTab === 'sound' && (
                    <SidewaysEditorContext.Provider value={sidewaysEditor}>
                      <InstrumentEditor
                        instrument={currentInstrument}
                        onChange={(updates) => updateInstrumentRealtime(currentInstrument.id, updates)}
                      />
                    </SidewaysEditorContext.Provider>
                  )}

                </div>

                {/* Synth Browser Modal (phone: a part of the page, below) */}
                {showSynthBrowser && !isPhone && (
                  <div className="absolute inset-0 z-[99990] bg-dark-bg/80 flex items-center justify-center">
                    <div data-synth-browser-ground className="bg-dark-bg border border-dark-border rounded-lg shadow-2xl w-[90%] max-w-4xl max-h-[85vh] flex flex-col">
                      <div className="flex items-center justify-between px-4 py-3 border-b border-dark-border">
                        <h3 className="text-lg font-semibold text-text-primary flex items-center gap-2">
                          <Music2 size={20} className="text-accent-primary" />
                          Browse Synth Types
                        </h3>
                        <Button variant="default" size="sm"
                          onClick={() => setShowSynthBrowser(false)}
                          className="p-1.5 rounded hover:bg-dark-bgHover text-text-muted hover:text-text-primary transition-colors"
                        >
                          <X size={18} />
                        </Button>
                      </div>
                      <div className="flex-1 overflow-y-auto p-4">
                        <CategorizedSynthSelector
                          onSelect={(type) => {
                            handleSynthTypeChange(type);
                            setShowSynthBrowser(false);
                          }}
                        />
                      </div>
                    </div>
                  </div>
                )}
              </>
            ) : isPhone ? (
              /* Phone: a song without instruments says so. With instruments the first one is on its way (needsInstrument). */
              instruments.length === 0 && (
                <div data-instruments-empty="" className="flex-1 flex flex-col">
                  <div className="shrink-0 flex items-center min-h-[52px] px-3 border-b border-dark-border bg-dark-bgSecondary">
                    <h2 className="text-xs font-medium text-text-primary">Instruments</h2>
                  </div>
                  <div className="flex-1 flex flex-col items-center justify-center gap-3 px-6 text-center">
                    <Music2 size={40} className="text-text-muted opacity-50" />
                    <p className="text-xs text-text-primary">This song has no instruments</p>
                    <p className="text-[11px] text-text-muted">Add a synth, a preset or a sample to play and to write notes with.</p>
                    <Button variant="primary" size="sm" onClick={addFromPhoneHeader} icon={<Plus size={16} />} className="min-h-[44px] px-4 gap-1.5">
                      Add Instrument
                    </Button>
                  </div>
                </div>
              )
            ) : (
              /* No instrument selected - show prompt */
              <div className="flex-1 flex flex-col">
                <div className="flex items-center justify-between px-4 py-3 border-b border-dark-border bg-dark-bgSecondary">
                  <h2 className="text-lg font-semibold text-text-primary">Instrument Editor</h2>
                  <Button variant="default" size="sm" data-ui="button"
                    onClick={handleClose}
                    className="flex items-center gap-2 px-3 py-2 rounded-lg bg-dark-bg hover:bg-dark-bgHover transition-colors text-text-muted hover:text-text-primary border border-dark-border"
                    title="Close (Escape)"
                  >
                    <X size={18} />
                    <span className="text-sm font-medium">Close</span>
                  </Button>
                </div>
                <div className="flex-1 flex items-center justify-center">
                  <div className="text-center">
                    <Music2 size={48} className="mx-auto mb-4 opacity-50 text-text-muted" />
                    <p className="text-text-muted mb-2">No instrument selected</p>
                    <p className="text-text-muted text-sm mb-4">Select an instrument from the list or create a new one</p>
                    <Button variant="primary" size="sm" data-ui="button"
                      onClick={handleStartCreate}
                      className="flex items-center gap-2 px-4 py-2 bg-accent-primary rounded-lg text-text-inverse hover:bg-accent-primary/80 transition-colors mx-auto"
                    >
                      <LucideIcons.Plus size={16} />
                      Create Instrument
                    </Button>
                  </div>
                </div>
              </div>
            )}

            {/* Test Keyboard (Collapsible) — hidden when hardware UI has its own input */}
            {currentInstrument && keysUnder === 'sideways' && (
              <SidewaysInstrumentKeys key={currentInstrument.id} instrument={currentInstrument} />
            )}
            {currentInstrument && keysUnder === 'upright' && (
              <UprightInstrumentKeys key={currentInstrument.id} instrument={currentInstrument} />
            )}
            {currentInstrument && keysUnder === 'desktop' && (
              <div className="border-t border-dark-border">
                <Button variant="default" size="sm"
                  onClick={() => setShowKeyboard(!showKeyboard)}
                  className="w-full px-4 py-2 flex items-center justify-between text-sm text-text-muted hover:text-text-primary hover:bg-dark-bgHover transition-colors"
                >
                  <span className="flex items-center gap-2">
                    <Keyboard size={14} />
                    Test Keyboard
                  </span>
                  {showKeyboard ? <ChevronDown size={14} /> : <ChevronUp size={14} />}
                </Button>

                {showKeyboard && (
                  <div className="p-4 bg-dark-bgSecondary">
                    <TestKeyboard instrument={currentInstrument} />
                  </div>
                )}
              </div>
            )}
          </div>
        </div>

        {/* Save Preset Dialog */}
        {showSaveDialog && currentInstrument && (
          <SavePresetDialog
            instrument={currentInstrument}
            onClose={() => setShowSaveDialog(false)}
          />
        )}
        <InstrumentEffectsModal isOpen={showFx} onClose={() => setShowFx(false)} />
        {/* Phone: the instrument list and the synth browser are parts of the page, with a back arrow */}
        {listShown && <PhoneInstrumentListPage onBack={() => showList(false)} />}
        {isPhone && showSynthBrowser && !listShown && (
          <PhoneSubPage title="Browse Synths" onBack={() => setShowSynthBrowser(false)}>
            <div data-synth-browser-ground className="h-full overflow-y-auto overscroll-contain p-2">
              <CategorizedSynthSelector
                onSelect={(type) => {
                  handleSynthTypeChange(type);
                  setShowSynthBrowser(false);
                }}
              />
            </div>
          </PhoneSubPage>
        )}
      </>
  );

  return isPhone ? (
    <div
      data-instruments-page=""
      data-sideways-editor={sideways ? '' : undefined}
      className={`relative flex-1 min-w-0 min-h-0 flex flex-col overflow-hidden bg-dark-bg instrument-touch${sideways ? '' : ' safe-area-top'}`}
    >
      {content}
    </div>
  ) : (
    <div className="fixed inset-0 z-[99990] bg-dark-bg/90">
      <div className={`bg-dark-bg w-full h-full flex flex-col overflow-hidden${touchRoot}`}>
        {content}
      </div>
    </div>
  );
};

// ============================================================================
// INSTRUMENT EDITOR COMPONENT - Uses UnifiedInstrumentEditor
// ============================================================================

interface InstrumentEditorProps {
  instrument: InstrumentConfig;
  onChange: (updates: Partial<InstrumentConfig>) => void;
}

/**
 * InstrumentEditor - Wrapper that renders the UnifiedInstrumentEditor
 *
 * This component provides a clean interface for both create mode and edit mode
 * while delegating all the rendering logic to UnifiedInstrumentEditor.
 */
const InstrumentEditor: React.FC<InstrumentEditorProps> = ({ instrument, onChange }) => {
  return (
    <UnifiedInstrumentEditor
      instrument={instrument}
      onChange={onChange}
    />
  );
};

// ============================================================================
// CREATE TEMP INSTRUMENT - Initializes config for any synth type
// ============================================================================

/**
 * Create a temporary instrument config for a given synth type.
 * Always applies the first available factory preset so synths produce
 * musically useful sound out of the box (e.g. V2 needs patch data, MAME chips need _program).
 */
export function createTempInstrument(synthType: SynthType): InstrumentConfig {
  // Same construction as a synth switch in the store (applySynthTypeDefaults): structural sub-configs,
  // variant markers and the first factory preset all come from that one place.
  const base = buildInstrumentConfig(-1, {
    name: getSynthInfo(synthType).name,
    type: 'synth',
    volume: -6,
    pan: 0,
    effects: [],
    synthType,
  });
  applySynthTypeDefaults(base, synthType, false);
  return base;
}

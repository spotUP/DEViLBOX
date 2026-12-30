/**
 * EditorControlsBar — Compact toolbar between FT2Toolbar and the pattern editor.
 *
 * Contains: view mode selector, hardware preset,
 * channel selector, ghost/edit/auto toggles, REC, mute, scrolling mode,
 * groove, play time / song length, FPS, and status message.
 *
 * Extracted from TrackerView.tsx to be reusable in both DOM and GL modes.
 */

import React, { useState, useEffect } from 'react';
import { ChevronLeft, ChevronRight, Columns2, Library, Mic, SlidersVertical } from 'lucide-react';
import { useUIStore } from '@stores';
import { useAudioStore } from '@stores/useAudioStore';
import { masterFxButtonState } from '@/lib/audio/masterFxButtonState';
import { useSettingsStore } from '@stores/useSettingsStore';
import { useDrumPadStore } from '@stores/useDrumPadStore';
import { usePatternLibraryStore } from '@stores/usePatternLibraryStore';
import { setSplitOpen, useSplitPatternStore } from '@stores/useSplitPatternStore';
import { useFormatStore } from '@stores/useFormatStore';
import { useResponsiveSafe } from '@/contexts/ResponsiveContext';
import { TabStrip } from '@components/ui/TabStrip';
import { useEditorControls } from '@hooks/views/useEditorControls';
import { BG_MODES, getBgModeLabel } from './TrackerVisualBackground';
import { useSongCapabilities } from '@hooks/useSongCapabilities';
import { hasOwnGridEditor, trackerViewFits } from '@lib/formats/songCapabilities';
import { Button } from '@components/ui/Button';
import { CustomSelect } from '@components/common/CustomSelect';
import { Fader } from '@components/controls/Fader';
import { MasterFxSwitch } from '@components/effects/MasterFxSwitch';
import { SongTimeReadout } from './FT2Toolbar/SongTimeReadout';
import { SongLoadMeter } from './SongLoadMeter';
import { GrooveSettingsModal } from '@components/dialogs/GrooveSettingsModal';
import { GROOVE_TEMPLATES } from '@typedefs/audio';
import {
  Activity,
} from 'lucide-react';

import { type TrackerViewMode } from '@stores/useUIStore';
import { FormatDocsHelp } from '@components/instruments/shared/FormatDocsHelp';
import { useMobilePanelStore } from '@stores/useMobilePanelStore';
import { SheetAction, SheetBody, SheetSection, SheetSwitch, usePhonePanelBody } from './mobile/sheetParts';

export interface EditorControlsBarProps {
  viewMode: TrackerViewMode;
  onViewModeChange: (mode: TrackerViewMode) => void;
  gridChannelIndex: number;
  onGridChannelChange: (idx: number) => void;
  /** When provided, renders an "Auto" button that triggers this callback */
  onShowAutomation?: () => void;
  /** Optional drumpad callback override (defaults to openModal('drumpads')) */
  onShowDrumpads?: () => void;
  /** Voice to Notes panel toggle */
  showVoicePanel?: boolean;
  onToggleVoicePanel?: () => void;
}

export const EditorControlsBar: React.FC<EditorControlsBarProps> = React.memo(({
  viewMode,
  onViewModeChange: _onViewModeChange,
  gridChannelIndex,
  onGridChannelChange,
  onShowAutomation,
  onShowDrumpads: onShowDrumpadsProp,
  showVoicePanel,
  onToggleVoicePanel,
}) => {
  // ── Shared hook ───────────────────────────────────────────────────────────
  const c = useEditorControls({
    onShowAutomation,
    onShowDrumpads: onShowDrumpadsProp,
  });

  // ── Local state ──────────────────────────────────────────────────────────
  const [showGrooveSettings, setShowGrooveSettings] = useState(false);

  // Volume
  const masterVolume = useAudioStore(s => s.masterVolume);
  const setMasterVolume = useAudioStore(s => s.setMasterVolume);
  const limiterEnabled = useAudioStore(s => s.masterLimiterEnabled);
  const setLimiterEnabled = useAudioStore(s => s.setMasterLimiterEnabled);

  // DOM-only: UI store for view-mode switching and groove dialog command
  const modalOpen = useUIStore(s => s.modalOpen);
  const masterFxBypassed = useAudioStore(s => s.masterEffectsBypassed);
  const libraryOpen = usePatternLibraryStore((st) => st.panelOpen);
  const bottomPanel = useUIStore((s) => s.bottomPanel);
  const mixerOpen = bottomPanel === 'mixer';
  const dubOpen = bottomPanel === 'dub';
  const dubBusOn = useDrumPadStore((s) => s.dubBus.enabled);
  const splitOpen = useSplitPatternStore((s) => s.open);
  const splitStacked = useSplitPatternStore((s) => s.stacked);
  const standardGrid = useFormatStore((s) => !hasOwnGridEditor(s.editorMode));
  const { isWide } = useResponsiveSafe();
  const masterFx = masterFxButtonState(useAudioStore(s => s.masterEffects), modalOpen === 'masterFx', masterFxBypassed);
  const dialogOpen = useUIStore(s => s.dialogOpen);
  const closeDialogCommand = useUIStore(s => s.closeDialogCommand);

  // Handle groove-settings dialog command from keyboard shortcuts. The command is
  // cleared at once (here and in TrackerView), so the open dialog is kept locally.
  const [lastDialogCommand, setLastDialogCommand] = useState<typeof dialogOpen>(null);
  if (dialogOpen !== lastDialogCommand) {
    setLastDialogCommand(dialogOpen);
    if (dialogOpen === 'groove-settings') setShowGrooveSettings(true);
  }
  useEffect(() => {
    if (dialogOpen === 'groove-settings') closeDialogCommand();
  }, [dialogOpen, closeDialogCommand]);

  const caps = useSongCapabilities();

  const { fps } = c;
  const { quality, averageFps: avgFps } = fps;

  const upright = usePhonePanelBody();
  const views = [
    { value: 'tracker', label: 'Tracker' },
    { value: 'matrix', label: 'Matrix' },
    { value: 'grid', label: 'Grid' },
    { value: 'pianoroll', label: 'Piano Roll' },
  ].filter((o) => trackerViewFits(caps, o.value));

  // A phone held upright: everything on one sheet as large buttons, the choice of view first. Mixer, Dub Deck and
  // Pattern Library are in the Panels box and Record is in the top row, so they are not said twice here.
  if (upright) {
    const closeSheet = () => useMobilePanelStore.getState().closePanel();
    const qualityClass = quality === 'low' ? 'text-accent-error' : quality === 'medium' ? 'text-accent-warning' : 'text-text-secondary';
    return (
      <SheetBody name="editor">
        <SheetSection title="View" className="grid grid-cols-4 gap-1 max-[359px]:grid-cols-2">
          {views.map((view) => (
            <SheetSwitch key={view.value} on={viewMode === view.value} onClick={() => _onViewModeChange(view.value as TrackerViewMode)}>{view.label}</SheetSwitch>
          ))}
        </SheetSection>
        {(viewMode === 'grid' || viewMode === 'pianoroll') && (
          <SheetSection title="Channel" className="flex [&_button]:min-h-[44px]">
            <CustomSelect
              value={String(gridChannelIndex)}
              onChange={(v) => onGridChannelChange(Number(v))}
              options={Array.from({ length: c.channelCount }, (_, idx) => ({ value: String(idx), label: `Channel ${idx + 1}` }))}
            />
          </SheetSection>
        )}
        <SheetSection title="Master volume" className="flex flex-col gap-1">
          <div className="flex items-center gap-2">
            <div className="min-w-0 flex-1">
              <Fader orientation="horizontal" size="touch" fillWidth min={-60} max={0} value={masterVolume}
                onChange={(v) => setMasterVolume(Math.round(v))} doubleClickValue={0} title={`Master Volume: ${Math.round(masterVolume)} dB`} />
            </div>
            <span className="w-12 shrink-0 text-right font-mono text-xs text-text-primary">{Math.round(masterVolume)} dB</span>
          </div>
          <div className="grid grid-cols-3 gap-1">
            <SheetSwitch on={limiterEnabled} onClick={() => setLimiterEnabled(!limiterEnabled)} title={limiterEnabled ? 'Master limiter on' : 'Master limiter off'}>Limiter</SheetSwitch>
            <SheetSwitch on={c.masterMuted} onClick={c.handleToggleMute} title={c.masterMuted ? 'Unmute master output' : 'Mute master output'}>{c.masterMuted ? 'Unmute' : 'Mute'}</SheetSwitch>
            <div className="flex h-11 items-center justify-center gap-2 rounded border border-dark-borderLight bg-dark-bgTertiary px-1">
              <span className="text-[11px] text-text-secondary">Effects</span>
              <MasterFxSwitch onEmptyChain={() => { closeSheet(); useUIStore.getState().openModal('masterFx'); }} />
            </div>
          </div>
        </SheetSection>
        <SheetSection title="Tools">
          <SheetSwitch on={modalOpen === 'masterFx'} onClick={() => { closeSheet(); useUIStore.getState().openModal('masterFx'); }} title={masterFx.title}>Master effects{masterFx.activeCount > 0 ? ` (${masterFx.activeCount})` : ''}</SheetSwitch>
          {viewMode === 'tracker' && <SheetAction onClick={() => { closeSheet(); c.handleShowAutoEditor(); }} title="Open the automation editor">Automation</SheetAction>}
          {viewMode === 'tracker' && standardGrid && (
            <SheetSwitch on={splitOpen} onClick={() => setSplitOpen(!splitOpen)} title={splitOpen ? 'Show one pattern' : 'Show two patterns'}>Two Patterns</SheetSwitch>
          )}
          {onToggleVoicePanel && <SheetSwitch on={showVoicePanel === true} onClick={() => { closeSheet(); onToggleVoicePanel(); }} title="Record your voice and turn it into notes">Voice to notes</SheetSwitch>}
          <SheetSwitch on={c.grooveActive} onClick={() => setShowGrooveSettings(true)}
            title={`Groove Settings (Current: ${GROOVE_TEMPLATES.find(g => g.id === c.grooveTemplateId)?.name || 'None'})`}>Groove</SheetSwitch>
          <div className="flex h-11 items-center justify-center [&_button]:min-h-[44px] [&_button]:min-w-[44px] empty:hidden"><FormatDocsHelp /></div>
        </SheetSection>
        <div className="empty:hidden [&_button]:min-h-[44px] [&_button]:min-w-[44px]"><VisualBgCycler /></div>
        {showGrooveSettings && <GrooveSettingsModal onClose={() => setShowGrooveSettings(false)} />}
        <div data-editor-readouts className="flex flex-wrap items-center gap-x-3 gap-y-1 border-t border-dark-border pt-2 text-[11px] text-text-secondary">
          <SongTimeReadout className="flex-shrink-0" />
          <SongLoadMeter />
          <span className={`font-mono ${qualityClass}`} title={`Performance: ${quality} | Average: ${avgFps} | Now: ${fps.fps}`}>{avgFps} FPS</span>
          {c.statusMessage && <span>{c.statusMessage}</span>}
          {c.maskDisplay && <span>Mask: {c.maskDisplay}</span>}
        </div>
      </SheetBody>
    );
  }

  return (
    <div className="flex-shrink flex items-center justify-between px-2 py-1 bg-dark-bgTertiary border-b border-dark-border min-h-[28px] overflow-hidden">
      <div className="flex items-center gap-2 flex-1 min-w-0 overflow-x-auto scrollbar-hidden">
        {/* Master Volume. A Fader, not a range input: it takes no keyboard
            focus, so PageDown meant for the pattern can never lower the
            master (the owner found it at -36 dB, 2026-10-20). */}
        <div className="shrink-0 grow-0">
          <Fader
            orientation="horizontal"
            size="sm"
            length={64}
            min={-60}
            max={0}
            value={masterVolume}
            onChange={(v) => setMasterVolume(Math.round(v))}
            doubleClickValue={0}
            title={`Master Volume: ${Math.round(masterVolume)} dB`}
          />
        </div>

        {/* Master Limiter Toggle */}
        <Button
          variant="compact"
          className={`shrink-0 h-6 px-1.5 ${
            limiterEnabled
              ? 'bg-accent-error/20 border-accent-error/40 text-accent-error'
              : 'bg-dark-bgSecondary border-dark-border text-text-muted hover:text-text-secondary'
          }`}
          title={limiterEnabled ? 'Master limiter enabled — click to disable' : 'Master limiter disabled — click to enable'}
          onClick={() => setLimiterEnabled(!limiterEnabled)}
        >
          Limiter
        </Button>

        {/* Subsong and Song Info live in the FT2 toolbar (FT2SubsongInput, hamburger menu): one entry point each. */}
        <FormatDocsHelp />

        {/* Sub-mode toggle (Tracker / Grid) */}
        <CustomSelect
          value={viewMode}
          onChange={(v) => _onViewModeChange(v as TrackerViewMode)}
          options={views}
        />



        {/* Master FX */}
        <Button
          variant="compact"
          onClick={() => { const s = useUIStore.getState(); if (s.modalOpen === 'masterFx') { s.closeModal(); } else { s.openModal('masterFx'); } }}
          className={`h-6 ${masterFx.toneClass}`}
          title={masterFx.title}
          data-master-fx-active={masterFx.activeCount > 0 ? 'true' : 'false'}
        >
          {masterFx.label}
        </Button>
        <MasterFxSwitch onEmptyChain={() => useUIStore.getState().openModal('masterFx')} />

        {/* Channel Selector (grid and piano roll views) */}
        {(viewMode === 'grid' || viewMode === 'pianoroll') && (
          <>
            <span className="text-text-secondary text-[10px] font-medium">CH:</span>
            <CustomSelect
              value={String(gridChannelIndex)}
              onChange={(v) => onGridChannelChange(Number(v))}
              options={Array.from({ length: c.channelCount }, (_, idx) => ({
                value: String(idx),
                label: (idx + 1).toString().padStart(2, '0'),
              }))}
            />
          </>
        )}


        {/* Automation Editor Toggle (tracker view) */}
        {viewMode === 'tracker' && (
          <Button
            variant="compact"
            onClick={c.handleShowAutoEditor}
            className="h-6 bg-dark-bgSecondary border-transparent text-text-secondary hover:text-text-primary"
            title="Open Automation Editor"
          >
            <Activity size={12} />
            <span>Automation</span>
          </Button>
        )}

        {/* Second pattern pane. A format with its own grid editor shows one song in one grid, so it has no panes. */}
        {viewMode === 'tracker' && standardGrid && (
          <Button
            variant="compact"
            onClick={() => setSplitOpen(!splitOpen)}
            className={`h-6 border-transparent ${splitOpen ? 'bg-dark-bgActive text-text-primary' : 'bg-dark-bgSecondary text-text-secondary hover:text-text-primary'}`}
            title={splitOpen ? 'Show one pattern' : 'Show two patterns side by side'}
            aria-pressed={splitOpen}
          >
            <Columns2 size={12} />
            <span>Two Patterns</span>
          </Button>
        )}
        {viewMode === 'tracker' && standardGrid && splitOpen && isWide && (
          <TabStrip
            tabs={[{ id: 'columns', label: 'Side by side' }, { id: 'rows', label: 'Stacked' }]}
            active={splitStacked ? 'rows' : 'columns'}
            onChange={(id) => useSplitPatternStore.setState({ stacked: id === 'rows' })}
            ariaLabel="Split direction"
            className="w-48"
          />
        )}

        {/* Pattern library panel toggle (tracker view; a phone opens it from the panel bar) */}
        {viewMode === 'tracker' && (
          <Button
            variant="compact"
            onClick={() => usePatternLibraryStore.getState().setPanelOpen(!libraryOpen)}
            className={`h-6 border-transparent ${libraryOpen ? 'bg-dark-bgActive text-text-primary' : 'bg-dark-bgSecondary text-text-secondary hover:text-text-primary'}`}
            title={libraryOpen ? 'Close the pattern library' : 'Open the pattern library'}
            aria-pressed={libraryOpen}
          >
            <Library size={12} />
            <span>Library</span>
          </Button>
        )}

        {/* Mixer panel toggle (tracker view; a phone opens it from the panel bar) */}
        {viewMode === 'tracker' && (
          <Button
            variant="compact"
            onClick={() => useUIStore.getState().toggleBottomPanel('mixer')}
            className={`h-6 border-transparent ${mixerOpen ? 'bg-dark-bgActive text-text-primary' : 'bg-dark-bgSecondary text-text-secondary hover:text-text-primary'}`}
            title={mixerOpen ? 'Close the mixer' : 'Open the mixer'}
            aria-pressed={mixerOpen}
          >
            <SlidersVertical size={12} />
            <span>Mixer</span>
          </Button>
        )}

        {/* Dub Deck panel toggle, beside Mixer: the two share one place. The light is the dub bus, which
            keeps running with the panel closed; its switch is the Bus button inside the panel. */}
        {viewMode === 'tracker' && (
          <Button
            variant="compact"
            onClick={() => useUIStore.getState().toggleBottomPanel('dub')}
            className={`h-6 border-transparent ${dubOpen ? 'bg-dark-bgActive text-text-primary' : 'bg-dark-bgSecondary text-text-secondary hover:text-text-primary'}`}
            title={`${dubOpen ? 'Close the Dub Deck' : 'Open the Dub Deck'} (dub bus is ${dubBusOn ? 'on' : 'off'})`}
            aria-pressed={dubOpen}
          >
            <span data-dub-bus-light={dubBusOn ? 'on' : 'off'} className={`w-2 h-2 rounded-full ${dubBusOn ? 'bg-accent-success' : 'bg-dark-borderLight'}`} />
            <span>Dub Deck</span>
          </Button>
        )}

        {/* Voice to Notes */}
        {onToggleVoicePanel && (
          <Button
            variant="compact"
            onClick={onToggleVoicePanel}
            className={"h-6 " + (showVoicePanel ? 'btn-on' : 'bg-dark-bgSecondary border-transparent text-text-secondary hover:text-text-primary')}
            title="Record your voice and turn it into notes"
          >
            <Mic size={11} />
            Voice
          </Button>
        )}

        {/* Rec Button */}
        <Button
          variant="compact"
          onClick={c.handleToggleRecord}
          className={"h-6 " + (c.recordMode ? 'btn-on-danger' : 'bg-dark-bgSecondary border-transparent text-text-secondary hover:text-text-primary')}
          title="Record notes and knob moves into the pattern (Space)"
        >
          <div className={`w-2 h-2 rounded-full ${c.recordMode ? 'bg-current' : 'bg-accent-error'}`} />
          REC
        </Button>

        {/* Mute Button */}
        <Button
          variant="compact"
          onClick={c.handleToggleMute}
          className={"h-6 " + (c.masterMuted ? 'bg-accent-error/20 border-transparent text-accent-error' : 'bg-dark-bgSecondary border-transparent text-text-secondary hover:text-text-primary')}
          title={c.masterMuted ? 'Unmute master output' : 'Mute master output'}
        >
          {c.masterMuted ? 'Unmute' : 'Mute'}
        </Button>

        {/* Groove Settings Button */}
        <Button
          variant="compact"
          onClick={() => setShowGrooveSettings(true)}
          className={"h-6 " + (c.grooveActive ? 'btn-on' : 'bg-dark-bgSecondary border-transparent text-text-secondary hover:text-text-primary')}
          title={`Groove Settings (Current: ${GROOVE_TEMPLATES.find(g => g.id === c.grooveTemplateId)?.name || 'None'})`}
        >
          Groove
        </Button>
        {showGrooveSettings && <GrooveSettingsModal onClose={() => setShowGrooveSettings(false)} />}


        {/* Visual Background mode cycle (only when enabled) */}
        <VisualBgCycler />

        {/* Status Message (ProTracker Style) */}
        {c.statusMessage && (
          <div className="flex items-center px-3 ml-2 pl-3 border-l border-dark-border">
            <span key={c.statusMessage} className="text-text-secondary text-[11px] animate-pulse-brief">
              {c.statusMessage.toUpperCase()}
            </span>
          </div>
        )}

        {/* IT Mask Indicator (persistent when itMaskVariables behavior is active) */}
        {c.maskDisplay && (
          <div className="flex items-center px-2 ml-1 pl-2 border-l border-dark-border">
            <span className="text-text-secondary text-[11px]">
              [MASK: {c.maskDisplay}]
            </span>
          </div>
        )}
      </div>

      {/* Right section: play time, FPS */}
      <div className="flex-shrink-0 flex items-center gap-2">
        <SongTimeReadout className="flex-shrink-0" />
        <SongLoadMeter />

        {/* FPS / Quality Indicator - Compact */}
      <div
        className={`
          flex-shrink-0 flex items-center gap-1 px-1.5 py-0.5 text-[10px] font-mono rounded border border-transparent
          ${quality === 'low' ? 'text-accent-error' : quality === 'medium' ? 'text-accent-warning' : 'text-text-secondary'}
        `}
        title={`Performance: ${quality.toUpperCase()} | Avg FPS: ${avgFps} | Current: ${fps.fps}`}
      >
        <span>{avgFps}</span>
        <span className="opacity-70">FPS</span>
        <div className={`w-1.5 h-1.5 rounded-full ${
          quality === 'low' ? 'bg-accent-error' :
          quality === 'medium' ? 'bg-accent-warning' :
          'bg-accent-success'
        } animate-pulse-brief`} />
      </div>
      </div>
    </div>
  );
});

/** Compact < MODE > cycler for tracker visual background */
const VisualBgCycler: React.FC = () => {
  const enabled = useSettingsStore(s => s.trackerVisualBg);
  const modeIndex = useSettingsStore(s => s.trackerVisualMode);
  const setMode = useSettingsStore(s => s.setTrackerVisualMode);

  if (!enabled) return null;

  const total = BG_MODES.length;
  const current = BG_MODES[modeIndex % total];
  const label = current ? getBgModeLabel(current) : '?';

  const prev = () => setMode((modeIndex - 1 + total) % total);
  const next = () => setMode((modeIndex + 1) % total);

  return (
    <div className="flex items-center gap-0.5 ml-1 pl-2 border-l border-dark-border">
      <Button variant="compact" onClick={prev} className="p-0.5 border-transparent bg-transparent" title="Previous visual mode">
        <ChevronLeft size={12} />
      </Button>
      <span className="text-[10px] font-mono text-text-secondary min-w-[60px] text-center">{label}</span>
      <Button variant="compact" onClick={next} className="p-0.5 border-transparent bg-transparent" title="Next visual mode">
        <ChevronRight size={12} />
      </Button>
    </div>
  );
};
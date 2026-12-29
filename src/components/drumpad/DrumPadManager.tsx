/**
 * DrumPadManager - Main drum pad interface container
 */

import { usePanelMoved } from '@stores/useDockLayoutStore';
import { ResponsivePanel } from '@components/layout/responsive/ResponsivePanel';
import React, { useState, useCallback, useEffect } from 'react';
import { useDrumPadKeyboard } from '@/hooks/drumpad/useDrumPadKeyboard';
import { PadGrid } from './PadGrid';
import { PadEditor } from './PadEditor';
import { MpkStatusBar } from './MpkStatusBar';
import { SamplePackBrowser } from '../instruments/SamplePackBrowser';
import { ErrorBoundary } from './ErrorBoundary';
import { useDrumPadStore } from '../../stores/useDrumPadStore';
import type { SampleData } from '../../types/drumpad';
import { useTransportStore } from '../../stores/useTransportStore';
import { useDJStore } from '../../stores/useDJStore';
import { X, Maximize2, Minimize2 } from 'lucide-react';
import { CustomSelect } from '@components/common/CustomSelect';
import { DJ_PAD_PRESETS } from '../../constants/djPadPresets';
import { Knob } from '@components/controls/Knob';
import { getDrumPadEngine, getNoteRepeatEngine } from '@/hooks/drumpad/useMIDIPadRouting';
import { useAudioStore } from '@/stores/useAudioStore';
import { selectConnectedAgent, useAgentControlStore } from '@stores/useAgentControlStore';
import { getToneEngine } from '@/engine/ToneEngine';
import { useResponsiveSafe } from '@/contexts/ResponsiveContext';
import { KnobColumn, KnobStrip } from '@components/layout/KnobRow';
import { SidewaysPadsBar } from './SidewaysPadsBar';
import { DockZone } from '@components/layout/dock/DockZone';


/** Mini performance status: BPM + active deck letters */
const PerformanceStatus: React.FC = () => {
  const bpm = useTransportStore(s => s.bpm);
  const decks = useDJStore(s => s.decks);
  const activeLetters = Object.entries(decks)
    .filter(([, d]) => d.isPlaying)
    .map(([id]) => id.toUpperCase());
  return (
    <div className="flex items-center gap-2 text-xs font-mono">
      <span className="text-accent-primary font-bold">{bpm} BPM</span>
      {activeLetters.length > 0 && (
        <span className="text-text-muted">
          Deck {activeLetters.join('+')}
        </span>
      )}
    </div>
  );
};

interface DrumPadManagerProps {
  onClose?: () => void;
}

export const DrumPadManager: React.FC<DrumPadManagerProps> = ({ onClose }) => {
  // Register keyboard shortcuts for drum pad view
  useDrumPadKeyboard();

  const [selectedPadId, setSelectedPadId] = useState<number | null>(null);
  const [showSampleBrowser, setShowSampleBrowser] = useState(false);
  const [showPadEditor, setShowPadEditor] = useState(false);
  const padEditorMoved = usePanelMoved('drumpad', 'drumpad-pad-editor');
  const [padEditorShowSamples, setPadEditorShowSamples] = useState(false);

  // A phone held sideways: one row of tools, eight big pads and the knobs beside them.
  const { isPhone, width, height } = useResponsiveSafe();
  const [editingPads, setEditingPads] = useState(false);

  // Performance mode: fullscreen pads with minimal UI
  const [performanceMode, setPerformanceMode] = useState(false);
  // Held upright: the same row, eight big pads in two columns and four knobs under them. Perform keeps its own screen.
  const upright = isPhone && width <= height && !performanceMode && !onClose;
  /** Either way up, the phone layout: one row of tools and the pads alone. */
  const sideways = (isPhone && width > height) || upright;

  // Drumpad master volume (last-resort balance against DJ output)
  const [drumpadMaster, setDrumpadMaster] = useState(() => {
    return getDrumPadEngine()?.getMasterVolume() ?? 0.25;
  });
  const handleDrumpadMasterChange = useCallback((v: number) => {
    setDrumpadMaster(v);
    // Sample pads + dub bus go through DrumPadEngine.masterGain
    getDrumPadEngine()?.setMasterVolume(v);
    // Synth pads (DubSiren, Synare, TB303, etc.) flow through ToneEngine.synthBus —
    // the drumpad masterGain never sees them, so we must drop synthBus too.
    try {
      const te = getToneEngine();
      te.synthBus.gain.setTargetAtTime(Math.max(0, Math.min(4, v)), te.synthBus.context.currentTime, 0.01);
    } catch { /* engine not ready */ }
  }, []);

  // On mount, push the initial PAD value to synthBus so synth pads match the
  // knob's state without needing the user to touch it.
  useEffect(() => {
    try {
      const te = getToneEngine();
      te.synthBus.gain.setTargetAtTime(Math.max(0, Math.min(4, drumpadMaster)), te.synthBus.context.currentTime, 0.01);
    } catch { /* engine not ready */ }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const formatDrumpadMaster = useCallback((v: number) => {
    if (v <= 0) return '-\u221E';
    const dB = 20 * Math.log10(v);
    return `${dB >= -0.5 ? '0' : dB.toFixed(0)}`;
  }, []);

  const handleKillFX = useCallback(() => {
    const dpe = getDrumPadEngine();
    if (dpe) {
      dpe.stopAll();
      dpe.dubPanic();
    }
    useDrumPadStore.getState().setDubBus({ enabled: false });
    useAudioStore.getState().setMasterEffects([]);
    getNoteRepeatEngine()?.stopAll();
    // Release any still-held synth-pad notes via ToneEngine
    try { getToneEngine().releaseAll(); } catch { /* ok */ }
    window.dispatchEvent(new CustomEvent('dj-panic'));
  }, []);

  // DJ presets — action-only select (no persistent selection)

  const loadProgram = useDrumPadStore((s) => s.loadProgram);
  const loadSampleToPad = useDrumPadStore((s) => s.loadSampleToPad);



  const openPadEditor = (id: number, samples: boolean) => {
    setSelectedPadId(id);
    setPadEditorShowSamples(samples);
    setShowPadEditor(true);
  };
  const editPad = (id: number) => openPadEditor(id, false);
  const editPadSample = (id: number) => openPadEditor(id, true);

  const handleLoadSample = useCallback((sample: SampleData) => {
    if (selectedPadId !== null) {
      loadSampleToPad(selectedPadId, sample);
    }
  }, [selectedPadId, loadSampleToPad]);

  const handleLoadDJPreset = useCallback((presetId: string) => {
    const preset = DJ_PAD_PRESETS.find(p => p.id === presetId);
    if (!preset) return;
    const program = preset.create();
    
    // Debug logging
    if (process.env.NODE_ENV === 'development') {
      console.log('[handleLoadDJPreset] Loading preset', {
        presetId,
        presetName: preset.name,
        programId: program.id,
        programName: program.name,
        padCount: program.pads.filter(p => p.djFxAction || p.synthConfig || p.scratchAction || p.sample).length,
        bankAPads: program.pads.slice(0, 16).map((p) => ({
          id: p.id,
          name: p.name,
          hasDjFx: !!p.djFxAction,
          hasSynth: !!p.synthConfig,
          djFxAction: p.djFxAction
        }))
      });
    }
    
    useDrumPadStore.getState().saveProgram(program);
    loadProgram(program.id);

    // Auto-switch to Bank A since presets load into Bank A
    useDrumPadStore.getState().setBank('A');

    // Let the preset apply side-effects (e.g. King Tubby Dub Kit flips the
    // Dub Bus on and dials in musical defaults so the kit is usable instantly).
    preset.onApply?.({
      setDubBus: useDrumPadStore.getState().setDubBus,
    });
    
    if (process.env.NODE_ENV === 'development') {
      console.log('[handleLoadDJPreset] After loading, current program:', {
        currentProgramId: useDrumPadStore.getState().currentProgramId,
        currentBank: useDrumPadStore.getState().currentBank
      });
    }
  }, [loadProgram]);

  // Escape key handler — pad triggering handled by useDrumPadKeyboard hook.
  //
  // Every ESC must flush held pad state before changing modes. Otherwise a
  // held dub hold / DJ FX sustain / PTT / synth note / sample sustain
  // continues running after the user bailed out, which is exactly the
  // "stuck note" scenario that ruins a live set. We broadcast `dub-panic`
  // (PadGrid listens → engine.dubPanic) and `dj-panic` (DJ engine listens →
  // drumpad stopAll + dub kill + EQ/filter reset), which together cover
  // every pad action kind. It's safe to dispatch both even when only one
  // view is mounted — unhandled panics are no-ops.
  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      // Always panic on ESC in drumpad view, regardless of mode.
      window.dispatchEvent(new Event('dj-panic'));
      window.dispatchEvent(new Event('dub-panic'));
      if (performanceMode) {
        setPerformanceMode(false);
      } else if (onClose) {
        onClose();
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [onClose, performanceMode]);

  // Determine if we're rendered as a full view (no onClose) or as a modal
  const isViewMode = !onClose;
  const agentInControl = useAgentControlStore((s) => !!selectConnectedAgent(s));

  // Perform mode takes over the full viewport (covering the app navbar +
  // status bar) so pads get every pixel available. Otherwise the normal
  // view-mode / modal shells apply.
  const outerClass = performanceMode
    // The agent sign lies on top: the header keeps clear of it.
    ? `fixed inset-0 z-[99995] bg-dark-bg flex flex-col overflow-hidden select-none font-mono ${agentInControl ? 'pt-14' : ''}`
    : isViewMode
      ? 'flex flex-col h-full w-full overflow-hidden select-none bg-dark-bg font-mono'
      : 'dialog-screen fixed inset-0 z-[99990] bg-dark-bg/95 backdrop-blur-sm flex items-center justify-center animate-in fade-in-0 duration-300';

  const innerClass = performanceMode
    ? 'flex flex-col h-full w-full overflow-hidden'
    : isViewMode
      ? 'flex flex-col h-full w-full overflow-hidden'
      : 'bg-dark-bgSecondary border border-dark-border rounded-lg shadow-2xl max-w-6xl w-full max-h-[90vh] overflow-hidden flex flex-col animate-in fade-in-0 zoom-in-95 slide-in-from-bottom-8 duration-400';

  const content = (
    <div className={outerClass}>
      <div className={innerClass}>
        {/* Header / Top Bar */}
        {sideways ? (
          <SidewaysPadsBar volume={drumpadMaster} onVolume={handleDrumpadMasterChange} formatVolume={formatDrumpadMaster}
            onKillEffects={handleKillFX} onLoadPreset={handleLoadDJPreset} editing={editingPads} onEditing={setEditingPads}
            upright={upright} onPerform={() => setPerformanceMode(true)} />
        ) : (
        <div className={`flex flex-wrap items-center justify-between gap-y-2 px-4 py-2 shrink-0 border-b border-dark-border ${
          performanceMode ? 'bg-dark-bg' : 'bg-dark-bgSecondary'
        }`}>
          <div className="flex items-center gap-3">
            <span className="font-mono text-sm font-bold tracking-widest uppercase text-accent-primary">
              {performanceMode ? 'LIVE' : 'DRUM PADS'}
            </span>
            {!performanceMode && (
              <span className="font-mono text-[10px] text-text-muted uppercase tracking-wider">
                8 MPK slots · 2 banks · 8 pads each
              </span>
            )}
            {performanceMode && <PerformanceStatus />}
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <div className="flex items-center gap-1 px-2 py-1 rounded border border-dark-borderLight bg-dark-bgTertiary" title="Drumpad master volume (last-resort balance vs DJ output)">
              <span className="text-[9px] font-mono text-text-muted uppercase tracking-wider">PAD</span>
              <Knob
                value={drumpadMaster}
                min={0}
                max={2.0}
                onChange={handleDrumpadMasterChange}
                size="sm"
                color="var(--color-text)"
                defaultValue={0.25}
                formatValue={formatDrumpadMaster}
                hideValue
                title="Drumpad master volume"
              />
            </div>
            <button
              onClick={handleKillFX}
              className="px-3 py-1.5 text-xs font-mono border rounded transition-colors text-accent-error hover:text-text-primary hover:bg-accent-error bg-dark-bgTertiary border-accent-error/50"
              title="Kill all effects — stops dub bus, master FX, held pads, note-repeats (does not stop the music)"
            >
              KILL FX
            </button>
            <button
              onClick={() => setPerformanceMode(!performanceMode)}
              className={`px-3 py-1.5 text-xs font-mono border rounded transition-colors flex items-center gap-1.5 ${
                performanceMode
                  ? 'bg-accent-primary text-text-inverse border-accent-primary'
                  : 'text-text-muted hover:text-text-primary bg-dark-bgTertiary border-dark-border'
              }`}
              title={performanceMode ? 'Exit performance mode (Esc)' : 'Performance mode — fullscreen pads'}
            >
              {performanceMode ? <Minimize2 className="w-3.5 h-3.5" /> : <Maximize2 className="w-3.5 h-3.5" />}
              {performanceMode ? 'EXIT' : 'PERFORM'}
            </button>
            {onClose && !performanceMode && (
              <button
                onClick={onClose}
                className="p-2 hover:bg-dark-border rounded-lg transition-colors"
              >
                <X className="w-5 h-5 text-text-muted" />
              </button>
            )}
          </div>
        </div>
        )}

        {/* MPK-aligned status bar (slots 1-8, program name, bank A/B, knob labels) */}
        {!performanceMode && !sideways && <MpkStatusBar />}

        {/* Preset strip — hidden in perform mode for a minimal live surface */}
        {!performanceMode && !sideways && (
        <div className="flex items-center gap-1 px-4 py-1.5 border-b border-dark-border bg-dark-bg shrink-0">
          <span className="text-[10px] font-mono text-text-muted mr-1">PRESETS</span>
          <CustomSelect
            value=""
            onChange={handleLoadDJPreset}
            placeholder="Load Preset..."
            options={DJ_PAD_PRESETS.map(p => ({ value: p.id, label: p.name }))}
            className="px-2.5 py-1 text-[10px] font-mono font-bold rounded transition-colors bg-dark-bgTertiary border border-dark-border text-text-muted hover:text-text-primary hover:border-accent-highlight/50 cursor-pointer"
          />
        </div>
        )}

        {/* Main content area */}
        <ErrorBoundary fallbackMessage="An error occurred in the drum pad interface.">
          {upright ? (
            <div data-upright-pads className="flex min-h-0 flex-1 flex-col">
              <div className="min-h-0 flex-1">
                <PadGrid sideways editing={editingPads} onPadSelect={editPad} onLoadSample={editPadSample} selectedPadId={selectedPadId} />
              </div>
              <KnobStrip />
            </div>
          ) : sideways ? (
            <div className="flex min-h-0 flex-1 safe-area-bottom">
              <div className="min-w-0 flex-1">
                <PadGrid sideways editing={editingPads} onPadSelect={editPad} onLoadSample={editPadSample} selectedPadId={selectedPadId} />
              </div>
              <KnobColumn />
            </div>
          ) : performanceMode ? (
            /* Performance Mode: fullscreen pads with minimal controls.
             * `flex-1 min-h-0` takes the remaining viewport height under the
             * header; the inner div caps width on ultrawide displays while
             * preserving full height for the grid. `h-full` must be on every
             * node in the chain down to PadGrid, otherwise its `flex-1`
             * pads collapse to zero and only the Bank selector renders. */
            <div className="flex-1 min-h-0 flex items-center justify-center overflow-hidden p-4">
              <div className="w-full h-full max-w-[min(160vh,1600px)]">
                <PadGrid
                  onPadSelect={setSelectedPadId}
                  selectedPadId={selectedPadId}
                  performanceMode
                />
              </div>
            </div>
          ) : (
          <div className="flex-1 overflow-hidden min-h-0 flex flex-col" data-dock-frame="drumpad">
            <DockZone zone="top" />
            <div className="flex-1 min-h-0 flex flex-row">
            <DockZone zone="left" />
            {/* Pad grid — fills remaining height */}
            <div className="flex-1 min-h-0 min-w-0 px-4 pb-3" data-dock-center>
              <div className="bg-dark-bg border border-dark-border rounded-lg h-full">
                <PadGrid
                  onPadSelect={editPad}
                  onLoadSample={editPadSample}
                  selectedPadId={selectedPadId}
                />
              </div>
            </div>
            <DockZone zone="right" />
            </div>
            <DockZone zone="bottom" />
          </div>
          )}
        </ErrorBoundary>

        {/* Sample Browser Modal */}
        {showSampleBrowser && (
          <div className="animate-in fade-in-0 duration-200">
            <ResponsivePanel id="drumpad-sample-browser" title="Sample Browser" phone="keep" onClose={() => setShowSampleBrowser(false)}>
              <SamplePackBrowser
                mode="drumpad"
                onSelectSample={handleLoadSample}
                onClose={() => setShowSampleBrowser(false)}
              />
            </ResponsivePanel>
          </div>
        )}

        {/* Pad Editor Modal */}
        {showPadEditor && selectedPadId !== null && (
          <div
            className={padEditorMoved ? 'contents' : 'dialog-screen fixed inset-0 z-[99990] bg-dark-bg/95 backdrop-blur-sm flex items-center justify-center animate-in fade-in-0 duration-200'}
            onPointerDown={(e) => { if (!padEditorMoved && e.target === e.currentTarget) setShowPadEditor(false); }}
          >
            <div className={padEditorMoved ? 'contents' : 'max-w-6xl w-full mx-4 max-h-[95vh]'}>
              <ResponsivePanel id="drumpad-pad-editor" title="Pad Editor" phone="keep" onClose={() => setShowPadEditor(false)}>
              <PadEditor
                padId={selectedPadId}
                onClose={() => setShowPadEditor(false)}
                initialShowSampleBrowser={padEditorShowSamples}
              />
              </ResponsivePanel>
            </div>
          </div>
        )}
      </div>
    </div>
  );

  return content;
};

/**
 * DJAutoDJPanel — Controls for automatic beatmixed playlist playback.
 *
 * Primary controls (start/stop, pause, skip, now playing / up next) on top;
 * settings below in collapsible groups.
 * Reads state from useDJStore, dispatches actions via DJActions.
 */

import React, { useCallback, useRef, useState } from 'react';
import { SkipForward, Zap, Pause, Play, Square, X, Bug, ChevronDown, ChevronRight } from 'lucide-react';
import { useDJStore, type AutoDJStatus } from '@/stores/useDJStore';
import { useDJPlaylistStore } from '@/stores/useDJPlaylistStore';
import { useUIStore } from '@/stores/useUIStore';
import { notify } from '@/stores/useNotificationStore';
import { enableAutoDJ, disableAutoDJ, skipAutoDJ, pauseAutoDJ, resumeAutoDJ, playAutoDJFromIndex } from '@/engine/dj/DJActions';
import { analyzePlaylist, trackAnalysisOutdated, trackNeedsAnalysis, type AnalysisProgress, type ModlandFixCandidate } from '@/engine/dj/DJPlaylistAnalyzer';
import { Modal } from '@/components/ui/Modal';
import { ModalHeader } from '@/components/ui/ModalHeader';
import { PanelBarButtons } from '@components/layout/dock/PanelHeader';
import { Button } from '@/components/ui/Button';
import { CustomSelect } from '@components/common/CustomSelect';
import { Toggle } from '@components/controls/Toggle';
import { DJ_STYLE_NAMES } from '@/engine/dj/autodj/types';
import { DJAutoDJDebugPanel } from './DJAutoDJDebugPanel';
import { AutoScratchParamsPanel } from './AutoScratchParamsPanel';
import { ThreeDeckShowcasePanel } from './ThreeDeckShowcasePanel';
import { JUGGLE_MODES, type JuggleMode } from '@/engine/dj/autodj/juggle/juggleTypes';
import { SCRATCH_MODES, SCRATCH_MODE_LABELS, SCRATCH_RENDER_LABELS, SCRATCH_RENDER_MODES, SCRATCH_STYLES, scratchModeOf, scratchRenderModeOf } from '@/engine/dj/scratch/scratchStyles';

const JUGGLE_MODE_LABELS: Record<JuggleMode, string> = { OFF: 'Off', SAFE: 'Safe', MUSICAL: 'Musical', PERFORMER: 'Performer', AGGRESSIVE: 'Aggressive', CHAOS: 'Chaos' };

const STATUS_LABELS: Record<AutoDJStatus, string> = {
  idle: 'OFF',
  playing: 'Playing',
  paused: 'Paused',
  preloading: 'Loading next...',
  'preload-failed': 'Load failed',
  'transition-pending': 'Ready to mix',
  transitioning: 'Mixing...',
};

const STATUS_COLORS: Record<AutoDJStatus, string> = {
  idle: 'bg-dark-bgActive',
  playing: 'bg-accent-primary',
  paused: 'bg-accent-warning',
  preloading: 'bg-text-muted',
  'preload-failed': 'bg-accent-error',
  'transition-pending': 'bg-accent-primary/50',
  transitioning: 'bg-accent-primary animate-pulse',
};

const TRANSITION_BAR_OPTIONS = [2, 4, 8, 16, 32] as const;
const MIN_PLAY_SECONDS_OPTIONS = [0, 30, 60, 90, 120, 180, 300] as const;

interface DJAutoDJPanelProps {
  onClose?: () => void;
}

export const DJAutoDJPanel: React.FC<DJAutoDJPanelProps> = ({ onClose }) => {
  const enabled = useDJStore((s) => s.autoDJEnabled);
  const status = useDJStore((s) => s.autoDJStatus);
  const currentIdx = useDJStore((s) => s.autoDJCurrentTrackIndex);
  const nextIdx = useDJStore((s) => s.autoDJNextTrackIndex);
  const transitionBars = useDJStore((s) => s.autoDJTransitionBars);
  const minPlaySeconds = useDJStore((s) => s.autoDJMinPlaySeconds);
  const shuffle = useDJStore((s) => s.autoDJShuffle);
  const withFilter = useDJStore((s) => s.autoDJWithFilter);
  const smartCuts = useDJStore((s) => s.autoDJSmartCuts);
  const stemPreSep = useDJStore((s) => s.stemPreSeparation);
  const stemModel = useDJStore((s) => s.stemModel);
  const streamAutoDub = useDJStore((s) => s.streamAutoDub);
  const setConfig = useDJStore((s) => s.setAutoDJConfig);
  const djStyle = useDJStore((s) => s.autoDJStyle);
  const juggleMode = useDJStore((s) => s.autoDJJuggleMode);
  const juggleIntensity = useDJStore((s) => s.autoDJJuggleIntensity);
  const creativeRisk = useDJStore((s) => s.autoDJCreativeRisk);
  const scratchRender = useDJStore((s) => s.autoDJScratchRender);
  const scratchMode = useDJStore((s) => s.autoDJScratchMode);
  const scratchStyle = useDJStore((s) => s.autoDJScratchStyle);
  const [showDebug, setShowDebug] = useState(false);
  const [showScratchSettings, setShowScratchSettings] = useState(false);

  const activePlaylistId = useDJPlaylistStore((s) => s.activePlaylistId);
  const playlists = useDJPlaylistStore((s) => s.playlists);
  const activePlaylist = playlists.find((p) => p.id === activePlaylistId) ?? null;
  const trackCount = activePlaylist?.tracks.length ?? 0;

  const currentTrack = activePlaylist?.tracks[currentIdx];

  // the store's status is the one truth (a deck paused by hand or the showcase's hold pauses the Auto DJ too)
  const paused = status === 'paused';
  const [showAnalyzeWarning, setShowAnalyzeWarning] = useState(false);
  const [analyzing, setAnalyzing] = useState(false);
  const [analyzeProgress, setAnalyzeProgress] = useState<AnalysisProgress | null>(null);

  const actuallyEnable = useCallback(async () => {
    let error: string | null;
    try {
      error = await enableAutoDJ(0);
    } catch (err) {
      error = err instanceof Error ? err.message : String(err);
    }
    if (error) {
      notify.error(`Auto DJ: ${error}`);
    } else {
      onClose?.();
    }
  }, [onClose]);

  // One source of truth for "needs analysis": the analyzer's trackNeedsAnalysis
  // (never analysed, or a key read before confidence was recorded). The warning
  // count, the Analyze button and Analyze and Play all use this one set.
  const needsTracks = activePlaylist ? activePlaylist.tracks.filter(trackNeedsAnalysis) : [];
  const unanalyzedCount = needsTracks.length;
  const staleKeyCount = needsTracks.filter((t) => t.keyConfidenceStale).length;
  const neverAnalyzedCount = unanalyzedCount - staleKeyCount;
  const skippedCount = activePlaylist ? activePlaylist.tracks.filter((t) => t.analysisSkipped).length : 0;
  const readyCount = trackCount - unanalyzedCount - skippedCount;
  // Rows the background pass in DJView (reanalyzeOutdatedTracks) still has to analyse again.
  const outdatedCount = activePlaylist ? activePlaylist.tracks.filter(trackAnalysisOutdated).length : 0;

  const handleToggle = useCallback(async () => {
    if (enabled) {
      disableAutoDJ();
      return;
    }
    // Never blocks the start: tracks that need analysis show as a badge; the warning opens only on its click.
    await actuallyEnable();
  }, [enabled, actuallyEnable]);

  const handleAnalyzeAndPlay = useCallback(async () => {
    if (!activePlaylistId) return;
    setAnalyzing(true);
    try {
      const pl = useDJPlaylistStore.getState().playlists.find(p => p.id === activePlaylistId);
      const targetIds = pl ? pl.tracks.filter(trackNeedsAnalysis).map((t) => t.id) : [];
      if (targetIds.length > 0) {
        await analyzePlaylist(activePlaylistId, (p) => setAnalyzeProgress(p), undefined, { trackIds: targetIds, force: true });
      }
    } catch (err) {
      useUIStore.getState().setStatusMessage(`Analyze failed: ${err}`, false, 4000);
    } finally {
      setAnalyzing(false);
      setAnalyzeProgress(null);
      setShowAnalyzeWarning(false);
    }
    if (!useDJStore.getState().autoDJEnabled) await actuallyEnable();
  }, [activePlaylistId, actuallyEnable]);

  const handlePlayAnyway = useCallback(async () => {
    setShowAnalyzeWarning(false);
    await actuallyEnable();
  }, [actuallyEnable]);

  const handlePauseResume = useCallback(() => {
    if (paused) resumeAutoDJ();
    else pauseAutoDJ();
  }, [paused]);

  const handleSkip = useCallback(async () => {
    await skipAutoDJ();
  }, []);

  const handlePlayFromHere = useCallback(async (index: number) => {
    await playAutoDJFromIndex(index);
  }, []);

  // Analysis
  const [analysisProgress, setAnalysisProgress] = useState<AnalysisProgress | null>(null);
  const analyzingRef = useRef(false);

  // 404 fix dialog state
  const [fixDialog, setFixDialog] = useState<{
    trackName: string;
    originalPath: string;
    candidates: ModlandFixCandidate[];
    resolve: (path: string | null) => void;
  } | null>(null);

  const handleFixNeeded = useCallback(
    (trackName: string, originalPath: string, candidates: ModlandFixCandidate[]): Promise<string | null> => {
      return new Promise((resolve) => {
        setFixDialog({ trackName, originalPath, candidates, resolve });
      });
    },
    [],
  );

  const handleAnalyze = useCallback(async () => {
    if (analyzingRef.current || !activePlaylistId) return;
    // Reset stuck state from previous run (e.g. unresolved fix dialog)
    setFixDialog(null);

    analyzingRef.current = true;
    setAnalysisProgress({ current: 0, total: 1, analyzed: 0, failed: 0, trackName: 'Starting...', status: 'analyzing' });
    try {
      await analyzePlaylist(
        activePlaylistId,
        (p) => setAnalysisProgress({ ...p }),
        handleFixNeeded,
      );
    } finally {
      analyzingRef.current = false;
      setAnalysisProgress(null);
    }
  }, [activePlaylistId, handleFixNeeded]);

  const canStart = !!activePlaylist && trackCount >= 2;
  const shownProgress = analysisProgress ?? analyzeProgress;

  const toggleStemPreSeparation = (next: boolean) => {
    setConfig({ stemPreSeparation: next });
    import('@/engine/dj/DJStemPreloader').then(({ setStemPreSeparation }) => {
      setStemPreSeparation(next);
    });
  };

  const toggleStreamAutoDub = (next: boolean) => {
    setConfig({ streamAutoDub: next });
    import('@/engine/dub/StreamAutoDub').then(({ startStreamAutoDub, stopAllStreamAutoDub }) => {
      if (next) {
        // Start on all playing decks
        const decks = useDJStore.getState().decks;
        for (const id of ['A', 'B', 'C'] as const) {
          if (decks[id].isPlaying) startStreamAutoDub(id);
        }
      } else {
        stopAllStreamAutoDub();
      }
    });
  };

  return (
    <div className="bg-dark-bgSecondary border border-dark-borderLight rounded-lg p-3 text-[10px] font-mono space-y-3">
      {/* Header */}
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-2">
          <div className={`w-2 h-2 rounded-full ${STATUS_COLORS[status]}`} />
          <span className="text-xs text-text-primary font-bold uppercase tracking-wider">Auto DJ</span>
          <span className="text-text-muted">{STATUS_LABELS[status]}</span>
        </div>
        <div className="flex-1" />
        <PanelBarButtons />
        {onClose && (
          <Button variant="icon" size="icon" onClick={onClose} title="Close" aria-label="Close">
            <X size={14} />
          </Button>
        )}
      </div>

      {/* Primary controls */}
      <div className="flex items-stretch gap-2">
        <Button
          variant={enabled ? 'default' : 'primary'}
          size="md"
          fullWidth
          onClick={handleToggle}
          disabled={!enabled && !canStart}
          icon={enabled ? <Square size={14} /> : <Play size={14} />}
        >
          {enabled ? 'Stop Auto DJ' : 'Start Auto DJ'}
        </Button>
        {enabled && (
          <>
            <Button
              variant={paused ? 'primary' : 'default'}
              size="md"
              onClick={handlePauseResume}
              icon={paused ? <Play size={14} /> : <Pause size={14} />}
              title={paused ? 'Resume auto transitions' : 'Pause auto transitions'}
            >
              {paused ? 'Resume' : 'Pause'}
            </Button>
            <Button variant="default" size="md" onClick={handleSkip} icon={<SkipForward size={14} />} title="Mix into the next track now">
              Skip
            </Button>
          </>
        )}
      </div>

      {!canStart && !enabled && (
        <div className="text-text-secondary text-center">Select a playlist with two or more tracks</div>
      )}

      {/* Now playing + up next */}
      {enabled && activePlaylist && (
        <div className="space-y-1 bg-dark-bgTertiary border border-dark-borderLight rounded p-2">
          <div className="flex items-center gap-2">
            <span className="text-accent-primary w-8 shrink-0 font-bold">Now</span>
            <span className="text-xs text-text-primary truncate flex-1">{currentTrack?.trackName ?? '-'}</span>
            <span className="text-text-muted shrink-0">{currentIdx + 1}/{trackCount}</span>
          </div>
          {Array.from({ length: Math.min(4, trackCount - currentIdx - 1) }, (_, i) => {
            const idx = (currentIdx + 1 + i) % trackCount;
            const track = activePlaylist.tracks[idx];
            const isNext = idx === nextIdx;
            return (
              <div key={idx} className="flex items-center gap-2 group">
                <span className={`w-8 shrink-0 ${isNext ? 'text-accent-primary' : 'text-text-muted'}`}>
                  {isNext ? 'Next' : `${idx + 1}`}
                </span>
                <span className={`truncate flex-1 ${track?.isBad ? 'text-text-muted line-through' : isNext ? 'text-text-secondary' : 'text-text-muted'}`}>
                  {track?.trackName ?? '-'}
                </span>
                {track?.isBad && (
                  <span className="text-[9px] text-accent-error shrink-0" title="This track could not be loaded; Auto DJ skips it">
                    Cannot load
                  </span>
                )}
                <Button
                  variant="compact"
                  size="sm"
                  onClick={() => handlePlayFromHere(idx)}
                  className="opacity-0 group-hover:opacity-100 focus:opacity-100 shrink-0"
                  title={`Play from "${track?.trackName}"`}
                >
                  Play
                </Button>
              </div>
            );
          })}
          {paused && (
            <div className="text-accent-warning text-center text-[9px] uppercase tracking-wider">Paused: transitions stopped</div>
          )}
        </div>
      )}

      {/* Analysis status */}
      {canStart && (
        <div className="space-y-1.5" data-testid="autodj-analysis-status">
          {shownProgress ? (
            <>
              <div className="flex items-center gap-2">
                <span className="text-text-secondary">{shownProgress.current}/{shownProgress.total}</span>
                <span className="text-accent-success">{shownProgress.analyzed} done</span>
                {shownProgress.failed > 0 && <span className="text-accent-error">{shownProgress.failed} failed</span>}
                <span className="text-text-muted truncate flex-1 text-right">{shownProgress.trackName}</span>
              </div>
              <div className="h-1 bg-dark-bgTertiary rounded-full overflow-hidden">
                <div className="h-full bg-accent-primary transition-all duration-300" style={{ width: `${(shownProgress.current / shownProgress.total) * 100}%` }} />
              </div>
            </>
          ) : (
            <>
              <div className="flex items-center gap-2">
                <span className="text-accent-success">{readyCount} ready</span>
                {unanalyzedCount > 0 && (
                  <Button variant="compact" size="sm" onClick={() => setShowAnalyzeWarning(true)} title="Show which tracks need analysis and analyse them" data-testid="autodj-needs-analysis-badge">
                    <span className="text-accent-warning">{unanalyzedCount} need analysis</span>
                  </Button>
                )}
                {skippedCount > 0 && <span className="text-accent-error">{skippedCount} skipped</span>}
                {unanalyzedCount === 0 && <span className="text-accent-success ml-auto">Ready</span>}
              </div>
              <div className="h-1 bg-dark-bgTertiary rounded-full overflow-hidden flex">
                <div className="h-full bg-accent-success" style={{ width: `${(readyCount / trackCount) * 100}%` }} />
                <div className="h-full bg-accent-error/40" style={{ width: `${(skippedCount / trackCount) * 100}%` }} />
              </div>
              {unanalyzedCount > 0 && !enabled && (
                <Button variant="default" size="sm" fullWidth onClick={handleAnalyze} icon={<Zap size={12} />}>
                  Analyze {unanalyzedCount} Track{unanalyzedCount === 1 ? '' : 's'}
                </Button>
              )}
            </>
          )}
          {outdatedCount > 0 && (
            <div className="text-text-muted" title="Tracks analysed by an older analysis version are analysed again in the background while the DJ view is open">
              Background re-analysis: {outdatedCount} track{outdatedCount === 1 ? '' : 's'} left
            </div>
          )}
        </div>
      )}

      {/* Settings */}
      <div className="space-y-1">
        <Section title="Transitions" defaultOpen>
          <Row label="Transition Length">
            <CustomSelect
              value={String(transitionBars)}
              onChange={(v) => setConfig({ transitionBars: Number(v) })}
              options={TRANSITION_BAR_OPTIONS.map((bars) => ({ value: String(bars), label: `${bars} Bars` }))}
              className="text-[10px] flex-1"
              title="Crossfade length in bars"
            />
          </Row>
          <Row label="Minimum Play Time">
            <CustomSelect
              value={String(minPlaySeconds)}
              onChange={(v) => setConfig({ minPlaySeconds: Number(v) })}
              options={MIN_PLAY_SECONDS_OPTIONS.map((sec) => ({ value: String(sec), label: sec === 0 ? 'Off' : `${sec} Seconds` }))}
              className="text-[10px] flex-1"
              title="Tracker decks: a short looping song keeps looping until this time, then the mix starts at the next loop end"
            />
          </Row>
          <Row label="DJ Style">
            <CustomSelect
              value={djStyle}
              onChange={(v) => setConfig({ style: v })}
              options={DJ_STYLE_NAMES.map((name) => ({ value: name, label: name }))}
              className="text-[10px] flex-1"
              title="DJ style profile: changes the planner's weights, transition lengths, FX use and risk tolerance"
            />
          </Row>
          <Row label="Creative Risk">
            <CustomSelect
              value={creativeRisk < 0 ? 'style' : String(creativeRisk)}
              onChange={(v) => setConfig({ creativeRisk: v === 'style' ? -1 : Number(v) })}
              options={[
                { value: 'style', label: 'Style Default' },
                { value: '0.15', label: 'Low' },
                { value: '0.45', label: 'Medium' },
                { value: '0.75', label: 'High' },
              ]}
              className="text-[10px] flex-1"
              title="Session creative risk budget: higher permits shorter transitions, larger tempo moves, more FX, deliberate cuts"
            />
          </Row>
          <Row label="Shuffle">
            <Toggle label="Shuffle" hideLabel size="sm" value={shuffle} onChange={(v) => setConfig({ shuffle: v })} title="Play the playlist in random order" />
          </Row>
          <Row label="High Pass Sweep">
            <Toggle label="High Pass Sweep" hideLabel size="sm" value={withFilter} onChange={(v) => setConfig({ withFilter: v })} title="High pass filter sweep on the outgoing track" />
          </Row>
          {/* Smart Cuts: drum-break hard cut + chord-aware crossfade + harmonic bass swap;
              tracker songs only, audio decks fall through to the default picker. Off by default (2026-04-18 gig-fix rule). */}
          <Row label="Smart Cuts">
            <Toggle label="Smart Cuts" hideLabel size="sm" value={smartCuts} onChange={(v) => setConfig({ smartCuts: v })} title="Pattern-data transitions (tracker songs only): drum-break cuts, chord-aware fades, harmonic bass swap" />
          </Row>
        </Section>

        <Section title="Juggle and Scratch">
          <Row label="Auto Juggle">
            <CustomSelect
              value={juggleMode}
              onChange={(v) => setConfig({ juggleMode: v })}
              options={JUGGLE_MODES.map((m) => ({ value: m, label: JUGGLE_MODE_LABELS[m] }))}
              className="text-[10px] flex-1"
              title="Beat juggling between the two decks: Safe trades 8 and 4 bar phrases, Musical adds call and response, fills and doubles, Performer adds beat juggling, loops and transformer cuts, Aggressive shortens the cuts, Chaos is the densest but still obeys timing and safety"
            />
          </Row>
          <Row label="Juggle Intensity">
            <CustomSelect
              value={juggleIntensity < 0 ? 'set' : String(juggleIntensity)}
              onChange={(v) => setConfig({ juggleIntensity: v === 'set' ? -1 : Number(v) })}
              options={[
                { value: 'set', label: 'Set Decides' },
                { value: '0.25', label: 'Phrases' },
                { value: '0.5', label: 'Two Bars' },
                { value: '0.7', label: 'One Bar' },
                { value: '0.85', label: 'Beats' },
                { value: '1', label: 'Peak' },
              ]}
              className="text-[10px] flex-1"
              title="Juggle intensity ladder: phrase trading, two-bar trading, one-bar trading, beat juggling, peak"
            />
          </Row>
          <Row label="Auto Scratch">
            <CustomSelect
              value={scratchModeOf(scratchMode)}
              onChange={(v) => setConfig({ scratchMode: v })}
              options={SCRATCH_MODES.map((m) => ({ value: m, label: SCRATCH_MODE_LABELS[m] }))}
              className="text-[10px] flex-1"
              title="Auto Scratch mode: Off never scratches, Safe keeps to the simplest gestures, Musical, Performer and Battle play the whole gesture ladder at rising density"
            />
          </Row>
          <Row label="Scratch Style">
            <CustomSelect
              value={scratchStyle in SCRATCH_STYLES ? scratchStyle : 'auto'}
              onChange={(v) => setConfig({ scratchStyle: v })}
              options={[
                { value: 'auto', label: 'Automatic' },
                ...Object.values(SCRATCH_STYLES).map((p) => ({ value: p.id, label: p.name })),
              ]}
              className="text-[10px] flex-1"
              title="Auto Scratch style palette: Automatic picks from the track's genre and the DJ style"
            />
          </Row>
          <Row label="Scratch Render">
            <CustomSelect
              value={scratchRenderModeOf(scratchRender)}
              onChange={(v) => setConfig({ scratchRender: v })}
              options={SCRATCH_RENDER_MODES.map((m) => ({ value: m, label: SCRATCH_RENDER_LABELS[m] }))}
              className="text-[10px] flex-1"
              title="What Auto Scratch plays, as the demo's Render setting: Section Overlay scratches each section of the track, Three Deck Routine plays the 32-bar three-deck routine back to back, DJ Routine plays the 32-bar scratch DJ routine back to back"
            />
          </Row>
          <Button variant="ghost" size="sm" fullWidth onClick={() => setShowScratchSettings(true)} title="Auto Scratch settings: records, grit, density, gesture variety, velocity response, placement velocity and channel effects">
            More Scratch Settings
          </Button>
        </Section>

        <Section title="Stems and Dub">
          <Row label="Stem Pre-separation">
            <Toggle label="Stem Pre-separation" hideLabel size="sm" value={stemPreSep} onChange={toggleStemPreSeparation} title="Separate stems for upcoming playlist tracks in the background" />
          </Row>
          <Row label="Stem Model">
            <CustomSelect
              value={stemModel}
              onChange={(v) => setConfig({ stemModel: v === '6s' ? '6s' : '4s' })}
              options={[
                { value: '4s', label: '4 Stems' },
                { value: '6s', label: '6 Stems' },
              ]}
              className="text-[10px] flex-1"
              title="4 stems: drums, bass, vocals, other (about 80 MB model). 6 stems adds guitar and piano (about 120 MB model)"
            />
          </Row>
          <Row label="Stream Auto Dub">
            <Toggle label="Stream Auto Dub" hideLabel size="sm" value={streamAutoDub} onChange={toggleStreamAutoDub} title="Dub moves fire automatically, timed to the beat grid, on audio decks" />
          </Row>
        </Section>

        <Section title="Three Deck Showcase">
          <ThreeDeckShowcasePanel />
        </Section>
      </div>

      <div className="flex justify-end">
        <Button variant="ghost" size="sm" onClick={() => setShowDebug(true)} icon={<Bug size={12} />} title="Show the Auto DJ plan, confidence, risk and the reasons for every decision">
          Debug
        </Button>
      </div>

      <Modal isOpen={showDebug} onClose={() => setShowDebug(false)} size="2xl">
        <ModalHeader title="Auto DJ Debug" onClose={() => setShowDebug(false)} />
        <div className="p-3 max-h-[calc(90vh-4rem)] overflow-y-auto" data-testid="autodj-debug-scroll">
          <DJAutoDJDebugPanel />
        </div>
      </Modal>

      <Modal isOpen={showScratchSettings} onClose={() => setShowScratchSettings(false)} size="2xl">
        <ModalHeader title="Auto Scratch Settings" onClose={() => setShowScratchSettings(false)} />
        <div className="p-3 max-h-[calc(90vh-4rem)] overflow-y-auto">
          <AutoScratchParamsPanel />
        </div>
      </Modal>

      {/* 404 fix dialog: pick the correct Modland match */}
      {fixDialog && (
        <div className="border border-dark-borderLight bg-dark-bgTertiary rounded p-2 space-y-1.5">
          <div className="text-text-secondary font-bold">Not found: "{fixDialog.trackName}"</div>
          <div className="text-[9px] text-text-muted truncate">{fixDialog.originalPath}</div>
          <div className="space-y-1 max-h-32 overflow-y-auto">
            {fixDialog.candidates.map((c, i) => (
              <Button
                key={i}
                variant="default"
                size="sm"
                fullWidth
                className="!justify-start text-left flex-col !items-start !gap-0"
                onClick={() => { fixDialog.resolve(c.full_path); setFixDialog(null); }}
              >
                <span className="text-text-primary truncate max-w-full">{c.filename}</span>
                <span className="text-text-muted truncate max-w-full">{c.author} / {c.format}</span>
              </Button>
            ))}
          </div>
          <Button variant="ghost" size="sm" fullWidth onClick={() => { fixDialog.resolve(null); setFixDialog(null); }}>
            Skip This Track
          </Button>
        </div>
      )}

      <Modal isOpen={showAnalyzeWarning} onClose={() => setShowAnalyzeWarning(false)} size="sm">
        <ModalHeader title="Tracks Need Analysis" onClose={() => setShowAnalyzeWarning(false)} />
        <div className="p-4 text-xs font-mono space-y-3" data-testid="autodj-analyze-warning">
          <p className="text-text-primary">
            <span className="text-accent-warning font-bold" data-testid="autodj-analyze-warning-count">{unanalyzedCount}</span> of{' '}
            <span className="text-text-primary font-bold">{trackCount}</span> tracks in{' '}
            <span className="text-accent-primary">{activePlaylist?.name ?? 'this playlist'}</span>{' '}
            need analysis.
          </p>
          {neverAnalyzedCount > 0 && (
            <p className="text-text-muted">
              <span className="text-text-primary font-bold">{neverAnalyzedCount}</span> never analysed: no BPM, key or loudness data.
            </p>
          )}
          {staleKeyCount > 0 && (
            <p className="text-text-muted">
              <span className="text-text-primary font-bold">{staleKeyCount}</span> have a key read before key confidence was recorded and are analysed again once.
            </p>
          )}
          <p className="text-text-muted">Analysing fills in the missing values so mixes match key, tempo and volume.</p>
          {analyzing && analyzeProgress && (
            <div className="pt-2 border-t border-dark-borderLight">
              <div className="flex justify-between text-text-muted mb-1">
                <span>Analysing track {analyzeProgress.current} of {analyzeProgress.total}</span>
                <span>{Math.round((analyzeProgress.current / analyzeProgress.total) * 100)}%</span>
              </div>
              <div className="h-1 bg-dark-bgTertiary rounded overflow-hidden">
                <div className="h-full bg-accent-primary transition-all" style={{ width: `${(analyzeProgress.current / analyzeProgress.total) * 100}%` }} />
              </div>
              {analyzeProgress.trackName && (
                <div className="text-[10px] text-text-muted mt-1 truncate">{analyzeProgress.trackName}</div>
              )}
            </div>
          )}
          <div className="flex justify-end gap-2 pt-2">
            <Button variant="ghost" size="sm" onClick={() => setShowAnalyzeWarning(false)}>
              {analyzing ? 'Close' : 'Cancel'}
            </Button>
            {!enabled && (
              <Button variant="default" size="sm" onClick={handlePlayAnyway} disabled={analyzing}>
                Play Anyway
              </Button>
            )}
            <Button variant="primary" size="sm" onClick={handleAnalyzeAndPlay} disabled={analyzing}>
              {analyzing ? 'Analysing...' : enabled ? 'Analyze' : 'Analyze and Play'}
            </Button>
          </div>
        </div>
      </Modal>
    </div>
  );
};

/** A label column + control row, the convention ThreeDeckShowcasePanel uses. */
const Row: React.FC<{ label: string; children: React.ReactNode }> = ({ label, children }) => (
  <div className="flex items-center gap-2 min-h-[24px]">
    <span className="text-[10px] font-mono text-text-muted w-28 shrink-0">{label}</span>
    <div className="flex-1 min-w-0 flex items-center">{children}</div>
  </div>
);

/** A collapsible settings group; closed groups unmount their controls. */
const Section: React.FC<{ title: string; defaultOpen?: boolean; children: React.ReactNode }> = ({ title, defaultOpen = false, children }) => {
  const [open, setOpen] = useState(defaultOpen);
  return (
    <div className="border border-dark-borderLight rounded">
      <Button
        variant="ghost"
        size="sm"
        fullWidth
        className="!justify-between"
        onClick={() => setOpen((v) => !v)}
        aria-expanded={open}
        iconPosition="right"
        icon={open ? <ChevronDown size={12} /> : <ChevronRight size={12} />}
      >
        <span className="text-[10px] font-mono uppercase tracking-wider text-text-secondary">{title}</span>
      </Button>
      {open && <div className="px-2 pb-2 pt-1 space-y-1">{children}</div>}
    </div>
  );
};

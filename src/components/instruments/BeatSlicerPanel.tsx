/**
 * BeatSlicerPanel - Beat Slicer controls under the sample editor's waveform.
 *
 * Presentation only: state and actions live in useBeatSlicer (SampleEditor owns the one instance),
 * so these buttons, the slice hotkeys and the waveform's context menu all call the same handlers.
 * Top: the slice action buttons and the selected slice strip; then slicing, the chop generator
 * and export.
 */

import React, { useState } from 'react';
import {
  Zap, Grid3X3, MousePointer2, Play, Trash2,
  Download, ChevronDown, ChevronUp, X, Wand2, Square, ZoomIn,
} from 'lucide-react';
import { CustomSelect } from '@components/common/CustomSelect';
import { notify } from '../../stores';
import { Toggle } from '@components/controls/Toggle';
import type { SliceMode } from '../../types/beatSlicer';
import { DEFAULT_BEAT_SLICE_CONFIG } from '../../types/beatSlicer';
import { parseLoopBars, loopBarsForTempo } from '../../lib/audio/BeatSliceAnalyzer';
import { useHoldRepeat } from '@hooks/useHoldRepeat';
import { Button } from '@components/ui/Button';
import { Knob } from '@components/controls/Knob';
import {
  DEFAULT_CHOP_OPTIONS, chopCharacterOf, withChopCharacter,
  type ChopCharacter, type ChopStyle,
} from '../../lib/audio/BreakPatternGenerator';
import { HIT_CLASS_COLORS } from '../../utils/audio/drawSampleWaveform';
import type { BeatSlicer } from '../../hooks/useBeatSlicer';
import { sliceKeyLabel } from './sliceViewKeys';
import { chopEffectFormat } from '../../lib/audio/breakPatternToTracker';

/** Generate knob readouts: one percent format whether the knob runs 0..1 or 0..100. */
const percentOfOne = (v: number) => `${Math.round(v * 100)}%`;
const percentOfHundred = (v: number) => `${Math.round(v)}%`;

/** A typed value, written on Enter or blur; Escape or a bad entry restores the shown value. */
const TypedField: React.FC<{ label: string; value: string; title: string; onCommit: (text: string) => boolean }> = ({ label, value, title, onCommit }) => {
  const [draft, setDraft] = useState<string | null>(null);
  const commit = () => { if (draft !== null && !onCommit(draft)) notify.warning(`${label}: not a number`); setDraft(null); };
  return (
    <label className="flex items-center gap-1 text-[10px] font-mono text-text-muted" title={title}>
      {label}
      <input
        type="text" inputMode="decimal" value={draft ?? value}
        onChange={(e) => setDraft(e.target.value)}
        onBlur={commit}
        onKeyDown={(e) => {
          if (e.key === 'Enter') (e.target as HTMLInputElement).blur();
          if (e.key === 'Escape') { setDraft(null); (e.target as HTMLInputElement).blur(); }
          e.stopPropagation();
        }}
        className="w-14 px-1 bg-dark-bgTertiary border border-dark-borderLight rounded text-text-primary font-mono text-xs focus:outline-none focus:ring-1 focus:ring-accent-primary"
      />
    </label>
  );
};

interface BeatSlicerPanelProps {
  slicer: BeatSlicer;
  audioBuffer: AudioBuffer | null;
  onClose?: () => void;
}

export const BeatSlicerPanel: React.FC<BeatSlicerPanelProps> = ({ slicer, audioBuffer, onClose }) => {
  const [isExpanded, setIsExpanded] = useState(true);
  // shortcut: read at render, not subscribed; a format switch shows on the panel's next render.
  const panDisabled = chopEffectFormat() === 'mod';
  const {
    bpm, slices, config, setConfig, setAutomaticMaxSlices, breakAnalysis, breakSeconds,
    chopOptions, setChopOptions, previewEvents, lockedKeys, toggleLock, offsetRefusal,
    isPreviewing, canPreview, startPreview, stopPreview,
    isAnalyzing, handleDetectSlices, handleClearSlices, sliceRoom,
    handleRemoveSlice, handlePreviewSlice,
    selectedIndex, selectedSlice, edgeFixed, nudgeEdge, zoomToEdge, playPart, canZoom,
    isGenerating, handleGeneratePattern,
    isExporting, isExportingKit, isExportingPads,
    handleExportSlices, handleExportToDrumKit, handleExportToDrumPads,
    isolateDrums, stemHook, effectiveBuffer, handleToggleDrumIsolation,
  } = slicer;
  // Hold to repeat the nudges; right button moves 10 units per step.
  const holdNudge = {
    start: { ms: useHoldRepeat((d, big) => nudgeEdge('start', d * (big ? 10 : 1), 'ms')), sample: useHoldRepeat((d, big) => nudgeEdge('start', d * (big ? 10 : 1), 'sample')) },
    end: { ms: useHoldRepeat((d, big) => nudgeEdge('end', d * (big ? 10 : 1), 'ms')), sample: useHoldRepeat((d, big) => nudgeEdge('end', d * (big ? 10 : 1), 'sample')) },
  };

  const sectionTitle = 'text-[10px] font-mono text-text-secondary';
  const hint = 'text-[9px] font-mono text-text-muted';
  const noSlices = slices.length === 0;
  const modes: { mode: SliceMode; icon: React.ReactNode; label: string }[] = [
    { mode: 'transient', icon: <Zap size={12} />, label: 'Transient' },
    { mode: 'grid', icon: <Grid3X3 size={12} />, label: 'Grid' },
    { mode: 'manual', icon: <MousePointer2 size={12} />, label: 'Manual' },
  ];
  const selectedKey = sliceKeyLabel(selectedIndex);

  if (!audioBuffer) {
    return null;
  }

  return (
    <div className="space-y-2">
      {/* Slice actions: right under the waveform */}
      <div className="flex flex-wrap items-center gap-2">
        <Button variant="primary" icon={<Play size={14} />} disabled={!selectedSlice}
          title={selectedSlice ? `Play slice ${selectedIndex + 1}${selectedKey ? ` (${selectedKey})` : ''}` : 'Click a slice on the waveform first'}
          onClick={() => { if (selectedSlice) void handlePreviewSlice(selectedSlice); }}>
          {selectedSlice ? `Play Slice ${selectedIndex + 1}` : 'Play Slice'}
        </Button>
        <Button variant="default" icon={<Play size={14} />} disabled={!canPreview}
          title="Play the chopped pattern Generate would write, without touching the song" onClick={startPreview}>
          Play Chop Preview
        </Button>
        <Button variant="default" icon={<Square size={14} />} disabled={!isPreviewing} onClick={stopPreview}>
          Stop
        </Button>
        <span className={hint}>
          {noSlices ? 'No slices yet: Detect Slices below.' : `${slices.length} slices. Right-click the waveform for every slice action.`}
        </span>
      </div>

      {/* Selected slice: fix its edges */}
      {selectedSlice && (
        <div className="space-y-1 p-2 bg-dark-bgTertiary border border-dark-borderLight rounded">
          <div className="flex items-center gap-2">
            <span className="text-[10px] font-mono text-text-secondary">
              Selected slice {selectedIndex + 1}: {selectedSlice.startFrame} to {selectedSlice.endFrame} samples
              {' '}({Math.round((selectedSlice.endTime - selectedSlice.startTime) * 1000)} ms)
            </span>
            <Button variant="ghost" size="sm" icon={<X size={12} />} title="Remove this slice (Delete)"
              onClick={() => handleRemoveSlice(selectedSlice.id)}>
              Remove Slice
            </Button>
          </div>
          {(['start', 'end'] as const).map((edge) => {
            const fixed = edgeFixed(edge);
            return (
              <div key={edge} className="flex flex-wrap items-center gap-1">
                <span className="w-10 text-[10px] font-mono text-text-muted">{edge === 'start' ? 'Start' : 'End'}</span>
                <Button variant="default" size="sm" disabled={fixed} title="Earlier by 1 millisecond" {...holdNudge[edge].ms(-1)}>-1 ms</Button>
                <Button variant="default" size="sm" disabled={fixed} title="Earlier by 1 sample" {...holdNudge[edge].sample(-1)}>-1 Sample</Button>
                <Button variant="default" size="sm" disabled={fixed} title="Later by 1 sample" {...holdNudge[edge].sample(1)}>+1 Sample</Button>
                <Button variant="default" size="sm" disabled={fixed} title="Later by 1 millisecond" {...holdNudge[edge].ms(1)}>+1 ms</Button>
                <Button variant="ghost" size="sm" icon={<ZoomIn size={12} />} disabled={!canZoom}
                  title={`Zoom the waveform onto this marker (${edge === 'start' ? 'Z' : 'X'})`} onClick={() => zoomToEdge(edge)}>
                  {edge === 'start' ? 'Zoom to Start' : 'Zoom to End'}
                </Button>
                <Button variant="ghost" size="sm" icon={<Play size={12} />}
                  title={edge === 'start' ? 'Play the first 150 ms of the slice (V)' : 'Play the last 150 ms of the slice (C)'}
                  onClick={() => playPart(edge === 'start' ? 'start' : 'tail')}>
                  {edge === 'start' ? 'Play Start' : 'Play Tail'}
                </Button>
              </div>
            );
          })}
          <div className={hint}>
            Next hit heard in Play Tail: move End earlier. Hit cut off in Play Start: move Start earlier.
            Keys: comma / period move Start 1 ms, the two keys right of P move End; hold Shift for 1 sample.
            Snap to Zero Crossing applies to 1 ms steps only. Detect Slices again replaces hand-moved markers.
          </div>
        </div>
      )}

      <div className="bg-dark-bgSecondary border border-dark-border rounded overflow-hidden">
        {/* Header */}
        <div
          className="flex items-center justify-between px-3 py-2 cursor-pointer hover:bg-dark-bgHover"
          onClick={() => setIsExpanded(!isExpanded)}
        >
          <div className="flex items-center gap-2">
            <Zap size={14} className="text-accent-primary" />
            <span className="text-accent-primary text-[10px] font-mono">Beat Slicer</span>
            <span className={hint}>{noSlices ? 'no slices yet' : `${slices.length} slices`}</span>
            <Button
              variant={isolateDrums && stemHook.hasStems ? 'primary' : 'default'} size="sm"
              loading={stemHook.isBusy} disabled={stemHook.isBusy}
              onClick={(e) => { e.stopPropagation(); void handleToggleDrumIsolation(); }}
              title={isolateDrums ? 'Using drums-only audio for slicing' : 'Isolate drums using AI before slicing'}
            >
              {stemHook.isBusy ? `${Math.round(stemHook.progress * 100)}%` : 'Drums Only'}
            </Button>
          </div>
          <div className="flex items-center gap-1">
            {isExpanded ? <ChevronUp size={14} /> : <ChevronDown size={14} />}
            {onClose && (
              <Button variant="ghost" size="sm" title="Close" onClick={(e) => { e.stopPropagation(); onClose(); }}>
                <X size={14} />
              </Button>
            )}
          </div>
        </div>
  
        {isExpanded && (
          <div className="p-3 grid gap-3 items-start lg:grid-cols-[minmax(0,1fr)_minmax(0,2fr)_minmax(0,1fr)] border-t border-dark-border">
            {/* 1. Slice */}
            <div className="space-y-2">
              <div className={sectionTitle}>1. Slice the sample</div>
              <div className="flex gap-1">
                {modes.map(({ mode, icon, label }) => (
                  <Button key={mode} size="sm" icon={icon} variant={config.mode === mode ? 'primary' : 'default'}
                    onClick={() => setConfig({ mode })}>
                    {label}
                  </Button>
                ))}
              </div>
              <div className="flex items-center gap-3">
                {config.mode === 'transient' && (
                  <Knob label="Sensitivity" size="sm" min={0} max={1} defaultValue={DEFAULT_BEAT_SLICE_CONFIG.sensitivity}
                    value={config.sensitivity} formatValue={(v) => `${Math.round(v * 100)}%`}
                    onChange={(v) => setConfig({ sensitivity: v })} />
                )}
                {config.mode === 'grid' && (
                  <div className="flex items-center gap-2">
                    <span className={hint}>Division</span>
                    <CustomSelect
                      value={String(config.gridDivision)}
                      onChange={(v) => setConfig({ gridDivision: parseInt(v) })}
                      options={[
                        { value: '4', label: '1/4 (Quarter)' },
                        { value: '8', label: '1/8 (Eighth)' },
                        { value: '16', label: '1/16 (Sixteenth)' },
                        { value: '32', label: '1/32 (32nd)' },
                      ]}
                    />
                    <span className={hint}>at {bpm} BPM</span>
                  </div>
                )}
                <Knob label="Min Length" size="sm" min={10} max={200} defaultValue={DEFAULT_BEAT_SLICE_CONFIG.minSliceMs}
                  value={config.minSliceMs} formatValue={(v) => `${Math.round(v)} ms`}
                  onChange={(v) => setConfig({ minSliceMs: Math.round(v) })} />
                <Toggle label="Snap to Zero Crossing" value={config.snapToZeroCrossing}
                  onChange={(v) => setConfig({ snapToZeroCrossing: v })} />
              </div>
              <div className="flex items-end gap-2">
                <TypedField label="Bars" title="Loop length in bars: 0.75, 3, 4.5 or 7/8"
                  value={String(config.loopBars ?? breakAnalysis?.bars ?? '')}
                  onCommit={(text) => { const bars = parseLoopBars(text); if (bars === null) return false; setConfig({ loopBars: bars }); return true; }} />
                <TypedField label="Tempo" title="Tempo in BPM; sets the bars from the loop length"
                  value={breakAnalysis ? String(Math.round(breakAnalysis.bpm * 10) / 10) : ''}
                  onCommit={(text) => { const bpm = Number(text); if (!(bpm > 0) || breakSeconds <= 0) return false; setConfig({ loopBars: loopBarsForTempo(bpm, breakSeconds) }); return true; }} />
                <Button variant="ghost" size="sm" onClick={() => setConfig({ loopBars: undefined })} disabled={config.loopBars === undefined}>
                  Use Detected
                </Button>
              </div>
              {config.mode !== 'manual' && (
                <div className="flex flex-wrap items-end gap-2">
                  <Toggle label="Automatic Max Slices" value={config.maxSlices === undefined}
                    onChange={setAutomaticMaxSlices} />
                  {config.maxSlices !== undefined && (
                    <TypedField label="Max Slices" title="Most slices Detect makes; the strongest hits are kept"
                      value={String(config.maxSlices)}
                      onCommit={(text) => {
                        const n = Number(text); if (!Number.isInteger(n) || n < 1) return false; setConfig({ maxSlices: n }); return true;
                      }} />
                  )}
                  <span className={hint}>
                    {sliceRoom ? `Automatic: ${sliceRoom.free} free of ${sliceRoom.limit}` : 'Automatic: no limit in this song'}
                  </span>
                </div>
              )}
              <div className="flex gap-2">
                <Button variant="primary" size="sm" icon={<Zap size={12} />} loading={isAnalyzing}
                  onClick={handleDetectSlices} disabled={isAnalyzing || config.mode === 'manual'}>
                  {isAnalyzing ? 'Detecting...' : 'Detect Slices'}
                </Button>
                <Button variant="default" size="sm" icon={<Trash2 size={12} />} onClick={handleClearSlices} disabled={noSlices}>
                  Clear
                </Button>
              </div>
              <div className={hint}>
                {config.mode === 'transient' && 'Finds drum hits and note onsets.'}
                {config.mode === 'grid' && 'Cuts even slices at the song tempo and the division above.'}
                {' Cuts snap back to zero crossings with a short fade-out; Sample offset snaps starts to 256 frames instead.'}
                {config.mode === 'manual' && 'Click the waveform to add a slice marker. Drag a marker to move it; Delete removes the selected slice.'}
              </div>
            </div>

            {/* 2. Pattern generator */}
            <div className="space-y-2 p-2 bg-dark-bgTertiary border border-dark-borderLight rounded">
              <div className={sectionTitle}>2. Generate a chopped pattern</div>
              <div className="flex items-center gap-2">
                <CustomSelect
                  value={chopOptions.style}
                  onChange={(v) => setChopOptions((o) => ({ ...o, style: v as ChopStyle }))}
                  options={[
                    { value: 'jungle', label: 'Jungle' },
                    { value: 'drum_and_bass', label: 'Drum and Bass' },
                    { value: 'half_time', label: 'Half Time' },
                    { value: 'boom_bap', label: 'Boom Bap' },
                    { value: 'breakcore', label: 'Breakcore' },
                    { value: 'footwork', label: 'Footwork' },
                    { value: 'garage_two_step', label: 'Garage Two-Step' },
                    { value: 'hardcore', label: 'Hardcore' },
                  ]}
                />
                <CustomSelect
                  value={String(chopOptions.bars)}
                  onChange={(v) => setChopOptions((o) => ({ ...o, bars: Number(v) }))}
                  options={[
                    { value: '8', label: '8 Bars' },
                    { value: '16', label: '16 Bars' },
                  ]}
                />
              </div>
              <div className="flex items-center gap-2">
                <div className="text-[10px] font-mono text-text-muted">Slice method</div>
                <CustomSelect
                  value={chopOptions.sliceMethod ?? 'instruments'}
                  title={offsetRefusal ?? undefined}
                  onChange={(v) => setChopOptions((o) => ({ ...o, sliceMethod: v as 'instruments' | 'offset' }))}
                  options={[
                    { value: 'instruments', label: 'Separate instruments' },
                    { value: 'offset', label: 'Sample offset', disabled: offsetRefusal !== null },
                  ]}
                />
              </div>
              <div className="flex items-center gap-2">
                <div className="text-[10px] font-mono text-text-muted">Character</div>
                <CustomSelect
                  value={chopCharacterOf(chopOptions)}
                  onChange={(v) => { if (v !== 'custom') setChopOptions((o) => withChopCharacter(o, v as ChopCharacter)); }}
                  options={[
                    { value: 'faithful', label: 'Faithful' },
                    { value: 'loose', label: 'Loose' },
                    { value: 'wild', label: 'Wild' },
                    { value: 'mangled', label: 'Mangled' },
                    { value: 'custom', label: 'Custom', disabled: true },
                  ]}
                />
              </div>
              <div className="flex items-center gap-3">
                <Knob
                  label="Density" size="sm" min={0} max={1} defaultValue={DEFAULT_CHOP_OPTIONS.density}
                  value={chopOptions.density} formatValue={percentOfOne}
                  onChange={(v) => setChopOptions((o) => ({ ...o, density: v }))}
                />
                <Knob
                  label="Variation" size="sm" min={0} max={100} step={1} defaultValue={DEFAULT_CHOP_OPTIONS.variation * 100}
                  title="0 plays the break's own bars in order; 100 re-orders and mutates every bar"
                  value={Math.round((chopOptions.drift ?? chopOptions.variation) * 100)} formatValue={percentOfHundred}
                  onChange={(v) => setChopOptions((o) => ({ ...o, drift: v / 100, variation: v / 100 }))}
                />
                <Knob
                  label="Fill Frequency" size="sm" min={0} max={100} step={1} defaultValue={50}
                  title="0 writes no fills; 100 fills every phrase end and mid-phrase, and often between"
                  value={Math.round((chopOptions.fillFrequency ?? 0.5) * 100)} formatValue={percentOfHundred}
                  onChange={(v) => setChopOptions((o) => ({ ...o, fillFrequency: v / 100 }))}
                />
                <div className="space-y-1">
                  <TypedField label="Seed" title="Seed number: the same seed and settings give the same pattern"
                    value={String(chopOptions.seed)}
                    onCommit={(text) => {
                      const seed = Number(text.trim());
                      if (!Number.isInteger(seed) || seed < 1) return false;
                      setChopOptions((o) => ({ ...o, seed }));
                      return true;
                    }} />
                  <Button
                    variant="default" size="sm"
                    onClick={() => setChopOptions((o) => ({ ...o, seed: 1 + Math.floor(Math.random() * 99999) }))}
                  >
                    New Seed
                  </Button>
                </div>
              </div>
              {/* Fill controls follow Variation until turned (the Round 1 rule). */}
              <div className="flex items-center gap-3">
                <Knob
                  label="Rolls" size="sm" min={0} max={1} defaultValue={1}
                  value={chopOptions.rolls ?? 1} formatValue={percentOfOne}
                  onChange={(v) => setChopOptions((o) => ({ ...o, rolls: v }))}
                />
                <Knob
                  label="Reverses" size="sm" min={0} max={1} defaultValue={DEFAULT_CHOP_OPTIONS.variation}
                  value={chopOptions.reverses ?? chopOptions.variation} formatValue={percentOfOne}
                  onChange={(v) => setChopOptions((o) => ({ ...o, reverses: v }))}
                />
                <Knob
                  label="Stutter" size="sm" min={0} max={1} defaultValue={DEFAULT_CHOP_OPTIONS.variation}
                  value={chopOptions.stutter ?? chopOptions.variation} formatValue={percentOfOne}
                  onChange={(v) => setChopOptions((o) => ({ ...o, stutter: v }))}
                />
                <Toggle
                  label="Half-Time Switch"
                  value={chopOptions.halfTimeSwitch ?? chopOptions.variation > 0.3}
                  onChange={(v) => setChopOptions((o) => ({ ...o, halfTimeSwitch: v }))}
                />
              </div>
              <div className="flex items-center gap-3">
                <Knob
                  label="Pitch Down" size="sm" min={0} max={1} defaultValue={0}
                  value={chopOptions.pitchDown ?? 0} formatValue={percentOfOne}
                  onChange={(v) => setChopOptions((o) => ({ ...o, pitchDown: v }))}
                />
                <Knob
                  label="Pitch Drop" size="sm" min={0} max={1} defaultValue={0}
                  value={chopOptions.pitchDrop ?? 0} formatValue={percentOfOne}
                  onChange={(v) => setChopOptions((o) => ({ ...o, pitchDrop: v }))}
                />
                <Knob
                  label="Stretch" size="sm" min={0} max={1} defaultValue={0}
                  value={chopOptions.stretch ?? 0} formatValue={percentOfOne}
                  onChange={(v) => setChopOptions((o) => ({ ...o, stretch: v }))}
                />
                <Toggle
                  label="Split onto Channels"
                  value={chopOptions.splitChannels ?? false}
                  onChange={(v) => setChopOptions((o) => ({ ...o, splitChannels: v }))}
                />
              </div>
              <div className="flex items-center gap-3">
                <Knob
                  label="Note Cut Gate" size="sm" min={0} max={1} defaultValue={0}
                  value={chopOptions.gate ?? 0} formatValue={percentOfOne}
                  onChange={(v) => setChopOptions((o) => ({ ...o, gate: v }))}
                />
                <Knob
                  label="Volume Slides" size="sm" min={0} max={1} defaultValue={0}
                  value={chopOptions.fade ?? 0} formatValue={percentOfOne}
                  onChange={(v) => setChopOptions((o) => ({ ...o, fade: v }))}
                />
                <Knob
                  label="Roll Pitch Sweep" size="sm" min={0} max={1} defaultValue={0}
                  value={chopOptions.sweep ?? 0} formatValue={percentOfOne}
                  onChange={(v) => setChopOptions((o) => ({ ...o, sweep: v }))}
                />
                <div title={panDisabled ? 'Amiga MOD has no panning command' : undefined}>
                  <Knob
                    label="Panning" size="sm" min={0} max={1} defaultValue={0} disabled={panDisabled}
                    value={chopOptions.pan ?? 0} formatValue={percentOfOne}
                    onChange={(v) => setChopOptions((o) => ({ ...o, pan: v }))}
                  />
                </div>
                {panDisabled && <span className="text-[10px] font-mono text-text-muted">Amiga MOD has no panning command</span>}
              </div>
              {previewEvents.length > 0 && (
                <div className="space-y-0.5" title="Click a hit to lock it; locked hits stay when you reroll">
                  {Array.from({ length: chopOptions.bars }, (_, bar) => (
                    <div key={bar} className="flex gap-px">
                      {Array.from({ length: 16 }, (_, step) => {
                        const event = previewEvents.find((e) => e.bar === bar && e.step === step);
                        const hitClass = event ? breakAnalysis?.slices[event.slice]?.hitClass : undefined;
                        const locked = lockedKeys.has(`${bar}:${step}`);
                        return (
                          <Button variant="default" size="sm"
                            key={step} type="button" disabled={!event}
                            aria-label={`Bar ${bar + 1} step ${step + 1}${hitClass ? ` ${hitClass}` : ''}${locked ? ' locked' : ''}`}
                            onClick={() => event && toggleLock(event)}
                            className={`h-3 flex-1 rounded-sm border ${locked ? 'border-accent-primary' : 'border-dark-border'} ${hitClass ? '' : 'bg-dark-bgTertiary'} ${step % 4 === 0 ? 'ml-0.5' : ''}`}
                            style={hitClass ? { backgroundColor: HIT_CLASS_COLORS[hitClass] } : undefined}
                          />
                        );
                      })}
                    </div>
                  ))}
                </div>
              )}
              <Button variant="primary" size="sm" fullWidth icon={<Wand2 size={12} />} loading={isGenerating}
                onClick={handleGeneratePattern} disabled={isGenerating || !effectiveBuffer || noSlices}>
                {isGenerating ? 'Generating...' : 'Generate Pattern'}
              </Button>
              <div className={hint}>
                {noSlices
                  ? 'Slice the sample first (step 1).'
                  : chopOptions.splitChannels
                    ? 'Kick, snare and hats on three channels from the cursor channel. Generate again replaces the last generated patterns; if you edited them, it adds new ones at the end instead.'
                    : 'Writes on the cursor channel. Generate again replaces the last generated patterns; if you edited them, it adds new ones at the end instead.'}
              </div>
            </div>
  
            {/* 4. Export */}
            <div className="space-y-2">
              <div className={sectionTitle}>3. Export the slices</div>
              <Button variant="default" size="sm" fullWidth icon={<Grid3X3 size={12} />} loading={isExportingPads}
                onClick={handleExportToDrumPads} disabled={noSlices || isExporting || isExportingKit || isExportingPads}>
                {isExportingPads ? 'Loading Pads...' : `Export to Drum Pads (${Math.min(slices.length, 64)} pads)`}
              </Button>
              <Button variant="default" size="sm" fullWidth icon={<Zap size={12} />} loading={isExportingKit}
                onClick={handleExportToDrumKit} disabled={noSlices || isExporting || isExportingKit}>
                {isExportingKit ? 'Creating Drum Kit...' : 'Export to Drum Kit (MIDI 36 and up)'}
              </Button>
              <Button variant="default" size="sm" fullWidth icon={<Download size={12} />} loading={isExporting}
                onClick={handleExportSlices} disabled={noSlices || isExporting || isExportingKit}>
                {isExporting ? 'Creating...' : `Create ${slices.length} Sliced Instrument${slices.length === 1 ? '' : 's'}`}
              </Button>
              {noSlices && <div className={hint}>Slice the sample first (step 1).</div>}
            </div>
          </div>
        )}
      </div>
    </div>
  );
};

export default BeatSlicerPanel;

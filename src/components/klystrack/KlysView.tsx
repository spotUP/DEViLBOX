/**
 * KlysView - the klystrack format view: info bar, sequence matrix, pattern grid.
 *
 * Follows the format-view pattern (JamCrackerView, MusicLineView, HivelyView): it reads stores and renders
 * shared components. Transport is the app's main transport, export is the app's Export dialog
 * (nativeExportRouter, KT), and instruments are edited in the instrument panel (SynthTypeDispatcher,
 * editor mode 'klystrack'). The song's real data comes from the engine (useKlysSongData).
 *
 * Position: the tracker position (currentPositionIndex) is the sequence step and the transport row the song row
 * inside it (klysTrackerProjection), written from the engine while playing and from a matrix press while stopped -
 * one source for the matrix and the grid. The grid shows that step, every channel at its own offset into its
 * pattern (klysToFormatChannels), so the play row is the same row on every channel.
 */

import { ResponsivePanel } from '@components/layout/responsive/ResponsivePanel';
import React, { useCallback, useEffect, useMemo } from 'react';
import { useTrackerStore, useFormatStore, useUIStore } from '@stores';
import { useTransportStore } from '@stores/useTransportStore';
import { KlysEngine } from '@engine/klystrack/KlysEngine';
import { setFormatPlaybackRow, setFormatPlaybackPlaying } from '@engine/FormatPlaybackState';
import { PatternEditorCanvas } from '@/components/tracker/PatternEditorCanvas';
import { FormatInfoBar } from '@/components/shared/FormatInfoBar';
import { KlysPositionEditor } from './KlysPositionEditor';
import { klysToFormatChannels, klysSequenceSteps, klysSkipNotice, klysStepIndexAt, klysWindowAt, KLYS_COLUMNS } from './klysAdapter';
import { adjacentFormatPositions } from '@/components/shared/format-editor-types';
import { klysCellChangeFor } from './klysEdit';
import { useKlysSongData } from '@/hooks/useKlysSongData';

export const KlysView: React.FC = () => {
  useKlysSongData();
  const nativeData = useFormatStore((s) => s.klysNative);
  // Tracker position = sequence step, tracker row = song row inside it (klysTrackerProjection).
  const position = useTrackerStore((s) => s.currentPositionIndex);
  const currentRow = useTransportStore((s) => s.currentRow);
  const isPlaying = useTransportStore((s) => s.isPlaying);
  const editorFullscreen = useUIStore((s) => s.editorFullscreen);

  const steps = useMemo(() => (nativeData ? klysSequenceSteps(nativeData) : [0]), [nativeData]);
  const { start, length } = nativeData ? klysWindowAt(nativeData, steps, steps[position] ?? 0) : { start: 0, length: 1 };
  const channels = useMemo(
    () => (nativeData ? klysToFormatChannels(nativeData, { start, length }) : []),
    [nativeData, start, length],
  );
  const skipNotice = useMemo(() => (nativeData ? klysSkipNotice(nativeData) : null), [nativeData]);
  // Ghost rows: the sequence steps before and after this one.
  const ghostChannels = useMemo(
    () => (nativeData
      ? adjacentFormatPositions(klysStepIndexAt(steps, start), steps.length,
        (i) => klysToFormatChannels(nativeData, klysWindowAt(nativeData, steps, steps[i])))
      : undefined),
    [nativeData, steps, start],
  );
  const handleCellChange = useMemo(() => klysCellChangeFor({ start, length }), [start, length]);

  // Smooth scroll: feed the format playback clock straight from the engine (as JamCracker / GT Ultra do), so
  // the canvas rAF loop scrolls at row rate instead of waiting for the deferred store position per song row.
  // The engine reports the row inside the sequence step.
  useEffect(() => {
    if (!nativeData || !KlysEngine.hasInstance()) return;
    const unsub = KlysEngine.getInstance().onPositionUpdate((update) => {
      setFormatPlaybackRow(update.row);
      setFormatPlaybackPlaying(true);
    });
    return () => { unsub(); setFormatPlaybackPlaying(false); };
  }, [nativeData]);

  // A press on the matrix moves the edit position while stopped; while playing the engine owns it.
  const handlePositionClick = useCallback((songRow: number) => {
    if (!useTransportStore.getState().isPlaying) useTrackerStore.getState().setCurrentPosition(klysStepIndexAt(steps, songRow));
  }, [steps]);

  if (!nativeData) {
    return (
      <div className="flex flex-col flex-1 min-h-0 bg-dark-bg font-mono items-center justify-center">
        <span className="text-text-muted text-xs">No klystrack module loaded</span>
      </div>
    );
  }

  return (
    <div className="flex flex-col w-full h-full min-h-0 bg-dark-bg text-text-secondary font-mono text-xs" data-klys-view="">
      {!editorFullscreen && (
        // Channels, Position (sequence step) and song length live in the FT2 panel, shown whenever this bar is.
        <FormatInfoBar
          format="Klystrack"
          items={[
            { label: 'Speed', value: `${nativeData.songSpeed}/${nativeData.songSpeed2}` },
            { label: 'Tick Rate', value: `${nativeData.songRate} Hz` },
            { label: 'Patterns', value: nativeData.patterns.length },
            { label: 'Song Row', value: `${start + currentRow} / ${nativeData.songLength}` },
            ...(skipNotice ? [{ label: 'Skip Pattern', value: skipNotice }] : []),
          ]}
        />
      )}

      {!editorFullscreen && (
        <ResponsivePanel id="order-matrix" title="Order Matrix" phone="keep">
        <div className="flex-shrink-0 border-b border-dark-border">
          <KlysPositionEditor
            nativeData={nativeData}
            songRow={start}
            isPlaying={isPlaying}
            onPositionClick={handlePositionClick}
          />
        </div>
        </ResponsivePanel>
      )}

      <div className="flex-1 min-h-0 overflow-hidden">
        {channels.length > 0 ? (
          <PatternEditorCanvas
            formatColumns={KLYS_COLUMNS}
            formatChannels={channels}
            formatGhostChannels={ghostChannels}
            formatCurrentRow={currentRow}
            formatIsPlaying={isPlaying}
            onFormatCellChange={handleCellChange}
          />
        ) : (
          <div className="flex items-center justify-center h-full text-text-secondary text-xs font-mono">
            Loading pattern data
          </div>
        )}
      </div>
    </div>
  );
};

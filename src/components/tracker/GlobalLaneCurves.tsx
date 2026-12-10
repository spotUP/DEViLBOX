/**
 * GlobalLaneCurves — vertical column overlay rendering curves stored at
 * channelIndex = -1 (the global FX lane).
 *
 * Sits in the GLOBAL_LANE_W slot reserved at the left of channel 0 in
 * PatternEditorCanvas. Renders one column per curve as a stacked SVG so
 * AutoDub global moves (springSlam, sonarPing, riddimSection, etc.) and
 * bus-wide continuous params (dub.echoWet, dub.hpfCutoff, ...) are visible
 * inline with the pattern, just like per-channel automation lanes.
 *
 * Edits like a channel lane (useLaneEditing): press or drag in a curve's
 * slice to write points, double-click to remove one, right-click for presets
 * / clear / remove. Parameters are added with the AutomationParameterPicker
 * above the lane (channelIndex -1). This replaced MasterDubLane, a second
 * 48 px column drawn on top of this one that held a wide single-parameter
 * editor ("Mas" menu, 2026-09-28).
 */

import React, { useMemo, useRef } from 'react';
import { LaneCurvePaths } from './LaneCurvePaths';
import { useAutomationStore } from '@stores';
import type { AutomationCurve } from '@typedefs/automation';
import { useLaneEditing } from './useLaneEditing';

interface Props {
  patternId: string;
  patternLength: number;
  rowHeight: number;
  /** X offset where the lane should start (typically LINE_NUMBER_WIDTH). */
  laneLeft: number;
  /** Total width of the lane column (typically GLOBAL_LANE_W). */
  laneWidth: number;
  /**
   * Where this pattern's row 0 sits inside the overlay. The overlay starts
   * above the current pattern by the previous pattern's ghost rows; drawing
   * at 0 put every global curve that many rows too early.
   */
  topOffset?: number;
  /** Previous / next pattern shown faded above / below the current one, read only. */
  ghost?: boolean;
}

const COLOR_DUB    = 'var(--color-lane-dub, var(--color-accent-highlight))';
const COLOR_GLOBAL = 'var(--color-lane-global, var(--color-accent-secondary))';

function colorFor(parameter: string): string {
  if (parameter.startsWith('dub.')) return COLOR_DUB;
  if (parameter.startsWith('global.')) return COLOR_GLOBAL;
  return COLOR_DUB;
}

export const GlobalLaneCurves: React.FC<Props> = ({
  patternId,
  patternLength,
  rowHeight,
  laneLeft,
  laneWidth,
  topOffset = 0,
  ghost = false,
}) => {
  const allCurves = useAutomationStore(s => s.curves);
  const containerRef = useRef<HTMLDivElement>(null);
  const { beginDraw, removePointAt, openMenu, menuElement } = useLaneEditing({ containerRef, rowHeight, patternLength });

  /** Curves that belong to this pattern's global lane (channelIndex = -1). */
  const globalCurves = useMemo<AutomationCurve[]>(() => {
    return allCurves.filter(c =>
      c.patternId === patternId
      && c.channelIndex === -1
      && c.points.length > 0,
    );
  }, [allCurves, patternId]);

  const totalHeight = patternLength * rowHeight;
  if (totalHeight <= 0 || laneWidth < 4) return null;

  // Stack curves side-by-side within the lane width. Each curve gets an equal
  // slice; values 0..1 are mapped to the slice's horizontal range so a 1.0
  // step touches the right edge of its slice.
  const perCurve = Math.max(4, Math.floor((laneWidth - 2) / globalCurves.length));

  return (
    <div
      ref={containerRef}
      data-global-lane
      style={{
        position: 'absolute',
        top: topOffset,
        left: laneLeft,
        width: laneWidth,
        height: totalHeight,
        pointerEvents: 'none',
        // The whole lane area sits on top of the canvas grid; a faint
        // background tint matches the header so the reserved slot is
        // visible even when no curves exist.
        // No border: the grid renderer draws the lane's right edge as the full-height gutter divider.
        background: 'color-mix(in srgb, var(--color-accent-highlight) 4%, transparent)',
      }}
    >
      <svg
        width={laneWidth}
        height={totalHeight}
        style={{ display: 'block' }}
      >
        {globalCurves.map((curve, idx) => {
          const sliceLeft = 1 + idx * perCurve;
          return (
            <g key={curve.id}>
              {/* Slice divider on the right of each curve except the last */}
              {idx < globalCurves.length - 1 && (
                <line
                  x1={sliceLeft + perCurve - 1}
                  x2={sliceLeft + perCurve - 1}
                  y1={0}
                  y2={totalHeight}
                  stroke="color-mix(in srgb, var(--color-text-muted) 12%, transparent)"
                  strokeWidth={1}
                />
              )}
            </g>
          );
        })}
      </svg>
      {/* One slice per curve: drawn like a channel lane (smooth through every
          point, morphing on change) inside its hit area, which is the editing
          surface and the hover target that reveals the line. */}
      {globalCurves.map((curve, idx) => {
        const sliceLeft = 1 + idx * perCurve;
        const sliceWidth = perCurve - 1;
        return (
          <div
            key={`hit-${curve.id}`}
            className="group"
            data-global-lane-curve={ghost ? undefined : curve.parameter}
            title={ghost ? undefined : curve.parameter}
            style={{ position: 'absolute', top: 0, left: sliceLeft, width: sliceWidth, height: totalHeight, pointerEvents: ghost ? 'none' : 'auto', cursor: 'crosshair' }}
            // laneValueAt maps x in [laneLeft+1, laneLeft+laneWidth-1] to 0..1;
            // the slice draws value v at sliceLeft + v * sliceWidth.
            onPointerDown={ghost ? undefined : (e) => beginDraw(e, curve, sliceLeft - 1, 0, sliceWidth + 2)}
            onDoubleClick={ghost ? undefined : (e) => removePointAt(e, curve, 0)}
            onContextMenu={ghost ? undefined : (e) => openMenu(e, curve.id)}
          >
            <div style={{ position: 'absolute', top: 0, left: -1, width: perCurve + 1, height: totalHeight, pointerEvents: 'none' }}>
              <LaneCurvePaths
                curve={curve}
                patternLength={patternLength}
                rowHeight={rowHeight}
                width={perCurve + 1}
                color={colorFor(curve.parameter)}
                opacity={ghost ? 0.5 : 1}
              />
            </div>
          </div>
        );
      })}
      {!ghost && menuElement}
    </div>
  );
};

/**
 * MacroLanes - Overlay showing internal macro values (cutoff, resonance, etc.) for all channels
 * Positioned to align with channel columns in the pattern editor.
 * A lane is horizontal bars, one per row, the same bars as the open automation lane (LaneBars):
 * a row with a value is a full bar, a row without one shows the last value pale. Drag paints
 * values, Shift + click clears a row.
 */

import React, { useMemo, useCallback, useRef, useState } from 'react';
import { useTrackerStore, useEditorStore } from '@stores';
import type { Pattern } from '@typedefs';
import { cellBarData } from '@/lib/automation/laneBars';
import { laneColor } from '@/lib/automation/laneColors';
import { LaneBars } from './LaneEditLayer';
import { PTK303_LANE_COMMANDS } from '@/lib/import/formats/protrekkr303EffectGlyphs';

const PTK303_LANES = PTK303_LANE_COMMANDS.map(([lane]) => lane);

interface MacroLanesProps {
  pattern: Pattern;
  rowHeight: number;
  channelCount: number;
  channelOffsets: number[];
  channelWidths: number[];
  rowNumWidth: number;
}

const LANE_WIDTH = 14;

export const MacroLanes: React.FC<MacroLanesProps> = React.memo(({
  pattern,
  rowHeight,
  channelCount,
  channelOffsets,
  channelWidths,
  rowNumWidth: _rowNumWidth,
}) => {
  const columnVisibility = useEditorStore((state) => state.columnVisibility);
  const setCell = useTrackerStore((state) => state.setCell);
  
  const [isDrawing, setIsDrawing] = useState(false);
  const [activeLane, setActiveLane] = useState<{ channelIndex: number, parameter: string } | null>(null);
  const activeLaneRef = useRef<{ channelIndex: number, parameter: string } | null>(null);

  const parameters: ('cutoff' | 'resonance' | 'envMod' | 'pan')[] = useMemo(() => {
    const active: ('cutoff' | 'resonance' | 'envMod' | 'pan')[] = [];
    if (columnVisibility.cutoff) active.push('cutoff');
    if (columnVisibility.resonance) active.push('resonance');
    if (columnVisibility.envMod) active.push('envMod');
    if (columnVisibility.pan) active.push('pan');
    return active;
  }, [columnVisibility]);

  const hasPtk303 = pattern.channels.some((c) => c.id.startsWith('ptk303-'));

  const handlePointerMove = useCallback((e: React.PointerEvent | React.MouseEvent) => {
    if (!isDrawing || !activeLaneRef.current) return;

    const { channelIndex, parameter } = activeLaneRef.current;

    // Find the SVG element's bounding rect
    const target = e.currentTarget as HTMLElement;
    const rect = target.getBoundingClientRect();

    // Calculate row from Y position
    const relativeY = e.clientY - rect.top;
    const rowIndex = Math.floor(relativeY / rowHeight);

    // Calculate value from X position within the lane
    if (rowIndex >= 0 && rowIndex < pattern.length) {
      // The span the bars are drawn in (laneBarRect): x 1 to LANE_WIDTH - 1.
      const laneX = e.clientX - rect.left;
      const normalizedX = Math.max(0, Math.min(1, (laneX - 1) / (LANE_WIDTH - 2)));
      const value = Math.round(normalizedX * 255);

      setCell(channelIndex, rowIndex, { [parameter]: value });
    }
  }, [isDrawing, pattern.length, rowHeight, setCell]);

  const endDrawing = useCallback(() => {
    setIsDrawing(false);
    activeLaneRef.current = null;
    setActiveLane(null);
  }, [setIsDrawing, setActiveLane]);

  const handlePointerDown = (channelIndex: number, parameter: string, e: React.PointerEvent) => {
    if (e.shiftKey) {
      // Clear point on shift-click
      const rect = e.currentTarget.getBoundingClientRect();
      const relativeY = e.clientY - rect.top;
      const rowIndex = Math.floor(relativeY / rowHeight);
      if (rowIndex >= 0 && rowIndex < pattern.length) {
        setCell(channelIndex, rowIndex, { [parameter]: undefined });
      }
      return;
    }
    // Capture so a lane drawn with a finger keeps drawing when the finger
    // crosses into the next lane, and releases on pointercancel — the shape
    // in src/components/controls/Fader.tsx.
    try { e.currentTarget.setPointerCapture(e.pointerId); } catch { /* no capture here */ }
    setIsDrawing(true);
    const lane = { channelIndex, parameter };
    activeLaneRef.current = lane;
    setActiveLane(lane);
    handlePointerMove(e);
  };

  // A pointer released outside any lane still ends the draw. `pointerup` and
  // `pointercancel` both count — the second is the one a mouse never sends and
  // a finger does, when the browser takes the pointer away.
  React.useEffect(() => {
    if (!isDrawing) return;
    window.addEventListener('pointerup', endDrawing);
    window.addEventListener('pointercancel', endDrawing);
    return () => {
      window.removeEventListener('pointerup', endDrawing);
      window.removeEventListener('pointercancel', endDrawing);
    };
  }, [isDrawing, endDrawing]);

  if (parameters.length === 0 && !hasPtk303) return null;

  return (
    <div
      className="macro-lanes"
      style={{
        position: 'absolute',
        top: 0,
        left: 0,
        right: 0,
        height: pattern.length * rowHeight,
        zIndex: 5,
        pointerEvents: 'none' // Sub-elements will have pointerEvents: 'auto'
      }}
    >
      {pattern.channels.map((channel, channelIndex) => {
        if (channelIndex >= channelCount) return null;
        if (channel.collapsed) return null;
        // A ProTrekkr song with 303 channels: their cutoff / resonance / env mod lanes only (track commands 33-38).
        const lanes = hasPtk303 ? (channel.id.startsWith('ptk303-') ? PTK303_LANES : []) : parameters;

        const colX = channelOffsets[channelIndex];
        const channelWidth = channelWidths[channelIndex];
        if (channelWidth <= 0) return null; // hidden channel

        return lanes.map((param) => {
          const active = isDrawing && activeLane?.channelIndex === channelIndex && activeLane?.parameter === param;
          const paramIndex = lanes.indexOf(param);
          const laneLeft = colX + channelWidth - (lanes.length - paramIndex) * (LANE_WIDTH + 2) - 4;

          return (
            <div
              key={`${channelIndex}-${param}`}
              onPointerDown={(e) => handlePointerDown(channelIndex, param, e)}
              onPointerMove={handlePointerMove}
              data-macro-lane={param}
              className={`group cursor-crosshair ${active ? 'bg-dark-bgHover' : ''}`}
              style={{
                touchAction: 'none',
                position: 'absolute',
                left: laneLeft,
                top: 0,
                width: LANE_WIDTH,
                height: pattern.length * rowHeight,
                pointerEvents: 'auto',
              }}
            >
              {/* Background track */}
              <div className="absolute inset-y-0 left-[2px] right-[2px] bg-dark-bgHover opacity-0 group-hover:opacity-100" />
              
              <LaneBars data={cellBarData(channel.rows.map((cell) => cell[param]), 255)} rowHeight={rowHeight} color={laneColor(param)} width={LANE_WIDTH} />
            </div>
          );
        });
      })}
    </div>
  );
});
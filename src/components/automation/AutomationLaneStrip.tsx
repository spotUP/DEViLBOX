import React, { useState, useCallback, useMemo, useRef, useEffect } from 'react';
import {
  type AutomationParamDef,
  type AutomationFormat,
  getParamsForFormat,
} from '../../engine/automation/AutomationParams';
import { getAutomationCapture, type CaptureEntry } from '../../engine/automation/AutomationCapture';
import { useRegisterLaneStore } from '../../stores/useRegisterLaneStore';
import { useVisualizationAnimation } from '@hooks/useVisualizationAnimation';
import { resolveColor, withAlpha } from '@components/ui/controlColor';
import { useThemeRevision } from '@hooks/useThemeRevision';

interface AutomationLaneStripProps {
  format: AutomationFormat;
  formatConfig?: { sidCount?: number; channelCount?: number; chipType?: string };
  patternId: string;
  patternLength: number;
  currentRow: number;
  isPlaying: boolean;
}

export const AutomationLaneStrip: React.FC<AutomationLaneStripProps> = ({
  format,
  formatConfig,
  patternLength,
  currentRow,
  isPlaying,
}) => {
  const lanes = useRegisterLaneStore(s => s.lanes);
  const removeLane = useRegisterLaneStore(s => s.removeLane);
  const setLaneHeight = useRegisterLaneStore(s => s.setLaneHeight);
  const [collapsed, setCollapsed] = useState(false);

  const allParams = useMemo(
    () => getParamsForFormat(format, formatConfig),
    [format, formatConfig],
  );
  const paramById = useMemo(() => {
    const map = new Map<string, AutomationParamDef>();
    for (const p of allParams) map.set(p.id, p);
    return map;
  }, [allParams]);

  if (lanes.length === 0) return null;

  return (
    <div className="flex-shrink-0 border-t border-dark-border bg-dark-bg">
      {/* Header bar */}
      <div className="flex items-center h-5 px-2 bg-dark-bgSecondary border-b border-dark-border text-xs text-text-muted select-none">
        <button
          onClick={() => setCollapsed(!collapsed)}
          className="mr-2 text-text-muted hover:text-text-primary w-3"
        >
          {collapsed ? '\u25B6' : '\u25BC'}
        </button>
        <span className="font-medium">Automation</span>
        <span className="ml-2 opacity-50">{lanes.length}</span>
      </div>

      {/* Lanes */}
      {!collapsed && lanes.map(lane => {
        const paramDef = paramById.get(lane.paramId);
        return (
          <div key={lane.id} className="border-b border-dark-border" style={{ height: lane.height }}>
            {/* Lane header */}
            <div className="flex items-center h-4 px-2 bg-dark-bgSecondary text-xs gap-1">
              <button
                onClick={() => removeLane(lane.paramId)}
                className="text-text-muted hover:text-accent-error text-xs w-3 flex-shrink-0"
                title="Remove lane"
              >
                x
              </button>
              <span className="text-text-secondary truncate text-[10px]">
                {paramDef?.label ?? lane.paramId}
              </span>
              <span className="flex-1" />
              <button
                onClick={() => {
                  const heights = [24, 48, 72];
                  const idx = heights.indexOf(lane.height);
                  setLaneHeight(lane.paramId, heights[(idx + 1) % heights.length]);
                }}
                className="text-text-muted hover:text-text-primary text-[10px] w-3 flex-shrink-0 text-center"
                title="Resize lane"
              >
                {lane.height === 24 ? 'S' : lane.height === 48 ? 'M' : 'L'}
              </button>
            </div>

            {/* Lane curve area */}
            <div className="relative" style={{ height: lane.height - 16 }}>
              <LaneCurveCanvas
                paramId={lane.paramId}
                paramDef={paramDef}
                patternLength={patternLength}
                height={lane.height - 16}
                currentRow={currentRow}
                isPlaying={isPlaying}
              />
            </div>
          </div>
        );
      })}
    </div>
  );
};

/** Canvas renderer for a single automation lane */
const LaneCurveCanvas: React.FC<{
  paramId: string;
  paramDef?: AutomationParamDef;
  patternLength: number;
  height: number;
  currentRow: number;
  isPlaying: boolean;
}> = ({ paramId, paramDef: _paramDef, patternLength, height, currentRow, isPlaying }) => {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const themeRevision = useThemeRevision(); // re-draw on a theme or mode switch
  const containerRef = useRef<HTMLDivElement>(null);
  const widthRef = useRef(800);
  const [dragIdx, setDragIdx] = useState<number | null>(null);

  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;
    const obs = new ResizeObserver(entries => {
      for (const entry of entries) {
        const w = Math.round(entry.contentRect.width);
        if (w > 0) {
          widthRef.current = w;
          const canvas = canvasRef.current;
          if (canvas && canvas.width !== w * 2) {
            canvas.width = w * 2;
            canvas.height = height * 2;
          }
        }
      }
    });
    obs.observe(el);
    return () => obs.disconnect();
  }, [height]);

  const renderFrame = useCallback((): boolean => {
    const canvas = canvasRef.current;
    if (!canvas) return false;
    const ctx = canvas.getContext('2d');
    if (!ctx) return false;

    const w = canvas.width;
    const h = canvas.height;
    ctx.clearRect(0, 0, w, h);

    const capture = getAutomationCapture();
    const entries = capture.getAll(paramId);

    if (entries.length === 0) {
      ctx.strokeStyle = resolveColor('var(--color-border-light)');
      ctx.lineWidth = 1;
      ctx.setLineDash([6, 6]);
      ctx.beginPath();
      ctx.moveTo(0, h / 2);
      ctx.lineTo(w, h / 2);
      ctx.stroke();
      ctx.setLineDash([]);
    } else {
      drawCurve(ctx, entries, w, h, patternLength);
      const maxTick = Math.max(patternLength, entries[entries.length - 1].tick + 1);
      for (let i = 0; i < entries.length; i++) {
        const px = (entries[i].tick / maxTick) * w;
        const py = (1 - entries[i].value) * h;
        ctx.beginPath();
        ctx.arc(px, py, 3, 0, Math.PI * 2);
        ctx.fillStyle = i === dragIdx ? resolveColor('var(--color-text)') : withAlpha(resolveColor('var(--color-accent-highlight)'), 0.7);
        ctx.fill();
      }
    }

    if (isPlaying && patternLength > 0) {
      const px = (currentRow / patternLength) * w;
      ctx.strokeStyle = withAlpha(resolveColor('var(--color-text)'), 0.4);
      ctx.lineWidth = 2;
      ctx.setLineDash([]);
      ctx.beginPath();
      ctx.moveTo(px, 0);
      ctx.lineTo(px, h);
      ctx.stroke();
    }

    return isPlaying && patternLength > 0;
  }, [paramId, patternLength, currentRow, isPlaying, dragIdx, themeRevision]);

  // Draw once on mount / prop change so the static curve is visible when stopped.
  useEffect(() => { renderFrame(); }, [renderFrame]);

  // Continuous playhead animation only while playing (0 CPU when stopped).
  useVisualizationAnimation({ onFrame: renderFrame, enabled: isPlaying, fps: 60, follows: 'time' });

  const getMousePos = useCallback((e: React.MouseEvent<HTMLCanvasElement>) => {
    const canvas = canvasRef.current;
    if (!canvas) return { tick: 0, value: 0 };
    const rect = canvas.getBoundingClientRect();
    const x = e.clientX - rect.left;
    const y = e.clientY - rect.top;
    const capture = getAutomationCapture();
    const entries = capture.getAll(paramId);
    const maxTick = entries.length > 0
      ? Math.max(patternLength, entries[entries.length - 1].tick + 1)
      : patternLength;
    return {
      tick: Math.round((x / rect.width) * maxTick),
      value: Math.max(0, Math.min(1, 1 - (y / rect.height))),
    };
  }, [paramId, patternLength]);

  const findNearPoint = useCallback((e: React.MouseEvent<HTMLCanvasElement>) => {
    const canvas = canvasRef.current;
    if (!canvas) return -1;
    const rect = canvas.getBoundingClientRect();
    const mx = e.clientX - rect.left;
    const my = e.clientY - rect.top;
    const capture = getAutomationCapture();
    const entries = capture.getAll(paramId);
    if (entries.length === 0) return -1;
    const maxTick = Math.max(patternLength, entries[entries.length - 1].tick + 1);
    for (let i = 0; i < entries.length; i++) {
      const px = (entries[i].tick / maxTick) * rect.width;
      const py = (1 - entries[i].value) * rect.height;
      if (Math.abs(px - mx) < 6 && Math.abs(py - my) < 6) return i;
    }
    return -1;
  }, [paramId, patternLength]);

  const handlePointerDown = useCallback((e: React.PointerEvent<HTMLCanvasElement>) => {
    // Capture so the drag follows the pointer off the canvas and ends on
    // pointercancel — the shape in src/components/controls/Fader.tsx.
    try { e.currentTarget.setPointerCapture(e.pointerId); } catch { /* no capture here */ }
    const idx = findNearPoint(e);
    if (idx >= 0) {
      setDragIdx(idx);
    } else {
      const { tick, value } = getMousePos(e);
      const capture = getAutomationCapture();
      capture.push(paramId, tick, value);
    }
  }, [findNearPoint, getMousePos, paramId]);

  const handlePointerMove = useCallback((e: React.PointerEvent<HTMLCanvasElement>) => {
    if (dragIdx === null) return;
    const { value } = getMousePos(e);
    const capture = getAutomationCapture();
    const entries = capture.getAll(paramId);
    if (dragIdx < entries.length) {
      entries[dragIdx].value = value;
    }
  }, [dragIdx, getMousePos, paramId]);

  const handlePointerUp = useCallback(() => { setDragIdx(null); }, []);

  const handleDoubleClick = useCallback((e: React.MouseEvent<HTMLCanvasElement>) => {
    const idx = findNearPoint(e);
    if (idx >= 0) {
      const capture = getAutomationCapture();
      const entries = capture.getAll(paramId);
      capture.clearParam(paramId);
      for (let i = 0; i < entries.length; i++) {
        if (i !== idx) capture.push(paramId, entries[i].tick, entries[i].value, entries[i].sourceRef);
      }
    }
  }, [findNearPoint, paramId]);

  return (
    <div ref={containerRef} className="w-full h-full">
      <canvas
        ref={canvasRef}
        width={1600}
        height={height * 2}
        className="w-full h-full cursor-crosshair"
        style={{ touchAction: 'none' }}
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerUp}
        onPointerCancel={handlePointerUp}
        onDoubleClick={handleDoubleClick}
      />
    </div>
  );
};

function drawCurve(
  ctx: CanvasRenderingContext2D,
  entries: CaptureEntry[],
  w: number,
  h: number,
  patternLength: number,
): void {
  if (entries.length === 0) return;
  const maxTick = Math.max(patternLength, entries[entries.length - 1].tick + 1);

  ctx.beginPath();
  for (let i = 0; i < entries.length; i++) {
    const x = (entries[i].tick / maxTick) * w;
    const y = (1 - entries[i].value) * h;
    if (i === 0) ctx.moveTo(x, y);
    else ctx.lineTo(x, y);
  }

  ctx.strokeStyle = withAlpha(resolveColor('var(--color-accent-highlight)'), 0.8);
  ctx.lineWidth = 2;
  ctx.stroke();

  const lastEntry = entries[entries.length - 1];
  ctx.lineTo((lastEntry.tick / maxTick) * w, h);
  ctx.lineTo((entries[0].tick / maxTick) * w, h);
  ctx.closePath();
  ctx.fillStyle = withAlpha(resolveColor('var(--color-accent-highlight)'), 0.08);
  ctx.fill();
}

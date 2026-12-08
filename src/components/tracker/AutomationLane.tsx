/**
 * AutomationLane - Inline automation curve editor for pattern editor
 * Displays a miniature automation curve below channel rows.
 * Parameters are resolved dynamically from the channel's instrument via NKS maps.
 */

import React, { useRef, useCallback, useState, useEffect, useMemo } from 'react';
import { resolveColor } from '@components/ui/controlColor';
import { useAutomationStore } from '@stores/useAutomationStore';
import { useChannelAutomationParams } from '@hooks/useChannelAutomationParams';
import type { AutomatableParamInfo } from '@hooks/useChannelAutomationParams';
import { ChevronDown, ChevronUp, Trash2 } from 'lucide-react';
import { MOVE_COLOR } from '@/engine/dub/moveColors';
import { Button } from '../ui/Button';

// Tailwind bg-* class → concrete CSS variable name.
// MOVE_COLOR values are 'bg-accent-primary', 'bg-text-primary', etc.
// Tailwind maps these to CSS vars that don't follow a simple 'bg-X → --color-X' rule.
const TAILWIND_BG_TO_CSS_VAR: Record<string, string> = {
  'accent-primary':   '--color-accent',
  'accent-secondary': '--color-accent-secondary',
  'accent-highlight': '--color-accent-highlight',
  'accent-warning':   '--color-warning',
  'accent-error':     '--color-error',
  'accent-success':   '--color-success',
  'text-primary':     '--color-text',
  'text-secondary':   '--color-text-secondary',
  'text-muted':       '--color-text-muted',
};

/** Convert 'dub.echoThrow' → 'Echo Throw' */
function dubMoveLabel(parameter: string): string {
  const moveId = parameter.slice(4); // strip 'dub.'
  return moveId.replace(/([A-Z])/g, ' $1').replace(/^./, s => s.toUpperCase()).trim();
}

/** Map 'dub.echoThrow' to a CSS color string using MOVE_COLOR. */
function dubMoveColor(parameter: string): string {
  const moveId = parameter.slice(4); // strip 'dub.'
  const cls = MOVE_COLOR[moveId] ?? 'bg-text-muted';
  // Strip leading 'bg-' and trailing opacity suffix like '/70'
  const tokenName = cls.replace(/^bg-/, '').replace(/\/\d+$/, '');
  const cssVar = TAILWIND_BG_TO_CSS_VAR[tokenName] ?? '--color-text-muted';
  return `var(${cssVar})`;
}

interface AutomationLaneProps {
  patternId: string;
  channelIndex: number;
  patternLength: number;
  rowHeight?: number;
  /** If true, shows in compact mini mode */
  compact?: boolean;
  /** Called when automation changes */
  onAutomationChange?: () => void;
}

export const AutomationLane: React.FC<AutomationLaneProps> = ({
  patternId,
  channelIndex,
  patternLength,
  rowHeight: _rowHeight = 20,
  compact = false,
  onAutomationChange,
}) => {
  void _rowHeight;
  const {
    getCurvesForPattern,
    addCurve,
    addPoint,
    removeCurve,
  } = useAutomationStore();

  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [isExpanded, setIsExpanded] = useState(!compact);
  const [activeParamKey, setActiveParamKey] = useState<string | null>(null);
  const [isDragging, setIsDragging] = useState(false);
  const [showParamMenu, setShowParamMenu] = useState(false);

  // Dynamic params from channel's instrument
  const { params } = useChannelAutomationParams(channelIndex);

  // Auto-select first param when instrument changes
  useEffect(() => {
    if (params.length === 0) return;
    if (!activeParamKey || !params.find((p) => p.key === activeParamKey)) {
      requestAnimationFrame(() => setActiveParamKey(params[0].key));
    }
  }, [params, activeParamKey]);

  const activeParameter = activeParamKey ?? params[0]?.key ?? '';

  // Get curves for this channel
  const curves = getCurvesForPattern(patternId, channelIndex);
  const activeCurve = useMemo(
    () => curves.find((c) => c.parameter === activeParameter),
    [curves, activeParameter]
  );

  // Get parameter info
  const paramInfo: AutomatableParamInfo | undefined = params.find((p) => p.key === activeParameter);

  // Dub-move overrides
  const isDub = activeParameter.startsWith('dub.');
  const resolvedColor = isDub ? dubMoveColor(activeParameter) : (paramInfo?.color ?? 'var(--color-synth-filter)');
  const resolvedLabel = isDub ? dubMoveLabel(activeParameter) : (paramInfo?.shortLabel ?? activeParameter ?? '---');

  // Canvas dimensions
  const width = 200;
  const height = compact ? 32 : 60;

  // Draw the automation curve
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;

    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const cs = getComputedStyle(canvas);
    ctx.fillStyle = cs.getPropertyValue('--color-bg-secondary').trim() || '#1a1a2e';
    ctx.fillRect(0, 0, width, height);

    // Grid lines
    ctx.strokeStyle = cs.getPropertyValue('--color-border').trim() || '#2a2a3e';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(0, height / 2);
    ctx.lineTo(width, height / 2);
    ctx.stroke();

    for (let row = 0; row < patternLength; row += 16) {
      const x = (row / patternLength) * width;
      ctx.beginPath();
      ctx.moveTo(x, 0);
      ctx.lineTo(x, height);
      ctx.stroke();
    }

    // Resolve color — dub.* moves use MOVE_COLOR, others use paramInfo
    const curveColor = getComputedColor(canvas, resolvedColor);

    if (activeCurve && activeCurve.points.length > 0) {
      // Dub MOVES are steps whatever the stored mode says: a move is on, then
      // off, and drawing a slope between those two states would show a gesture
      // that cannot happen.
      //
      // A dub SEND is the opposite — a fader ride is one continuous movement,
      // and forcing it to steps drew a recorded ride as a staircase while it
      // replayed as the smooth curve it was (X5/X7). So the send honours its
      // stored mode, like any other continuous parameter.
      const isDubMove = activeCurve.parameter.startsWith('dub.')
        && !activeCurve.parameter.startsWith('dub.channelSend');
      const effectiveMode = isDubMove ? 'steps' : activeCurve.mode;

      ctx.strokeStyle = curveColor;
      ctx.lineWidth = 2;
      ctx.beginPath();

      activeCurve.points.forEach((point, i) => {
        const x = (point.row / patternLength) * width;
        // Values are 0-1 normalized
        const y = height - point.value * height;
        if (i === 0) {
          ctx.moveTo(x, y);
        } else if (effectiveMode === 'steps') {
          // Step-connect: horizontal then vertical
          const prevPoint = activeCurve.points[i - 1];
          const prevY = height - prevPoint.value * height;
          ctx.lineTo(x, prevY);
          ctx.lineTo(x, y);
        } else {
          ctx.lineTo(x, y);
        }
      });
      ctx.stroke();

      // Points
      ctx.fillStyle = curveColor;
      activeCurve.points.forEach((point) => {
        const x = (point.row / patternLength) * width;
        const y = height - point.value * height;
        ctx.beginPath();
        ctx.arc(x, y, 4, 0, Math.PI * 2);
        ctx.fill();
      });
    }

    if (!activeCurve || activeCurve.points.length === 0) {
      ctx.fillStyle = cs.getPropertyValue('--color-text-muted').trim() || resolveColor('var(--color-text-muted)');
      ctx.font = '10px system-ui';
      ctx.textAlign = 'center';
      ctx.fillText('Click to add points', width / 2, height / 2 + 4);
    }
  }, [activeCurve, patternLength, width, height, resolvedColor]);

  // Handle canvas click
  const handleCanvasClick = useCallback(
    (e: React.MouseEvent<HTMLCanvasElement>) => {
      const canvas = canvasRef.current;
      if (!canvas) return;

      const rect = canvas.getBoundingClientRect();
      const x = e.clientX - rect.left;
      const y = e.clientY - rect.top;

      const row = Math.round((x / width) * patternLength);
      const value = Math.max(0, Math.min(1, 1 - y / height));

      let curveId = activeCurve?.id;
      if (!curveId) {
        curveId = addCurve(patternId, channelIndex, activeParameter);
      }
      addPoint(curveId, row, value);
      onAutomationChange?.();
    },
    [activeCurve, patternId, channelIndex, activeParameter, patternLength, width, height, addCurve, addPoint, onAutomationChange]
  );

  const handlePointerMove = useCallback(
    (e: React.PointerEvent<HTMLCanvasElement>) => {
      if (!isDragging || !activeCurve) return;
      const canvas = canvasRef.current;
      if (!canvas) return;

      const rect = canvas.getBoundingClientRect();
      const x = e.clientX - rect.left;
      const y = e.clientY - rect.top;

      const row = Math.round((x / width) * patternLength);
      const value = Math.max(0, Math.min(1, 1 - y / height));
      addPoint(activeCurve.id, row, value);
    },
    [isDragging, activeCurve, patternLength, width, height, addPoint]
  );

  const handleClear = useCallback(() => {
    if (activeCurve) {
      removeCurve(activeCurve.id);
      onAutomationChange?.();
    }
  }, [activeCurve, removeCurve, onAutomationChange]);

  if (compact && !isExpanded) {
    return (
      <div className="flex items-center gap-1 px-2 py-1 bg-dark-bgSecondary border-t border-dark-border">
        <Button variant="ghost" size="sm"
          onClick={() => setIsExpanded(true)}
          className="flex items-center gap-1 text-[10px] text-text-muted hover:text-text-primary"
        >
          <ChevronDown size={10} />
          <span style={{ color: resolvedColor }}>{resolvedLabel}</span>
          {activeCurve && activeCurve.points.length > 0 && (
            <span className="w-2 h-2 rounded-full" style={{ backgroundColor: resolvedColor }} />
          )}
        </Button>
      </div>
    );
  }

  return (
    <div className="bg-dark-bgSecondary border-t border-dark-border">
      {/* Header */}
      <div className="flex items-center justify-between px-2 py-1 border-b border-dark-border/50">
        <div className="flex items-center gap-2">
          {compact && (
            <Button variant="ghost" size="sm"
              onClick={() => setIsExpanded(false)}
              className="p-0.5 text-text-muted hover:text-text-primary"
            >
              <ChevronUp size={12} />
            </Button>
          )}

          {/* Parameter selector */}
          <div className="relative">
            <Button variant="ghost" size="sm"
              onClick={() => setShowParamMenu(!showParamMenu)}
              className="flex items-center gap-1 px-2 py-0.5 rounded text-xs font-medium transition-colors"
              style={{ color: resolvedColor, backgroundColor: `${resolvedColor}20` }}
            >
              {resolvedLabel}
              <ChevronDown size={10} />
            </Button>

            {showParamMenu && (
              <div className="absolute top-full left-0 mt-1 bg-dark-bgTertiary border border-dark-border rounded shadow-lg z-10 max-h-64 overflow-y-auto">
                {params.map((param) => {
                  const hasCurve = curves.some((c) => c.parameter === param.key);
                  return (
                    <Button variant="default" size="sm"
                      key={param.key}
                      onClick={() => {
                        setActiveParamKey(param.key);
                        setShowParamMenu(false);
                      }}
                      className={`
                        flex items-center gap-2 w-full px-3 py-1.5 text-xs text-left transition-colors
                        ${activeParameter === param.key ? 'bg-dark-bgActive' : 'hover:bg-dark-bgHover'}
                      `}
                    >
                      <span
                        className="w-2 h-2 rounded-full flex-shrink-0"
                        style={{ backgroundColor: param.color }}
                      />
                      <span className="text-text-secondary">{param.name}</span>
                      {hasCurve && (
                        <span className="ml-auto text-[10px] text-text-muted">has data</span>
                      )}
                    </Button>
                  );
                })}
              </div>
            )}
          </div>
        </div>

        <div className="flex items-center gap-1">
          {activeCurve && activeCurve.points.length > 0 && (
            <Button variant="ghost" size="sm"
              onClick={handleClear}
              className="p-1 text-text-muted hover:text-accent-error transition-colors"
              title="Clear automation"
            >
              <Trash2 size={12} />
            </Button>
          )}
        </div>
      </div>

      {/* Canvas */}
      <div className="p-1">
        <canvas
          ref={canvasRef}
          width={width}
          height={height}
          className="w-full rounded cursor-crosshair"
          style={{ touchAction: 'none' }}
          onClick={handleCanvasClick}
          onPointerDown={(e) => {
            // Capture so drawing follows the pointer off the lane — the shape
            // in src/components/controls/Fader.tsx.
            try { e.currentTarget.setPointerCapture(e.pointerId); } catch { /* no capture here */ }
            setIsDragging(true);
          }}
          onPointerUp={() => setIsDragging(false)}
          onPointerCancel={() => setIsDragging(false)}
          onPointerMove={handlePointerMove}
        />
      </div>

      {activeCurve && activeCurve.points.length > 0 && (
        <div className="px-2 pb-1 text-[10px] text-text-muted">
          {activeCurve.points.length} point{activeCurve.points.length !== 1 ? 's' : ''}
        </div>
      )}
    </div>
  );
};

/** Resolve a CSS variable string to a concrete color for canvas rendering */
function getComputedColor(element: HTMLElement, cssVar: string): string {
  if (!cssVar.startsWith('var(')) return cssVar;
  const varName = cssVar.slice(4, -1).trim();
  const computed = getComputedStyle(element).getPropertyValue(varName).trim();
  return computed || '#4f9d69';
}

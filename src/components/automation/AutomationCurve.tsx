/**
 * AutomationCurveCanvas - Canvas-based automation curve editor
 * Full-width with vertical grid lines for each pattern position
 */

import React, { useRef, useEffect, useState, useCallback } from 'react';
import { resolveColor } from '@components/ui/controlColor';
import { CustomSelect } from '@components/common/CustomSelect';
import type { AutomationCurve as AutomationCurveType, AutomationPoint } from '@typedefs/automation';

interface AutomationCurveCanvasProps {
  curve: AutomationCurveType;
  parameter: string;
  patternLength: number;
  onChange: (curve: AutomationCurveType) => void;
}

type DrawMode = 'pencil' | 'line' | 'select';
type PresetShape = 'rampUp' | 'rampDown' | 'triangle' | 'sine' | 'saw' | 'square' | 'random' | 'sine2x' | 'sine4x' | 'staircase4' | 'staircase8' | 'reverseSaw';

export const AutomationCurveCanvas: React.FC<AutomationCurveCanvasProps> = ({
  curve,
  parameter,
  patternLength,
  onChange,
}) => {
  const containerRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [drawMode, setDrawMode] = useState<DrawMode>('pencil');
  const [isDrawing, setIsDrawing] = useState(false);
  const [selectedPoint, setSelectedPoint] = useState<number | null>(null);
  const [selectedPoints, setSelectedPoints] = useState<Set<number>>(new Set());
  const [canvasWidth, setCanvasWidth] = useState(800);
  const [snapEnabled, setSnapEnabled] = useState(true);
  const [snapQuantize] = useState<number>(1); // 1=row, 2=half-row, 4=quarter, 0=free
  const [valueQuantize, setValueQuantize] = useState<number>(0); // 0=free, 4=quarter, 8=eighth, 16=sixteenth
  const [lassoStart, setLassoStart] = useState<{ x: number; y: number } | null>(null);
  const [lassoEnd, setLassoEnd] = useState<{ x: number; y: number } | null>(null);
  const [groupDragStart, setGroupDragStart] = useState<{ row: number; value: number } | null>(null);

  const height = 200;
  const paddingLeft = 35;  // Space for Y-axis labels
  const paddingRight = 10;
  const paddingTop = 10;
  const paddingBottom = 25;  // Space for X-axis labels

  // Theme-aware colors
  const curveColor1 = '#00d4aa';
  const curveColor2 = '#7c3aed';
  const pointGlow = 'rgba(0, 212, 170, 0.3)';
  const gridColor = resolveColor('var(--color-bg-secondary)');
  const gridColorMajor = resolveColor('var(--color-border)');
  const bgColor = resolveColor('var(--color-bg)');
  const labelColor = resolveColor('var(--color-text-muted)');

  // Resize observer to track container width
  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;

    const resizeObserver = new ResizeObserver((entries) => {
      for (const entry of entries) {
        setCanvasWidth(entry.contentRect.width);
      }
    });

    resizeObserver.observe(container);
    setCanvasWidth(container.clientWidth);

    return () => resizeObserver.disconnect();
  }, []);

  // Drawing area dimensions
  const drawWidth = canvasWidth - paddingLeft - paddingRight;
  const drawHeight = height - paddingTop - paddingBottom;

  // Convert row index to canvas X coordinate
  const rowToX = useCallback(
    (row: number): number => {
      return paddingLeft + (row / patternLength) * drawWidth;
    },
    [patternLength, drawWidth]
  );

  // Convert value (0-1) to canvas Y coordinate
  const valueToY = useCallback((value: number): number => {
    return paddingTop + (1 - value) * drawHeight;
  }, [drawHeight]);

  // Convert canvas X to row index
  const xToRow = useCallback(
    (x: number): number => {
      const normalized = (x - paddingLeft) / drawWidth;
      return Math.round(normalized * patternLength);
    },
    [patternLength, drawWidth]
  );

  // Convert canvas Y to value (0-1)
  const yToValue = useCallback((y: number): number => {
    const normalized = 1 - (y - paddingTop) / drawHeight;
    return Math.max(0, Math.min(1, normalized));
  }, [drawHeight]);

  // Draw the curve
  const drawCurve = useCallback(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;

    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    // Clear canvas with dark background
    ctx.fillStyle = bgColor;
    ctx.fillRect(0, 0, canvasWidth, height);

    // Draw vertical grid lines for each pattern position
    for (let row = 0; row <= patternLength; row++) {
      const x = rowToX(row);
      const isMajor = row % 16 === 0;
      const isMinor = row % 4 === 0;

      ctx.strokeStyle = isMajor ? gridColorMajor : gridColor;
      ctx.lineWidth = isMajor ? 1.5 : 0.5;

      // Only draw every row if pattern is small, otherwise every 4th
      if (patternLength <= 64 || isMinor) {
        ctx.beginPath();
        ctx.moveTo(x, paddingTop);
        ctx.lineTo(x, height - paddingBottom);
        ctx.stroke();
      }

      // Draw row numbers at major positions
      if (isMajor && row < patternLength) {
        ctx.fillStyle = labelColor;
        ctx.font = '9px JetBrains Mono, monospace';
        ctx.textAlign = 'center';
        ctx.fillText(row.toString(), x, height - 8);
      }
    }

    // Draw horizontal grid lines (0%, 25%, 50%, 75%, 100%)
    ctx.strokeStyle = gridColor;
    ctx.lineWidth = 0.5;
    for (let i = 0; i <= 4; i++) {
      const y = paddingTop + (i / 4) * drawHeight;
      const isMajor = i === 2; // 50% line

      ctx.strokeStyle = isMajor ? gridColorMajor : gridColor;
      ctx.lineWidth = isMajor ? 1 : 0.5;

      ctx.beginPath();
      ctx.moveTo(paddingLeft, y);
      ctx.lineTo(canvasWidth - paddingRight, y);
      ctx.stroke();
    }

    // Draw Y-axis labels
    ctx.fillStyle = labelColor;
    ctx.font = '9px JetBrains Mono, monospace';
    ctx.textAlign = 'right';
    ctx.fillText('1.0', paddingLeft - 5, paddingTop + 4);
    ctx.fillText('0.5', paddingLeft - 5, paddingTop + drawHeight / 2 + 3);
    ctx.fillText('0.0', paddingLeft - 5, height - paddingBottom + 3);

    // Draw curve line
    if (curve.points.length > 0) {
      // Gradient stroke (or solid cyan for cyan theme)
      const gradient = ctx.createLinearGradient(paddingLeft, 0, canvasWidth - paddingRight, 0);
      gradient.addColorStop(0, curveColor1);
      gradient.addColorStop(1, curveColor2);

      ctx.strokeStyle = gradient;
      ctx.lineWidth = 2;
      ctx.beginPath();

      const sortedPoints = [...curve.points].sort((a, b) => a.row - b.row);

      sortedPoints.forEach((point, i) => {
        const x = rowToX(point.row);
        const y = valueToY(point.value);

        if (i === 0) {
          ctx.moveTo(x, y);
        } else {
          if (curve.interpolation === 'linear') {
            ctx.lineTo(x, y);
          } else if (curve.interpolation === 'exponential') {
            // Exponential curve
            const prevPoint = sortedPoints[i - 1];
            const prevX = rowToX(prevPoint.row);
            const prevY = valueToY(prevPoint.value);
            const cpX = prevX + (x - prevX) * 0.5;
            const cpY = prevY;
            ctx.quadraticCurveTo(cpX, cpY, x, y);
          }
        }
      });

      ctx.stroke();

      // Draw points
      sortedPoints.forEach((point, i) => {
        const x = rowToX(point.row);
        const y = valueToY(point.value);
        const isSelected = i === selectedPoint || selectedPoints.has(i);

        // Point glow for selected
        if (isSelected) {
          ctx.fillStyle = pointGlow;
          ctx.beginPath();
          ctx.arc(x, y, 10, 0, Math.PI * 2);
          ctx.fill();
        }

        ctx.fillStyle = isSelected ? curveColor1 : curveColor2;
        ctx.beginPath();
        ctx.arc(x, y, 5, 0, Math.PI * 2);
        ctx.fill();

        // White center
        ctx.fillStyle = resolveColor('var(--color-text)');
        ctx.beginPath();
        ctx.arc(x, y, 2, 0, Math.PI * 2);
        ctx.fill();
      });

      // Draw lasso rectangle
      if (lassoStart && lassoEnd) {
        ctx.strokeStyle = curveColor1;
        ctx.lineWidth = 1;
        ctx.setLineDash([4, 4]);
        ctx.strokeRect(
          lassoStart.x, lassoStart.y,
          lassoEnd.x - lassoStart.x, lassoEnd.y - lassoStart.y
        );
        ctx.fillStyle = `${curveColor1}15`;
        ctx.fillRect(
          lassoStart.x, lassoStart.y,
          lassoEnd.x - lassoStart.x, lassoEnd.y - lassoStart.y
        );
        ctx.setLineDash([]);
      }
    }
  }, [curve, patternLength, selectedPoint, selectedPoints, lassoStart, lassoEnd, rowToX, valueToY, curveColor1, curveColor2, pointGlow, canvasWidth, bgColor, gridColor, gridColorMajor, labelColor, drawWidth, drawHeight]);

  useEffect(() => {
    drawCurve();
  }, [drawCurve]);

  // Track if we're dragging a point
  const [isDragging, setIsDragging] = useState(false);

  // Handle mouse down
  const handlePointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    // Capture so the drag follows the pointer off the canvas and ends on
    // pointercancel — the shape in src/components/controls/Fader.tsx.
    try { e.currentTarget.setPointerCapture(e.pointerId); } catch { /* no capture here */ }
    const canvas = canvasRef.current;
    if (!canvas) return;

    const rect = canvas.getBoundingClientRect();
    const scaleX = canvas.width / rect.width;
    const scaleY = canvas.height / rect.height;
    const x = (e.clientX - rect.left) * scaleX;
    const y = (e.clientY - rect.top) * scaleY;

    const row = xToRow(x);
    const value = yToValue(y);

    // Always check if clicking near an existing point first (for dragging)
    const nearestIndex = curve.points.findIndex((p) => {
      const px = rowToX(p.row);
      const py = valueToY(p.value);
      return Math.hypot(px - x, py - y) < 15;
    });

    if (nearestIndex >= 0) {
      if (drawMode === 'select' && selectedPoints.has(nearestIndex)) {
        // Clicked on an already-selected point in select mode — start group drag
        setGroupDragStart({ row, value });
        setIsDragging(true);
      } else if (drawMode === 'select' && e.shiftKey) {
        // Shift-click to toggle selection
        const newSel = new Set(selectedPoints);
        if (newSel.has(nearestIndex)) newSel.delete(nearestIndex);
        else newSel.add(nearestIndex);
        setSelectedPoints(newSel);
      } else {
        // Clicked on existing point - start dragging
        setSelectedPoint(nearestIndex);
        setSelectedPoints(new Set([nearestIndex]));
        setIsDragging(true);
      }
      return;
    }

    // Not clicking on a point
    if (drawMode === 'pencil') {
      setIsDrawing(true);
      addPoint(row, value);
    } else if (drawMode === 'select') {
      // Start lasso selection
      setLassoStart({ x, y });
      setLassoEnd({ x, y });
      if (!e.shiftKey) {
        setSelectedPoints(new Set());
        setSelectedPoint(null);
      }
    }
  };

  // Handle mouse move
  const handlePointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const canvas = canvasRef.current;
    if (!canvas) return;

    const rect = canvas.getBoundingClientRect();
    const scaleX = canvas.width / rect.width;
    const scaleY = canvas.height / rect.height;
    const x = (e.clientX - rect.left) * scaleX;
    const y = (e.clientY - rect.top) * scaleY;

    const row = xToRow(x);
    const value = yToValue(y);

    // Group drag in select mode
    if (isDragging && groupDragStart && selectedPoints.size > 0) {
      const dRow = row - groupDragStart.row;
      const dValue = value - groupDragStart.value;
      moveSelectedGroup(dRow, dValue);
      setGroupDragStart({ row, value });
      return;
    }

    // Handle dragging single point (works in any mode)
    if (isDragging && selectedPoint !== null) {
      const newPoints = [...curve.points];
      const clampedRow = snapRow(Math.max(0, Math.min(patternLength, row)));
      const clampedValue = snapValue(value);
      newPoints[selectedPoint] = { ...newPoints[selectedPoint], row: clampedRow, value: clampedValue };

      // Sort and update
      const sortedPoints = newPoints.sort((a, b) => a.row - b.row);

      // Find the new index of our dragged point
      const newIndex = sortedPoints.findIndex(p => p.row === clampedRow && Math.abs(p.value - clampedValue) < 0.001);

      onChange({
        ...curve,
        points: sortedPoints,
      });

      if (newIndex >= 0 && newIndex !== selectedPoint) {
        setSelectedPoint(newIndex);
      }
    } else if (drawMode === 'pencil' && isDrawing) {
      addPoint(row, value);
    } else if (drawMode === 'select' && lassoStart) {
      // Update lasso rectangle
      setLassoEnd({ x, y });
    }
  };

  // Handle mouse up
  const handlePointerUp = () => {
    // Finalize lasso selection
    if (lassoStart && lassoEnd && drawMode === 'select') {
      const minX = Math.min(lassoStart.x, lassoEnd.x);
      const maxX = Math.max(lassoStart.x, lassoEnd.x);
      const minY = Math.min(lassoStart.y, lassoEnd.y);
      const maxY = Math.max(lassoStart.y, lassoEnd.y);

      // Only select if lasso is at least 5px in size (not just a click)
      if (maxX - minX > 5 || maxY - minY > 5) {
        const newSel = new Set(selectedPoints);
        curve.points.forEach((p, i) => {
          const px = rowToX(p.row);
          const py = valueToY(p.value);
          if (px >= minX && px <= maxX && py >= minY && py <= maxY) {
            newSel.add(i);
          }
        });
        setSelectedPoints(newSel);
      }
    }

    setIsDrawing(false);
    setIsDragging(false);
    setLassoStart(null);
    setLassoEnd(null);
    setGroupDragStart(null);
  };

  // Handle right-click to delete point
  const handleContextMenu = (e: React.MouseEvent<HTMLCanvasElement>) => {
    e.preventDefault();
    const canvas = canvasRef.current;
    if (!canvas) return;

    const rect = canvas.getBoundingClientRect();
    const scaleX = canvas.width / rect.width;
    const scaleY = canvas.height / rect.height;
    const x = (e.clientX - rect.left) * scaleX;
    const y = (e.clientY - rect.top) * scaleY;

    // Find nearest point
    const nearestIndex = curve.points.findIndex((p) => {
      const px = rowToX(p.row);
      const py = valueToY(p.value);
      return Math.hypot(px - x, py - y) < 15;
    });

    if (nearestIndex >= 0) {
      const newPoints = curve.points.filter((_, i) => i !== nearestIndex);
      onChange({
        ...curve,
        points: newPoints,
      });
      setSelectedPoint(null);
    }
  };

  // Snap helpers
  const snapRow = (row: number): number => {
    if (!snapEnabled || snapQuantize === 0) return row;
    return Math.round(row / snapQuantize) * snapQuantize;
  };

  const snapValue = (value: number): number => {
    if (valueQuantize === 0) return value;
    return Math.round(value * valueQuantize) / valueQuantize;
  };

  // Add point to curve
  const addPoint = (row: number, value: number) => {
    const snappedRow = snapRow(row);
    const snappedValue = snapValue(value);
    if (snappedRow < 0 || snappedRow > patternLength) return;

    const newPoints = [...curve.points];
    const existingIndex = newPoints.findIndex((p) => p.row === snappedRow);

    if (existingIndex >= 0) {
      newPoints[existingIndex] = { ...newPoints[existingIndex], value: snappedValue };
    } else {
      newPoints.push({ row: snappedRow, value: snappedValue });
    }

    onChange({
      ...curve,
      points: newPoints.sort((a, b) => a.row - b.row),
    });
  };

  // Delete selected points
  const deleteSelectedPoints = useCallback(() => {
    if (selectedPoints.size === 0 && selectedPoint === null) return;
    const toDelete = selectedPoints.size > 0 ? selectedPoints : new Set([selectedPoint!]);
    const newPoints = curve.points.filter((_, i) => !toDelete.has(i));
    onChange({ ...curve, points: newPoints });
    setSelectedPoints(new Set());
    setSelectedPoint(null);
  }, [selectedPoints, selectedPoint, curve, onChange]);

  // Move selected points as a group
  const moveSelectedGroup = useCallback((dRow: number, dValue: number) => {
    if (selectedPoints.size === 0) return;
    const newPoints = curve.points.map((p, i) => {
      if (!selectedPoints.has(i)) return p;
      return {
        ...p,
        row: snapRow(Math.max(0, Math.min(patternLength, p.row + dRow))),
        value: snapValue(Math.max(0, Math.min(1, p.value + dValue))),
      };
    });
    onChange({ ...curve, points: newPoints.sort((a, b) => a.row - b.row) });
  }, [selectedPoints, curve, onChange, patternLength, snapRow, snapValue]);

  // Handle keyboard for delete and selection
  const handleKeyDown = useCallback((e: KeyboardEvent) => {
    if (e.key === 'Delete' || e.key === 'Backspace') {
      deleteSelectedPoints();
    } else if (e.key === 'a' && (e.ctrlKey || e.metaKey)) {
      e.preventDefault();
      setSelectedPoints(new Set(curve.points.map((_, i) => i)));
    } else if (e.key === 'Escape') {
      setSelectedPoints(new Set());
      setSelectedPoint(null);
      setLassoStart(null);
      setLassoEnd(null);
    }
  }, [deleteSelectedPoints, curve.points]);

  useEffect(() => {
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [handleKeyDown]);

  // Apply preset shape
  const applyPreset = (shape: PresetShape) => {
    const newPoints: AutomationPoint[] = [];

    for (let row = 0; row <= patternLength; row += 4) {
      let value = 0;

      switch (shape) {
        case 'rampUp':
          value = row / patternLength;
          break;
        case 'rampDown':
          value = 1 - row / patternLength;
          break;
        case 'triangle':
          value = row < patternLength / 2 ? (row / patternLength) * 2 : 2 - (row / patternLength) * 2;
          break;
        case 'sine':
          value = (Math.sin((row / patternLength) * Math.PI * 2 - Math.PI / 2) + 1) / 2;
          break;
        case 'saw':
          value = (row % (patternLength / 4)) / (patternLength / 4);
          break;
        case 'square':
          value = row < patternLength / 2 ? 1 : 0;
          break;
        case 'random':
          value = Math.random();
          break;
        case 'sine2x':
          value = (Math.sin((row / patternLength) * Math.PI * 4 - Math.PI / 2) + 1) / 2;
          break;
        case 'sine4x':
          value = (Math.sin((row / patternLength) * Math.PI * 8 - Math.PI / 2) + 1) / 2;
          break;
        case 'reverseSaw':
          value = 1 - (row % (patternLength / 4)) / (patternLength / 4);
          break;
        case 'staircase4': {
          const step4 = Math.floor((row / patternLength) * 4);
          value = step4 / 3;
          break;
        }
        case 'staircase8': {
          const step8 = Math.floor((row / patternLength) * 8);
          value = step8 / 7;
          break;
        }
      }

      newPoints.push({ row, value });
    }

    onChange({
      ...curve,
      points: newPoints,
    });
  };

  // Clear all points
  const clearCurve = () => {
    onChange({
      ...curve,
      points: [],
    });
  };

  return (
    <div className="bg-dark-bg p-4">
      <div className="text-accent-primary text-sm font-semibold mb-3">
        {parameter.toUpperCase()}
      </div>

      {/* Toolbar */}
      <div className="flex gap-2 mb-3 flex-wrap">
        <div className="flex gap-1 flex-wrap">
          <button data-ui="button"
            onClick={() => applyPreset('rampUp')}
            className="px-2.5 py-1.5 text-xs font-medium rounded-md bg-dark-bgTertiary text-text-secondary border border-dark-border hover:border-dark-borderLight transition-colors"
          >
            Ramp Up
          </button>
          <button data-ui="button"
            onClick={() => applyPreset('rampDown')}
            className="px-2.5 py-1.5 text-xs font-medium rounded-md bg-dark-bgTertiary text-text-secondary border border-dark-border hover:border-dark-borderLight transition-colors"
          >
            Ramp Down
          </button>
          <button data-ui="button"
            onClick={() => applyPreset('triangle')}
            className="px-2.5 py-1.5 text-xs font-medium rounded-md bg-dark-bgTertiary text-text-secondary border border-dark-border hover:border-dark-borderLight transition-colors"
          >
            Triangle
          </button>
          <button data-ui="button"
            onClick={() => applyPreset('sine')}
            className="px-2.5 py-1.5 text-xs font-medium rounded-md bg-dark-bgTertiary text-text-secondary border border-dark-border hover:border-dark-borderLight transition-colors"
          >
            Sine
          </button>
          <button data-ui="button"
            onClick={() => applyPreset('random')}
            className="px-2.5 py-1.5 text-xs font-medium rounded-md bg-dark-bgTertiary text-text-secondary border border-dark-border hover:border-dark-borderLight transition-colors"
          >
            Random
          </button>
          <button data-ui="button"
            onClick={() => applyPreset('saw')}
            className="px-2.5 py-1.5 text-xs font-medium rounded-md bg-dark-bgTertiary text-text-secondary border border-dark-border hover:border-dark-borderLight transition-colors"
          >
            Saw
          </button>
          <button data-ui="button"
            onClick={() => applyPreset('reverseSaw')}
            className="px-2.5 py-1.5 text-xs font-medium rounded-md bg-dark-bgTertiary text-text-secondary border border-dark-border hover:border-dark-borderLight transition-colors"
          >
            Rev Saw
          </button>
          <button data-ui="button"
            onClick={() => applyPreset('square')}
            className="px-2.5 py-1.5 text-xs font-medium rounded-md bg-dark-bgTertiary text-text-secondary border border-dark-border hover:border-dark-borderLight transition-colors"
          >
            Square
          </button>
          <button data-ui="button"
            onClick={() => applyPreset('sine2x')}
            className="px-2.5 py-1.5 text-xs font-medium rounded-md bg-dark-bgTertiary text-text-secondary border border-dark-border hover:border-dark-borderLight transition-colors"
          >
            Sine 2x
          </button>
          <button data-ui="button"
            onClick={() => applyPreset('sine4x')}
            className="px-2.5 py-1.5 text-xs font-medium rounded-md bg-dark-bgTertiary text-text-secondary border border-dark-border hover:border-dark-borderLight transition-colors"
          >
            Sine 4x
          </button>
          <button data-ui="button"
            onClick={() => applyPreset('staircase4')}
            className="px-2.5 py-1.5 text-xs font-medium rounded-md bg-dark-bgTertiary text-text-secondary border border-dark-border hover:border-dark-borderLight transition-colors"
          >
            Steps 4
          </button>
          <button data-ui="button"
            onClick={() => applyPreset('staircase8')}
            className="px-2.5 py-1.5 text-xs font-medium rounded-md bg-dark-bgTertiary text-text-secondary border border-dark-border hover:border-dark-borderLight transition-colors"
          >
            Steps 8
          </button>
        </div>

        <div className="w-px bg-dark-border mx-1"></div>

        <button data-ui="button"
          onClick={clearCurve}
          className="px-3 py-1.5 text-xs font-medium rounded-md bg-dark-bgTertiary text-accent-error border border-dark-border hover:border-accent-error transition-colors"
        >
          Clear
        </button>

        <div className="w-px bg-dark-border mx-1"></div>

        {/* Draw Mode */}
        <div className="flex gap-1">
          <button data-ui="button"
            onClick={() => setDrawMode('pencil')}
            className={`px-2.5 py-1.5 text-xs font-medium rounded-md border transition-colors ${
              drawMode === 'pencil'
                ? 'bg-accent-primary text-text-inverse border-accent-primary'
                : 'bg-dark-bgTertiary text-text-secondary border-dark-border hover:border-dark-borderLight'
            }`}
          >
            Draw
          </button>
          <button data-ui="button"
            onClick={() => setDrawMode('select')}
            className={`px-2.5 py-1.5 text-xs font-medium rounded-md border transition-colors ${
              drawMode === 'select'
                ? 'bg-accent-primary text-text-inverse border-accent-primary'
                : 'bg-dark-bgTertiary text-text-secondary border-dark-border hover:border-dark-borderLight'
            }`}
          >
            Select
          </button>
        </div>

        <div className="w-px bg-dark-border mx-1"></div>

        {/* Snap Controls */}
        <button data-ui="button"
          onClick={() => setSnapEnabled(!snapEnabled)}
          className={`px-2.5 py-1.5 text-xs font-medium rounded-md border transition-colors ${
            snapEnabled
              ? 'bg-accent-primary text-text-inverse border-accent-primary'
              : 'bg-dark-bgTertiary text-text-secondary border-dark-border hover:border-dark-borderLight'
          }`}
          title="Snap to grid"
        >
          Snap
        </button>
        <CustomSelect
          value={String(valueQuantize)}
          onChange={(v) => setValueQuantize(Number(v))}
          className="px-1.5 py-1 text-xs bg-dark-bgTertiary text-text-secondary border border-dark-border rounded-md"
          title="Value quantization"
          options={[
            { value: '0', label: 'Free' },
            { value: '4', label: '1/4' },
            { value: '8', label: '1/8' },
            { value: '16', label: '1/16' },
          ]}
        />

        {selectedPoints.size > 0 && (
          <>
            <div className="w-px bg-dark-border mx-1"></div>
            <span className="text-text-muted text-xs">{selectedPoints.size} sel</span>
            <button data-ui="button"
              onClick={deleteSelectedPoints}
              className="px-2.5 py-1.5 text-xs font-medium rounded-md bg-dark-bgTertiary text-accent-error border border-dark-border hover:border-accent-error transition-colors"
            >
              Del
            </button>
          </>
        )}
      </div>

      {/* Canvas Container - Full Width */}
      <div ref={containerRef} className="w-full">
        <canvas
          ref={canvasRef}
          width={canvasWidth}
          height={height}
          onPointerDown={handlePointerDown}
          onPointerMove={handlePointerMove}
          onPointerUp={handlePointerUp}
          onPointerCancel={handlePointerUp}
          onContextMenu={handleContextMenu}
          className={`w-full rounded-lg border border-dark-border ${
            isDragging ? 'cursor-grabbing' : 'cursor-crosshair'
          }`}
          style={{ height: height, touchAction: 'none' }}
          tabIndex={0}
        />
      </div>

      {/* Interpolation Mode */}
      <div className="mt-3 flex gap-2 items-center">
        <span className="text-text-muted text-xs">Interpolation:</span>
        <button data-ui="button"
          onClick={() => onChange({ ...curve, interpolation: 'linear' })}
          className={`px-3 py-1.5 text-xs font-medium rounded-md border transition-colors ${
            curve.interpolation === 'linear'
              ? 'bg-accent-primary text-text-inverse border-accent-primary'
              : 'bg-dark-bgTertiary text-text-secondary border-dark-border hover:border-dark-borderLight'
          }`}
        >
          Linear
        </button>
        <button data-ui="button"
          onClick={() => onChange({ ...curve, interpolation: 'exponential' })}
          className={`px-3 py-1.5 text-xs font-medium rounded-md border transition-colors ${
            curve.interpolation === 'exponential'
              ? 'bg-accent-primary text-text-inverse border-accent-primary'
              : 'bg-dark-bgTertiary text-text-secondary border-dark-border hover:border-dark-borderLight'
          }`}
        >
          Exponential
        </button>
      </div>
    </div>
  );
};

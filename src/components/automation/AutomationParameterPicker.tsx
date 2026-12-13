/**
 * AutomationParameterPicker — Per-channel dropdown for adding/removing automation parameters.
 * Renders as a compact button bar above each channel's automation lane area.
 */

import React, { useState, useMemo, useRef } from 'react';
import { createPortal } from 'react-dom';
import { useAutomationStore } from '@stores';
import { useChannelAutomationParams, groupParamsBySection, resolveMasterFxPick } from '@hooks/useChannelAutomationParams';
import { useResponsiveSafe } from '@/contexts/ResponsiveContext';
import { useClickOutside } from '@hooks/useClickOutside';

export type AutomationParameterPickerProps = {
  channelIndex: number;
  patternId?: string;
  /** Tooltip of the "+" button. */
  buttonTitle?: string;
} & (
  /** Floating above a channel's lane area. */
  | { inline?: false; left: number; width: number; top: number }
  /**
   * Just the "+" button, laid out by its parent (the GLOBAL lane header). Its
   * list opens in a portal at the button, so a narrow or clipped header
   * cannot cut it off - the "Mas" menu broke exactly that way (2026-09-28).
   */
  | { inline: true }
);

const NO_PARAMS: string[] = [];

export const AutomationParameterPicker: React.FC<AutomationParameterPickerProps> = (props) => {
  const { channelIndex, patternId } = props;
  const inline = props.inline === true;
  const [anchor, setAnchor] = useState<{ left: number; top: number } | null>(null);
  const { isMobile } = useResponsiveSafe();
  const [isOpen, setIsOpen] = useState(false);
  const dropdownRef = useRef<HTMLDivElement>(null);
  const pillPadding = isMobile ? 'px-2.5 py-1.5' : 'px-1.5 py-0.5';
  const pillText = isMobile ? 'text-[11px]' : 'text-[9px]';
  const dropdownItemPad = isMobile ? 'px-3 py-2.5' : 'px-2 py-1';

  const { params } = useChannelAutomationParams(channelIndex);
  const groups = useMemo(() => groupParamsBySection(params), [params]);

  const addActiveParameter = useAutomationStore(s => s.addActiveParameter);
  const removeActiveParameter = useAutomationStore(s => s.removeActiveParameter);
  const removeCurve = useAutomationStore(s => s.removeCurve);
  const setShowLane = useAutomationStore(s => s.setShowLane);
  const addCurve = useAutomationStore(s => s.addCurve);
  const addPoint = useAutomationStore(s => s.addPoint);
  const getCurvesForPattern = useAutomationStore(s => s.getCurvesForPattern);

  // Subscribed, not read through a getter: the list must re-render when a pick lands.
  const activeParams = useAutomationStore(s => s.channelLanes.get(channelIndex)?.activeParameters) ?? NO_PARAMS;
  // A parameter that already has a curve in this pattern is active too: channelLanes is
  // session state, the curves are the song, so after a reload the marks still match the lane.
  const curves = useAutomationStore(s => s.curves);
  const patternCurves = useMemo(
    () => curves.filter(c => c.patternId === patternId && c.channelIndex === channelIndex),
    [curves, patternId, channelIndex],
  );

  // Close dropdown on outside click
  useClickOutside(dropdownRef, () => setIsOpen(false), { enabled: isOpen });

  if (params.length === 0) return null;

  const width = inline ? 0 : props.width;
  const wrapperStyle: React.CSSProperties = inline
    ? { position: 'relative', display: 'inline-flex' }
    : { position: 'absolute', left: props.left, top: props.top, width: Math.max(props.width, 60), zIndex: 10 };

  return (
    <div style={wrapperStyle}>
      {/* Active parameter pills */}
      <div className="flex gap-0.5 items-center flex-wrap" style={inline ? undefined : { maxWidth: width }}>
        {!inline && activeParams.map((paramKey) => {
          const param = params.find(p => p.key === paramKey);
          if (!param) return null;
          return (
            <button
              key={paramKey}
              onClick={() => removeActiveParameter(channelIndex, paramKey)}
              className={`${pillPadding} ${pillText} font-mono rounded border transition-colors`}
              style={{
                backgroundColor: `${param.color}20`,
                borderColor: param.color,
                color: param.color,
              }}
              title={`${param.name} — click to remove`}
            >
              {param.shortLabel}
              <span className="ml-0.5 opacity-60">×</span>
            </button>
          );
        })}

        {/* Add parameter button */}
        <button data-ui="button"
          onClick={(e) => {
            const r = e.currentTarget.getBoundingClientRect();
            setAnchor({ left: r.left, top: r.bottom + 4 });
            setIsOpen(!isOpen);
          }}
          className={`${pillPadding} ${pillText} font-mono rounded border border-dark-border text-text-muted hover:text-text-secondary hover:border-dark-borderLight transition-colors`}
          title={props.buttonTitle ?? 'Add automation parameter'}
        >
          +
        </button>
      </div>

      {/* Dropdown */}
      {isOpen && portalIfInline(
        <div
          ref={dropdownRef}
          className={`${inline ? 'fixed' : 'absolute top-full left-0 mt-1'} bg-dark-bgSecondary border border-dark-border rounded-md shadow-lg z-50 overflow-y-auto`}
          style={{ maxHeight: 240, minWidth: 140, maxWidth: 200, ...(inline && anchor ? { left: anchor.left, top: anchor.top, zIndex: 10000 } : {}) }}
        >
          {groups.map((group) => (
            <div key={group.label}>
              <div className="px-2 py-1 text-[9px] font-medium uppercase tracking-wider text-text-muted bg-dark-bgTertiary border-b border-dark-border">
                {group.label}
              </div>
              {group.params.map((param) => {
                const curve = patternCurves.find(c => c.parameter === param.key && c.points.length > 0);
                const isActive = activeParams.includes(param.key) || !!curve;
                return (
                  <button
                    key={param.key}
                    onClick={() => {
                      if (isActive) {
                        removeActiveParameter(channelIndex, param.key);
                        // Un-picking a curve that holds only its seed point removes it; drawn
                        // points stay (remove those from the lane's right-click menu).
                        if (curve && curve.points.length <= 1) removeCurve(curve.id);
                      } else {
                        // A master effect not in the chain yet is added here; the curve binds to its id.
                        const key = resolveMasterFxPick(param.key);
                        if (!key) return;
                        addActiveParameter(channelIndex, key);
                        setShowLane(channelIndex, true);
                        // Seed a curve point so the lane is immediately visible.
                        // Without this, the lane renderer filters out empty curves.
                        if (patternId) {
                          const curves = getCurvesForPattern(patternId, channelIndex);
                          const existing = curves.find((c) => c.parameter === key);
                          let curveId = existing?.id;
                          if (!curveId) {
                            curveId = addCurve(patternId, channelIndex, key);
                          }
                          if (curveId && (!existing || existing.points.length === 0)) {
                            addPoint(curveId, 0, 1);
                          }
                        }
                      }
                    }}
                    className={`w-full text-left ${dropdownItemPad} text-xs flex items-center gap-1.5 transition-colors ${
                      isActive
                        ? 'bg-accent-primary/10 text-accent-primary'
                        : 'text-text-secondary hover:bg-dark-bgHover hover:text-text-primary'
                    }`}
                  >
                    <span
                      className="w-2 h-2 rounded-full flex-shrink-0"
                      style={{ backgroundColor: param.color }}
                    />
                    <span className="truncate">{param.name}</span>
                    {isActive && <span className="ml-auto text-[10px] opacity-60">✓</span>}
                  </button>
                );
              })}
            </div>
          ))}
        </div>
      )}
    </div>
  );

  function portalIfInline(node: React.ReactElement): React.ReactNode {
    return inline ? createPortal(node, document.body) : node;
  }
};

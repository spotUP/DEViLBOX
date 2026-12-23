/**
 * AutomationParameterPicker — Per-channel dropdown for adding/removing automation parameters.
 * Renders as a compact button bar above each channel's automation lane area.
 */

import { laneValueText } from '@/lib/automation/laneNames';
import React, { useState, useMemo, useRef } from 'react';
import { createPortal } from 'react-dom';
import { useAutomationStore } from '@stores';
import { useChannelAutomationParams, groupParamsBySection, laneTargetNote, toggleChannelAutomationParam } from '@hooks/useChannelAutomationParams';
import { CHANNEL_HEADER_BUTTON_CLASS } from '@components/tracker/channelHeaderFit';
import { useResponsiveSafe } from '@/contexts/ResponsiveContext';
import { SONG_LANE_PATTERN_ID } from '@typedefs/automation';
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

  const removeActiveParameter = useAutomationStore(s => s.removeActiveParameter);

  // Subscribed, not read through a getter: the list must re-render when a pick lands.
  // They belong to pattern lanes: a song lane is marked by its curve alone.
  const pickedParams = useAutomationStore(s => s.channelLanes.get(channelIndex)?.activeParameters) ?? NO_PARAMS;
  const activeParams = patternId === SONG_LANE_PATTERN_ID ? NO_PARAMS : pickedParams;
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
          className={inline
            ? `${CHANNEL_HEADER_BUTTON_CLASS} ${pillText} font-mono border border-dark-border text-text-muted hover:text-text-secondary hover:border-dark-borderLight`
            : `${pillPadding} ${pillText} font-mono rounded border border-dark-border text-text-muted hover:text-text-secondary hover:border-dark-borderLight transition-colors`}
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
                const note = laneTargetNote(channelIndex, param.key);
                return (
                  <button
                    key={param.key}
                    onClick={() => toggleChannelAutomationParam(channelIndex, patternId, param.key)}
                    disabled={!!note && !isActive}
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
                    <span className={note ? 'min-w-0' : 'truncate'}>
                      {param.name}
                      {note && <span className="block text-[10px] text-text-muted">{note}</span>}
                    </span>
                    {/* A lane held at one value is at most a thin line in the pattern: its value stands here. */}
                    {curve && curve.points.every(p => p.value === curve.points[0].value) && (
                      <span className="ml-auto font-mono text-[10px] opacity-60">{laneValueText(curve.points[0].value, curve.parameter)}</span>
                    )}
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

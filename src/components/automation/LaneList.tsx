/**
 * LaneList - every automation lane that plays now, on the song's own time axis: song lanes on top, the lanes of the
 * shown pattern below, drawn at each place where that pattern plays. The name opens the lane in the curve editor.
 */

import React, { useMemo } from 'react';
import { useAutomationStore, useTrackerStore } from '@stores';
import { useAudioStore } from '@stores/useAudioStore';
import { TabStrip } from '@components/ui/TabStrip';
import { Toggle } from '@components/controls/Toggle';
import { SONG_LANE_PATTERN_ID, interpolateAutomationValue, isBlended, type AutomationCurve } from '@typedefs/automation';
import { LANE_BLENDS, canBlendLane, setLaneBlend } from '@/lib/automation/laneBlend';
import { laneColor } from '@/lib/automation/laneColors';
import { laneLabel } from '@/lib/automation/laneNames';
import { songPositionStarts } from '@/lib/automation/songRows';
import { findMasterFxParamDef, parseMasterFxParam } from '@engine/automation/MasterFxAutomationParams';
import { effectDisplayName } from '@constants/unifiedEffects';
import { getAutomatableParamsForChannel } from '@hooks/useChannelAutomationParams';
import { AutomationParameterPicker } from './AutomationParameterPicker';

const LANE_H = 44;
const PX_PER_ROW = 2.4;
const HEAD = 'shrink-0 sticky left-0 z-10 w-[180px] sm:w-[260px] px-2 bg-dark-bgSecondary border-r border-dark-border';
const twoDigits = (n: number): string => String(n).padStart(2, '0');
const yOf = (value: number): number => 4 + (1 - value) * (LANE_H - 8);

function laneName(curve: AutomationCurve, patternIndex: number): string {
  const fx = parseMasterFxParam(curve.parameter);
  if (fx) {
    const effect = useAudioStore.getState().masterEffects.find((e) => e.id === fx.effectId);
    return effect ? `${effectDisplayName(effect)}: ${findMasterFxParamDef(effect.type, fx.key)?.label ?? fx.key}` : 'Effect Missing';
  }
  const name = curve.channelIndex >= 0
    ? getAutomatableParamsForChannel(curve.channelIndex, patternIndex).find((p) => p.key === curve.parameter)?.name
    : undefined;
  return `${curve.channelIndex < 0 ? 'Global' : `Channel ${curve.channelIndex + 1}`}: ${name ?? laneLabel(curve.parameter)}`;
}

/** SVG path of a lane over `length` rows, starting at x = `left`. */
function lanePath(curve: AutomationCurve, left: number, length: number): string {
  const rows = [0, ...curve.points.map((p) => p.row).filter((r) => r > 0 && r < length), length];
  const parts: string[] = [];
  rows.forEach((row, i) => {
    const y = yOf(interpolateAutomationValue(curve.points, row, curve.interpolation, curve.mode) ?? 0);
    // Steps jump at the point, they do not slope towards it.
    if (i > 0 && curve.mode === 'steps') parts.push(`H${left + row * PX_PER_ROW}`);
    parts.push(`${i === 0 ? 'M' : 'L'}${left + row * PX_PER_ROW} ${y}`);
  });
  return parts.join(' ');
}

interface LaneRowProps {
  curve: AutomationCurve;
  name: string;
  selected: boolean;
  onSelect: (curveId: string) => void;
  /** Rows where the lane plays: the whole song, or each place of its pattern. */
  spans: ReadonlyArray<{ start: number; length: number }>;
  starts: readonly number[];
}

const LaneRow: React.FC<LaneRowProps> = ({ curve, name, selected, onSelect, spans, starts }) => {
  const updateCurve = useAutomationStore((s) => s.updateCurve);
  const width = starts[starts.length - 1] * PX_PER_ROW;
  const blend = curve.blend ?? 'replace';
  return (
    <div className="flex border-b border-dark-border last:border-b-0">
      <div className={`${HEAD} flex flex-col justify-center gap-1`} style={{ height: LANE_H }}>
        <div className="flex items-center gap-1.5 min-w-0">
          <Toggle label={`${name} on`} hideLabel size="sm" value={curve.enabled} onChange={(enabled) => updateCurve(curve.id, { enabled })} />
          <button
            type="button"
            data-ui="button"
            aria-pressed={selected}
            onClick={() => onSelect(curve.id)}
            title={`Edit ${name}`}
            className={`min-w-0 flex-1 text-left text-[11px] truncate ${selected ? 'text-accent-primary' : 'text-text-primary hover:text-accent-primary'}`}
          >
            {name}
          </button>
        </div>
        {isBlended(curve) || canBlendLane(curve) ? (
          <TabStrip
            tabs={LANE_BLENDS}
            active={blend}
            onChange={(next) => setLaneBlend(curve.id, next)}
            ariaLabel="Blend mode"
            dense
            tabHeight={16}
            className="w-full max-w-48 [&_button]:!min-h-[16px] [&_button]:!text-[10px]"
          />
        ) : (
          <span className="text-[10px] text-text-muted truncate" title="This target has no knob value to add to or scale">Replace only</span>
        )}
      </div>
      <svg width={width} height={LANE_H} className="shrink-0" aria-hidden opacity={curve.enabled ? 1 : 0.35}>
        {spans.map((span) => (
          <rect key={`bg-${span.start}`} x={span.start * PX_PER_ROW} width={span.length * PX_PER_ROW} height={LANE_H} fill="var(--color-bg-tertiary)" />
        ))}
        {starts.slice(1).map((row, i) => (
          <line key={i} x1={row * PX_PER_ROW} x2={row * PX_PER_ROW} y1={0} y2={LANE_H} stroke="var(--color-border)" />
        ))}
        {blend !== 'replace' && (
          <line x1={0} x2={width} y1={yOf(blend === 'add' ? 0.5 : 1)} y2={yOf(blend === 'add' ? 0.5 : 1)} stroke="var(--color-border-light)" strokeDasharray="3 3" />
        )}
        {spans.map((span) => (
          <path key={span.start} d={lanePath(curve, span.start * PX_PER_ROW, span.length)} fill="none" stroke={laneColor(curve.parameter)} strokeWidth={1.5} />
        ))}
      </svg>
    </div>
  );
};

const GroupTitle: React.FC<{ children: React.ReactNode }> = ({ children }) => (
  <div className="min-h-5 bg-dark-bgTertiary border-b border-dark-border">
    <div className="sticky left-0 w-fit max-w-full px-2 py-0.5 flex items-center flex-wrap gap-x-3 gap-y-1 text-[10px] text-text-secondary">{children}</div>
  </div>
);

interface LaneListProps {
  /** The channel whose parameters the song lane "+" offers. */
  channelIndex: number;
  selectedCurveId: string | null;
  onSelect: (curveId: string) => void;
}

export const LaneList: React.FC<LaneListProps> = ({ channelIndex, selectedCurveId, onSelect }) => {
  const curves = useAutomationStore((s) => s.curves);
  const patterns = useTrackerStore((s) => s.patterns);
  const order = useTrackerStore((s) => s.patternOrder);
  const currentPatternIndex = useTrackerStore((s) => s.currentPatternIndex);
  const pattern = patterns[currentPatternIndex];

  const starts = useMemo(() => songPositionStarts(order, patterns), [order, patterns]);
  const songSpans = useMemo(() => [{ start: 0, length: starts[starts.length - 1] }], [starts]);
  const patternSpans = useMemo(
    () => order.flatMap((index, i) => (index === currentPatternIndex ? [{ start: starts[i], length: starts[i + 1] - starts[i] }] : [])),
    [order, currentPatternIndex, starts],
  );
  const drawn = curves.filter((c) => c.points.length > 0);
  const songLanes = drawn.filter((c) => c.patternId === SONG_LANE_PATTERN_ID);
  const patternLanes = drawn.filter((c) => c.patternId === pattern?.id);

  const rows = (lanes: AutomationCurve[], spans: LaneRowProps['spans']) => lanes.map((curve) => (
    <LaneRow
      key={curve.id}
      curve={curve}
      name={laneName(curve, currentPatternIndex)}
      selected={curve.id === selectedCurveId}
      onSelect={onSelect}
      spans={spans}
      starts={starts}
    />
  ));

  return (
    <div className="m-3 rounded border border-dark-border bg-dark-bg overflow-auto scroll-list max-h-64 shrink-0">
      <div className="w-fit min-w-full">
        <div className="flex border-b border-dark-border bg-dark-bgSecondary">
          <div className={`${HEAD} h-6 flex items-center text-[11px] text-text-secondary`}>Song position</div>
          {order.map((index, i) => (
            <div
              key={i}
              className="h-6 px-1.5 shrink-0 flex items-center gap-1.5 text-[10px] text-text-secondary border-r border-dark-border last:border-r-0 overflow-hidden whitespace-nowrap"
              style={{ width: (starts[i + 1] - starts[i]) * PX_PER_ROW }}
            >
              <span className="font-mono text-text-primary">{twoDigits(i)}</span>
              <span>Pattern <span className="font-mono">{twoDigits(index)}</span></span>
            </div>
          ))}
        </div>
        <GroupTitle>
          <span>Song lanes: run over the whole song</span>
          <span className="flex items-center gap-1 [@media(pointer:coarse)]:[&_button]:min-w-[44px]">
            Channel {channelIndex + 1}
            <AutomationParameterPicker inline channelIndex={channelIndex} patternId={SONG_LANE_PATTERN_ID} buttonTitle={`Add a song lane for channel ${channelIndex + 1}`} />
          </span>
          <span className="flex items-center gap-1 [@media(pointer:coarse)]:[&_button]:min-w-[44px]">
            Global
            <AutomationParameterPicker inline channelIndex={-1} patternId={SONG_LANE_PATTERN_ID} buttonTitle="Add a global song lane" />
          </span>
        </GroupTitle>
        {rows(songLanes, songSpans)}
        <GroupTitle>Pattern lanes: belong to pattern {twoDigits(currentPatternIndex)}, repeat wherever it plays</GroupTitle>
        {rows(patternLanes, patternSpans)}
      </div>
    </div>
  );
};

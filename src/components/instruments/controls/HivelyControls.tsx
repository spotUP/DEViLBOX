/**
 * HivelyControls.tsx - HivelyTracker / AHX instrument editor
 *
 * One screen laid out like the AHX instrument editor: the parameter list on the left, the
 * performance settings and legends in the middle, the performance editor table on the right.
 * Serves both AHX and HivelyTracker instruments.
 */

import { Button } from '@components/ui/Button';
import React, { useState, useRef, useEffect, useCallback, useMemo } from 'react';
import type { HivelyConfig, HivelyPerfEntryConfig } from '@/types/instrument';
import { Knob } from '@components/controls/Knob';
import { useInstrumentColors } from '@/hooks/useInstrumentColors';
import { EnvelopeVisualization, ParamSection, PARAM_LABEL } from '@components/instruments/shared';
import { Toggle } from '@components/controls/Toggle';
import { PatternEditorCanvas } from '@/components/tracker/PatternEditorCanvas';
import { useThemeStore } from '@stores';
import { formatGridWidth } from '@/components/tracker/formatChannelLayout';
import { gridRowUnits, DEFAULT_GRID_ROW_UNITS } from '@stores/formatTheme';
import {
  HIVELY_PERFLIST_COLUMNS,
  hivelyPerfListToFormatChannel,
  makePerfListCellChange,
} from '@/components/hively/hivelyAdapter';

interface HivelyControlsProps {
  config: HivelyConfig;
  instrumentId: number;
  onChange: (updates: Partial<HivelyConfig>) => void;
}

/** Channel header plus column label row of the format grid, in px. */
const PERF_HEADER_PX = 50;

/** Panel width that fits every column label at scale 1: the grid's own width plus the panel's padding and border. */
const PERF_LIST_PANEL_PX = formatGridWidth(HIVELY_PERFLIST_COLUMNS) + 24;

const WAVE_LENGTH_LABELS = ['4', '8', '16', '32', '64', '128'];

// Legends of the AHX performance editor, in the original's wording.
const PL_WAVEFORMS: ReadonlyArray<readonly [string, string]> = [
  ['0', 'Hold Wave'], ['1', 'Triangle'], ['2', 'Sawtooth'], ['3', 'Square'], ['4', 'White Noise'], ['*', 'Fixed'],
];
const PL_COMMANDS: ReadonlyArray<readonly [string, string]> = [
  ['0', 'Init Filter'], ['1', 'Slide Up'], ['2', 'Slide Down'], ['3', 'Init Square'],
  ['4', 'Toggle Modulation'], ['5', 'Jump Step'], ['6', 'Raw Triangle'], ['7', 'Raw Sawtooth'],
  ['8', 'Raw Square'], ['9', 'Raw Noise'], ['C', 'Volume'], ['F', 'Speed'],
];

const Legend: React.FC<{ rows: ReadonlyArray<readonly [string, string]> }> = ({ rows }) => (
  <div className="flex flex-col text-[10px] font-mono text-text-secondary">
    {rows.map(([code, name]) => (
      <span key={code}><span className="text-accent-primary">{code}</span> {name}</span>
    ))}
  </div>
);

const fmt = (v: number) => Math.round(v).toString();

export const HivelyControls: React.FC<HivelyControlsProps> = ({
  config,
  onChange,
}) => {
  const perfRowPx = useThemeStore(s => gridRowUnits(s.getCurrentTheme().layers?.font) ?? DEFAULT_GRID_ROW_UNITS);
  const [perfCursorY, setPerfCursorY] = useState(0);

  const configRef = useRef(config);
  useEffect(() => { configRef.current = config; }, [config]);

  const { knob: knobColor } = useInstrumentColors('#44ff88', { knob: '#66ddaa', dim: '#1a3328' });
  // Update helpers using refs to avoid stale state
  const updateParam = useCallback(<K extends keyof HivelyConfig>(key: K, value: HivelyConfig[K]) => {
    onChange({ [key]: value } as Partial<HivelyConfig>);
  }, [onChange]);

  const updateEnvelope = useCallback((updates: Partial<HivelyConfig['envelope']>) => {
    onChange({ envelope: { ...configRef.current.envelope, ...updates } });
  }, [onChange]);

  const updatePerfList = useCallback((updates: Partial<HivelyConfig['performanceList']>) => {
    onChange({ performanceList: { ...configRef.current.performanceList, ...updates } });
  }, [onChange]);

  // Performance list row operations
  const insertPerfRow = useCallback((atIndex: number) => {
    const entries = [...configRef.current.performanceList.entries];
    if (entries.length >= 255) return;
    const blank: HivelyPerfEntryConfig = { note: 0, waveform: 0, fixed: false, fx: [0, 0], fxParam: [0, 0] };
    entries.splice(atIndex, 0, blank);
    onChange({ performanceList: { ...configRef.current.performanceList, entries } });
  }, [onChange]);

  const deletePerfRow = useCallback((atIndex: number) => {
    const entries = [...configRef.current.performanceList.entries];
    if (entries.length <= 1) return;
    entries.splice(atIndex, 1);
    onChange({ performanceList: { ...configRef.current.performanceList, entries } });
    if (perfCursorY >= entries.length) setPerfCursorY(entries.length - 1);
  }, [onChange, perfCursorY]);

  // Enter toggles the Fixed flag of the step at the cursor (HivelyTracker keyref: "In instrument editor: Toggle fixed").
  const perfListKey = useCallback((e: KeyboardEvent, cursor: { rowIndex: number }, dryRun?: boolean) => {
    if (e.key !== 'Enter' || e.shiftKey || e.ctrlKey || e.altKey || e.metaKey) return false;
    const entries = [...configRef.current.performanceList.entries];
    const entry = entries[cursor.rowIndex];
    if (!entry) return false;
    if (dryRun) return true;
    entries[cursor.rowIndex] = { ...entry, fixed: !entry.fixed };
    updatePerfList({ entries });
    return true;
  }, [updatePerfList]);

  const perfListChannels = useMemo(
    () => hivelyPerfListToFormatChannel(config),
    [config]
  );
  const perfListCellChange = useMemo(
    () => makePerfListCellChange(config, onChange),
    [config, onChange]
  );

  const env = config.envelope;
  const knobRow = 'flex flex-wrap items-start gap-x-1 gap-y-2';

  // Arrangement of the AHX instrument editor: parameter list on the left (volume and wave
  // length, envelope, vibrato, square and filter modulation), the performance settings and the
  // waveform and command legends in the middle, the performance editor table on the right.
  return (
    <div data-ui="hively-editor" className="flex gap-2 p-2 min-h-[360px] overflow-x-auto" style={{ height: 'calc(var(--app-vh) - 280px)' }}>
      <div className="grid grid-cols-2 content-start gap-2 w-[548px] min-w-[280px] shrink overflow-y-auto">
        <ParamSection className="col-span-2">
          <div className={knobRow}>
            <Knob value={config.volume} min={0} max={64} step={1}
              onChange={(v) => updateParam('volume', Math.round(v))}
              label="Volume" color={knobColor} size="sm" formatValue={fmt} />
            <div className="flex flex-col gap-1">
              <span className={PARAM_LABEL}>Wave Length</span>
              <div className="flex gap-1">
                {WAVE_LENGTH_LABELS.map((label, i) => (
                  <Button variant="compact" aria-pressed={config.waveLength === i} key={i}
                    onClick={() => updateParam('waveLength', i)}
                    className={`px-2 text-xs font-mono ${config.waveLength === i ? 'bg-accent-primary text-text-inverse border-accent-primary' : ''}`}>
                    {label}
                  </Button>
                ))}
              </div>
            </div>
          </div>
        </ParamSection>

        <ParamSection title="Envelope" className="col-span-2">
          <div className={knobRow}>
            <Knob value={env.aFrames} min={1} max={255} step={1}
              onChange={(v) => updateEnvelope({ aFrames: Math.round(v) })}
              label="Attack" color={knobColor} size="sm" formatValue={fmt} />
            <Knob value={env.aVolume} min={0} max={64} step={1}
              onChange={(v) => updateEnvelope({ aVolume: Math.round(v) })}
              label="Volume" color={knobColor} size="sm" formatValue={fmt} />
            <Knob value={env.dFrames} min={1} max={255} step={1}
              onChange={(v) => updateEnvelope({ dFrames: Math.round(v) })}
              label="Decay" color={knobColor} size="sm" formatValue={fmt} />
            <Knob value={env.dVolume} min={0} max={64} step={1}
              onChange={(v) => updateEnvelope({ dVolume: Math.round(v) })}
              label="Volume" color={knobColor} size="sm" formatValue={fmt} />
            <Knob value={env.sFrames} min={1} max={255} step={1}
              onChange={(v) => updateEnvelope({ sFrames: Math.round(v) })}
              label="Sustain" color={knobColor} size="sm" formatValue={fmt} />
            <Knob value={env.rFrames} min={1} max={255} step={1}
              onChange={(v) => updateEnvelope({ rFrames: Math.round(v) })}
              label="Release" color={knobColor} size="sm" formatValue={fmt} />
            <Knob value={env.rVolume} min={0} max={64} step={1}
              onChange={(v) => updateEnvelope({ rVolume: Math.round(v) })}
              label="Volume" color={knobColor} size="sm" formatValue={fmt} />
          </div>
          <EnvelopeVisualization
            mode="steps"
            attackVol={env.aVolume}
            attackSpeed={env.aFrames}
            decayVol={env.dVolume}
            decaySpeed={env.dFrames}
            sustainVol={env.dVolume}
            sustainLen={env.sFrames}
            releaseVol={env.rVolume}
            releaseSpeed={env.rFrames}
            maxVol={64}
            color={knobColor}
            width={320}
            height={48}
          />
        </ParamSection>

        <ParamSection title="Vibrato">
          <div className={knobRow}>
            <Knob value={config.vibratoDelay} min={0} max={255} step={1}
              onChange={(v) => updateParam('vibratoDelay', Math.round(v))}
              label="Delay" color={knobColor} size="sm" formatValue={fmt} />
            <Knob paramKey="hively.vibratoDepth" value={config.vibratoDepth} min={0} max={15} step={1}
              onChange={(v) => updateParam('vibratoDepth', Math.round(v))}
              label="Depth" color={knobColor} size="sm" formatValue={fmt} />
            <Knob paramKey="hively.vibratoSpeed" value={config.vibratoSpeed} min={0} max={63} step={1}
              onChange={(v) => updateParam('vibratoSpeed', Math.round(v))}
              label="Speed" color={knobColor} size="sm" formatValue={fmt} />
          </div>
        </ParamSection>

        <ParamSection title="Square Modulation">
          <div className={knobRow}>
            <Knob value={config.squareLowerLimit} min={0} max={255} step={1}
              onChange={(v) => updateParam('squareLowerLimit', Math.round(v))}
              label="Lower Limit" color={knobColor} size="sm" formatValue={fmt} />
            <Knob value={config.squareUpperLimit} min={0} max={255} step={1}
              onChange={(v) => updateParam('squareUpperLimit', Math.round(v))}
              label="Upper Limit" color={knobColor} size="sm" formatValue={fmt} />
            <Knob paramKey="hively.squareSpeed" value={config.squareSpeed} min={0} max={63} step={1}
              onChange={(v) => updateParam('squareSpeed', Math.round(v))}
              label="Speed" color={knobColor} size="sm" formatValue={fmt} />
          </div>
        </ParamSection>

        <ParamSection title="Filter Modulation">
          <div className={knobRow}>
            <Knob value={config.filterLowerLimit} min={0} max={127} step={1}
              onChange={(v) => updateParam('filterLowerLimit', Math.round(v))}
              label="Lower Limit" color={knobColor} size="sm" formatValue={fmt} />
            <Knob paramKey="hively.filterUpper" value={config.filterUpperLimit} min={0} max={63} step={1}
              onChange={(v) => updateParam('filterUpperLimit', Math.round(v))}
              label="Upper Limit" color={knobColor} size="sm" formatValue={fmt} />
            <Knob paramKey="hively.filterSpeed" value={config.filterSpeed} min={0} max={63} step={1}
              onChange={(v) => updateParam('filterSpeed', Math.round(v))}
              label="Speed" color={knobColor} size="sm" formatValue={fmt} />
          </div>
        </ParamSection>
      </div>

      <div className="flex flex-col gap-2 w-[150px] shrink-0 overflow-y-auto">
        <ParamSection>
          <div className={knobRow}>
            <Knob value={config.performanceList.speed} min={0} max={255} step={1}
              onChange={(v) => updatePerfList({ speed: Math.round(v) })}
              label="Speed" color={knobColor} size="sm" formatValue={fmt} />
            <Knob value={config.hardCutReleaseFrames} min={0} max={7} step={1}
              onChange={(v) => updateParam('hardCutReleaseFrames', Math.round(v))}
              label="Hard Cut" color={knobColor} size="sm" formatValue={fmt}
              disabled={!config.hardCutRelease} />
          </div>
          <span className={PARAM_LABEL}>Length {config.performanceList.entries.length}</span>
          <div className="flex items-center gap-2">
            <Toggle label="Release Cut" hideLabel size="sm" value={!!config.hardCutRelease}
              onChange={(v) => updateParam('hardCutRelease', v)} />
            <span className={PARAM_LABEL}>Release Cut</span>
          </div>
        </ParamSection>
        <ParamSection title="Waveforms"><Legend rows={PL_WAVEFORMS} /></ParamSection>
        <ParamSection title="Commands"><Legend rows={PL_COMMANDS} /></ParamSection>
      </div>

      <ParamSection
        title="Performance Editor"
        className="flex-1 self-start max-h-full min-h-0"
        style={{ minWidth: PERF_LIST_PANEL_PX }}
        actions={<>
          <Button variant="compact" onClick={() => insertPerfRow(perfCursorY)} title="Insert row (Shift+Enter)">
            Insert Row
          </Button>
          <Button variant="compact" onClick={() => deletePerfRow(perfCursorY)} title="Delete row (Shift+Backspace)">
            Delete Row
          </Button>
        </>}
      >
        {/* The grid centres the cursor row, so 2n-1 rows keep all n steps in view wherever the cursor is.
            Capped by the editor height (max-h-full on the section); the grid scrolls past that. */}
        <div className="min-h-0" style={{ height: PERF_HEADER_PX + (2 * Math.max(1, config.performanceList.entries.length) - 1) * perfRowPx }}>
          <PatternEditorCanvas
            formatColumns={HIVELY_PERFLIST_COLUMNS}
            formatChannels={perfListChannels}
            formatCurrentRow={0}
            formatIsPlaying={false}
            onFormatCellChange={perfListCellChange}
            onFormatKey={perfListKey}
            hideVUMeters={true}
          />
        </div>
      </ParamSection>
    </div>
  );
};

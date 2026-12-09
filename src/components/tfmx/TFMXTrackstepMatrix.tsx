/**
 * TFMXTrackstepMatrix — Trackstep matrix editor for TFMX modules.
 * Uses the shared SongOrderMatrix for rendering.
 *
 * Displays the TFMX trackstep table: which patterns are assigned to which
 * voices per song step, with EFFE control commands shown as special rows.
 */

import React, { useMemo, useCallback } from 'react';
import { SongOrderMatrix, MATRIX_COLLAPSED_HEIGHT } from '@/components/shared/SongOrderMatrix';
import type { ColumnDef, FormatChannel, OnCellChange } from '@/components/shared/format-editor-types';
import { useFormatStore } from '@stores';
import type { TFMXNativeData } from '@/types/tfmxNative';
import { tfmxTrackstepCellEdit, tfmxTrackstepCellText, tfmxPatternHighlightRows, effeCommandToString } from './tfmxAdapter';
import { headerChars } from '@/lib/tracker/caretGeometry';

export const TFMX_MATRIX_HEIGHT = 200;
export const TFMX_MATRIX_COLLAPSED_HEIGHT = MATRIX_COLLAPSED_HEIGHT;

// Cells that are not a plain pattern + transpose carry SPECIAL + row index; the formatter
// takes their text from tfmxTrackstepCellText.
const SPECIAL = 0x1000;
const HIGHLIGHT = 'var(--color-accent-highlight)';
const MUTED = 'var(--color-text-muted)';
const STRIP_HEIGHT = 16;

function hex2(v: number): string {
  return v.toString(16).toUpperCase().padStart(2, '0');
}

interface TFMXTrackstepMatrixProps {
  width: number;
  height: number;
  native: TFMXNativeData;
  activeStep: number;
  /** The song is playing: the matrix follows activeStep, one step per trackstep played. */
  isPlaying: boolean;
  selectedPattern: number;
  onSelectPattern: (patIdx: number) => void;
  onStepChange?: (stepIdx: number) => void;
  collapsed?: boolean;
  onToggleCollapse?: () => void;
}

export const TFMXTrackstepMatrix: React.FC<TFMXTrackstepMatrixProps> = ({
  width, height, native, activeStep, isPlaying, selectedPattern,
  onSelectPattern, onStepChange: _onStepChange, collapsed, onToggleCollapse,
}) => {
  const steps = native.tracksteps;
  const numVoices = native.numVoices;
  const setTrackstepVoice = useFormatStore(s => s.setTFMXTrackstepVoice);

  const formatColumns = useMemo<ColumnDef[]>(() => [{
    key: 'pat', label: 'Pattern', headerChars: headerChars('Pattern'), charWidth: 2, type: 'hex' as const, hexDigits: 2,
    color: HIGHLIGHT, emptyColor: MUTED, emptyValue: undefined, formatter: (v: number) => hex2(v & 0xFF),
  }, {
    key: 'trans', label: 'Transpose', headerChars: headerChars('Transpose'), charWidth: 3, type: 'hex' as const, hexDigits: 2,
    color: HIGHLIGHT, emptyColor: MUTED, emptyValue: undefined, formatter: (v: number) => hex2(v & 0xFF),
  }], []);

  const formatChannels = useMemo<FormatChannel[]>(() => {
    const channels: FormatChannel[] = [];
    for (let v = 0; v < numVoices; v++) {
      const texts = steps.map(step => tfmxTrackstepCellText(step, v));
      const rows = steps.map((step, row) => {
        const voice = step.voices[v];
        if (step.isEFFE || !voice || voice.patternNum < 0) return { pat: SPECIAL + row, trans: SPECIAL + row };
        return { pat: voice.patternNum, trans: (voice.transpose < 0 ? 0x100 : 0) | Math.abs(voice.transpose) };
      });
      const patFormatter = (val: number) => val >= SPECIAL ? texts[val - SPECIAL]?.pat ?? '--' : hex2(val);
      const transFormatter = (val: number) =>
        val >= SPECIAL ? texts[val - SPECIAL]?.trans ?? '...' : `${(val & 0x100) ? '-' : '+'}${hex2(val & 0xFF)}`;

      channels.push({
        label: `TRACK${v + 1}`,
        patternLength: steps.length,
        rows,
        highlightRows: tfmxPatternHighlightRows(steps, v, selectedPattern),
        columns: [
          { key: 'pat', label: 'Pattern', headerChars: headerChars('Pattern'), charWidth: 2, type: 'hex' as const, hexDigits: 2, color: HIGHLIGHT, emptyColor: MUTED, emptyValue: undefined, formatter: patFormatter },
          { key: 'trans', label: 'Transpose', headerChars: headerChars('Transpose'), charWidth: 3, type: 'hex' as const, hexDigits: 2, color: HIGHLIGHT, emptyColor: MUTED, emptyValue: undefined, formatter: transFormatter },
        ],
      });
    }
    return channels;
  }, [steps, numVoices, selectedPattern]);

  // Full-word line under the matrix: the cell codes, then every EFFE command with its parameters.
  const commandLine = useMemo(() => {
    const cmds = steps.filter(s => s.isEFFE).map(s =>
      `Step ${s.stepIndex.toString(16).toUpperCase().padStart(4, '0')}: ${effeCommandToString(s.effeCommand ?? 0, s.effeParam ?? 0, s.effeParam2 ?? 0, true)}`);
    return ['CO continue, CL clear voice, -- empty, LP loop to step', ...cmds].join('   ');
  }, [steps]);

  const handleCellChange = useCallback<OnCellChange>((channelIdx, rowIdx, columnKey, value) => {
    const step = steps[rowIdx];
    if (!step) return;
    const edit = tfmxTrackstepCellEdit(step, channelIdx, columnKey, value);
    if (!edit) return;
    setTrackstepVoice(step.stepIndex, channelIdx, edit.patNum, edit.transpose);
    if (columnKey === 'pat') onSelectPattern(edit.patNum);
  }, [steps, setTrackstepVoice, onSelectPattern]);

  const showStrip = !collapsed && height > STRIP_HEIGHT * 3;
  return (
    <div style={{ width, display: 'flex', flexDirection: 'column' }}>
      <SongOrderMatrix
        label="TRACKSTEPS"
        width={width}
        height={showStrip ? height - STRIP_HEIGHT : height}
        formatColumns={formatColumns}
        formatChannels={formatChannels}
        currentRow={activeStep}
        isPlaying={isPlaying}
        onCellChange={handleCellChange}
        collapsed={collapsed}
        onToggleCollapse={onToggleCollapse}
      />
      {showStrip && (
        <div className="px-2 text-[10px] font-mono text-text-muted bg-dark-bgSecondary border-t border-dark-border whitespace-nowrap overflow-x-auto"
          style={{ height: STRIP_HEIGHT, lineHeight: `${STRIP_HEIGHT}px` }} title={commandLine}>
          {commandLine}
        </div>
      )}
    </div>
  );
};

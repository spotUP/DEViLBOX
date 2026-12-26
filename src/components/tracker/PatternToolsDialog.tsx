/**
 * PatternToolsDialog - the four MilkyTracker-style pattern tools (stores/tracker/patternTools.ts):
 * filtered transpose, split channel, effect operands, relocate effects. One dialog, one tool per open.
 */

import React, { useState } from 'react';
import { AmountDialog, type AmountField } from './AmountDialog';
import { CustomSelect } from '@components/common/CustomSelect';
import { Toggle } from '@components/controls/Toggle';
import { useTrackerStore } from '@stores/useTrackerStore';
import { useCursorStore } from '@stores/useCursorStore';
import { useFormatStore } from '@stores/useFormatStore';
import { useSongCapabilities } from '@hooks/useSongCapabilities';
import { usesRawVolumeColumn } from '@/lib/tracker/volumeColumn';
import { xmNoteToString } from '@/lib/xmConversions';
import { PATTERN_TOOL_NAME, patternToolRefusal, type PatternTool, type PatternToolScope } from '@stores/tracker/patternTools';

export interface PatternToolsDialogProps {
  kind: PatternTool['kind'];
  onClose: () => void;
}

const SCOPE_OPTIONS = [
  { value: 'block', label: 'Selection' },
  { value: 'track', label: 'Channel' },
  { value: 'pattern', label: 'Pattern' },
  { value: 'song', label: 'Song' },
];
const NOTE_OPTIONS = Array.from({ length: 96 }, (_, i) => ({ value: String(i + 1), label: xmNoteToString(i + 1) }));
const OPERAND_OPTIONS = [
  { value: 'zero', label: 'Zero Repeated Operands' },
  { value: 'fill', label: 'Fill Empty Operands' },
];
const RELOCATE_OPTIONS = [
  { value: 'toVolume', label: 'Effect Column to Volume Column' },
  { value: 'toEffect', label: 'Volume Column to Effect Column' },
];

const HINT: Record<PatternTool['kind'], string> = {
  transpose: 'Only notes of the chosen instruments and inside the note range move. A note that would leave C-0 to B-7 stays where it is.',
  split: 'Each new note of the channel under the cursor goes to the next channel in turn. The channels to the right must be empty.',
  operands: 'Zero: an operand that repeats the one before it becomes 00 and the effect reads its memory. Fill: a 00 operand gets the remembered value. Effect column 1, each pattern read from its first row.',
  relocate: 'Moves an effect only when the other column is free and plays it exactly the same.',
};

const Row: React.FC<{ label: string; children: React.ReactNode }> = ({ label, children }) => (
  <div>
    <div className="block text-[10px] text-text-muted mb-1">{label}</div>
    {children}
  </div>
);

export const PatternToolsDialog: React.FC<PatternToolsDialogProps> = ({ kind, onClose }) => {
  const caps = useSongCapabilities();
  const channelsRight = useTrackerStore((s) => (s.patterns[s.currentPatternIndex]?.channels.length ?? 1) - useCursorStore.getState().cursor.channelIndex);
  const [scope, setScope] = useState<PatternToolScope>(() => (useCursorStore.getState().selection ? 'block' : 'pattern'));
  const [semitones, setSemitones] = useState(1);
  const [instrumentFirst, setInstrumentFirst] = useState(0);
  const [instrumentLast, setInstrumentLast] = useState(255);
  const [noteFirst, setNoteFirst] = useState(1);
  const [noteLast, setNoteLast] = useState(96);
  const [channels, setChannels] = useState(2);
  const [noteOff, setNoteOff] = useState(false);
  const [mode, setMode] = useState<'zero' | 'fill'>('zero');
  const [direction, setDirection] = useState<'toVolume' | 'toEffect'>('toVolume');

  const refusal = patternToolRefusal(kind, caps.formatId, usesRawVolumeColumn(useFormatStore.getState().editorMode))
    ?? (kind === 'split' && channelsRight < 2 ? 'There is no channel to the right of this one.' : null);

  const fields: AmountField[] =
    kind === 'transpose' ? [
      { label: 'Semitones', value: semitones, min: -95, max: 95, onChange: setSemitones },
      { label: 'First Instrument', value: instrumentFirst, min: 0, max: 255, onChange: setInstrumentFirst },
      { label: 'Last Instrument', value: instrumentLast, min: 0, max: 255, onChange: setInstrumentLast },
    ]
    : kind === 'split' ? [{ label: 'Channels to Use', value: channels, min: 2, max: Math.max(2, channelsRight), onChange: setChannels }]
    : [];

  const confirm = () => {
    if (refusal) return;
    const tool: PatternTool =
      kind === 'transpose' ? {
        kind, scope, semitones: Math.round(semitones),
        filter: {
          instrumentFirst: Math.min(instrumentFirst, instrumentLast), instrumentLast: Math.max(instrumentFirst, instrumentLast),
          noteFirst: Math.min(noteFirst, noteLast), noteLast: Math.max(noteFirst, noteLast),
        },
      }
      : kind === 'split' ? { kind, channels: Math.round(channels), noteOff }
      : kind === 'operands' ? { kind, scope, mode }
      : { kind, scope, direction };
    useTrackerStore.getState().applyPatternTool(tool);
    onClose();
  };

  return (
    <AmountDialog
      title={PATTERN_TOOL_NAME[kind]}
      scope={kind === 'split' ? 'track' : scope}
      fields={fields}
      hint={HINT[kind]}
      warning={refusal ?? undefined}
      onConfirm={confirm}
      onCancel={onClose}
    >
      {kind !== 'split' && (
        <Row label="Apply to">
          <CustomSelect value={scope} onChange={(v) => setScope(v as PatternToolScope)} options={SCOPE_OPTIONS} />
        </Row>
      )}
      {kind === 'transpose' && (
        <>
          <Row label="Lowest Note">
            <CustomSelect value={String(noteFirst)} onChange={(v) => setNoteFirst(Number(v))} options={NOTE_OPTIONS} />
          </Row>
          <Row label="Highest Note">
            <CustomSelect value={String(noteLast)} onChange={(v) => setNoteLast(Number(v))} options={NOTE_OPTIONS} />
          </Row>
        </>
      )}
      {kind === 'split' && <Toggle label="Note Off Where the Next Note Starts" value={noteOff} onChange={setNoteOff} size="sm" />}
      {kind === 'operands' && (
        <Row label="Action">
          <CustomSelect value={mode} onChange={(v) => setMode(v as 'zero' | 'fill')} options={OPERAND_OPTIONS} />
        </Row>
      )}
      {kind === 'relocate' && (
        <Row label="Direction">
          <CustomSelect value={direction} onChange={(v) => setDirection(v as 'toVolume' | 'toEffect')} options={RELOCATE_OPTIONS} />
        </Row>
      )}
    </AmountDialog>
  );
};

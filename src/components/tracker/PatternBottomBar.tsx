/**
 * PatternBottomBar — Renoise-style control bar at the bottom of the pattern editor.
 * Consolidates all editing-related controls close to where the user works:
 * edit step, octave, column visibility, paste mode/mask.
 */

import { isMixColumn, mixColumnsRefusal } from '@/lib/tracker/mixColumns';
import { notify } from '@stores/useNotificationStore';
import { useFormatStore } from '@stores/useFormatStore';
import React from 'react';
import { useEditorStore, MASK_NOTE, MASK_INSTRUMENT, MASK_VOLUME, MASK_EFFECT, MASK_EFFECT2 } from '@stores/useEditorStore';
import { ChevronUp, ChevronDown } from 'lucide-react';
import { DropdownButton, type MenuItemType } from '@components/common/ContextMenu';
import type { ColumnVisibility } from '@typedefs/tracker';
import { useUIStore } from '@stores/useUIStore';
import { useSettingsStore } from '@stores/useSettingsStore';
import { PatternZoomControl } from './PatternZoomControl';
import { useSongCapabilities } from '@hooks/useSongCapabilities';
import { formatColumnVisibility } from '@lib/formats/songCapabilities';
import { TYPING_OCTAVE_HIGHEST, TYPING_OCTAVE_LOWEST } from '@/lib/tracker/noteValue';
import { Button } from '../ui/Button';
import { useHoldRepeat } from '@hooks/useHoldRepeat';

const COLUMN_TOGGLES: { key: keyof ColumnVisibility; label: string; title: string }[] = [
  { key: 'note', label: 'Not', title: 'Note column' },
  { key: 'instrument', label: 'Ins', title: 'Instrument column' },
  { key: 'volume', label: 'Vol', title: 'Volume column' },
  { key: 'effect', label: 'Fx1', title: 'Effect column' },
  { key: 'effect2', label: 'Fx2', title: 'Effect 2 column' },
  { key: 'probability', label: 'Prb', title: 'Probability column' },
  { key: 'mixPan', label: 'Pan', title: 'Pan column (00 left, 80 centre, FF right)' },
  { key: 'sendA', label: 'SdA', title: 'Send A column (send bus 1)' },
  { key: 'sendB', label: 'SdB', title: 'Send B column (send bus 2)' },
];

export const PatternBottomBar: React.FC = () => {
  const editStep = useEditorStore(s => s.editStep);
  const setEditStep = useEditorStore(s => s.setEditStep);
  const columnVisibility = useEditorStore(s => s.columnVisibility);
  const setColumnVisibility = useEditorStore(s => s.setColumnVisibility);
  // Columns the song's format has no place for get no toggle.
  const formatColumns: Partial<ColumnVisibility> = formatColumnVisibility({ volume: true, effect2: true, pan: true }, useSongCapabilities());
  const octave = useEditorStore(s => s.currentOctave);
  const setOctave = useEditorStore(s => s.setCurrentOctave);
  // Store reads, not render values, so a held button never steps from a stale number. Right button: edit step by 4.
  const holdStep = useHoldRepeat((dir, big) => {
    const cur = useEditorStore.getState().editStep;
    setEditStep(Math.max(0, Math.min(16, cur + dir * (big ? 4 : 1))));
  });
  const holdOctave = useHoldRepeat((dir) => {
    const cur = useEditorStore.getState().currentOctave;
    setOctave(Math.max(TYPING_OCTAVE_LOWEST, Math.min(TYPING_OCTAVE_HIGHEST, cur + dir)));
  });
  const recordMode = useEditorStore(s => s.recordMode);
  const pasteMode = useEditorStore(s => s.pasteMode);
  const setPasteMode = useEditorStore(s => s.setPasteMode);
  const pasteMask = useEditorStore(s => s.pasteMask);
  const toggleMaskBit = useEditorStore(s => s.toggleMaskBit);
  // The scale in use: the fit result while fit is on, else the zoom (published by the pattern canvas).
  const trackerScale = useUIStore(s => s.trackerScale);
  const setTrackerZoom = useUIStore(s => s.setTrackerZoom);
  const fit = useSettingsStore(s => s.fitAllChannelsTracker);
  const setFit = useSettingsStore(s => s.setFitAllChannelsTracker);

  return (
    <div data-pattern-footer className="flex-shrink-0 flex flex-wrap xl:flex-nowrap items-center gap-x-3 gap-y-1 px-2 min-h-[26px] bg-ft2-bg border-t border-dark-border select-none">
      {/* Edit Step */}
      <div className="flex items-center gap-1" title="Edit step — rows to advance after entering a note">
        <span className="text-[9px] font-mono text-ft2-textDim uppercase">Step</span>
        <div className="flex items-center gap-1">
          <Button variant="ghost" size="sm"
            {...holdStep(-1)}
            disabled={editStep <= 0}
            className="text-ft2-textDim hover:text-text-primary disabled:opacity-30 transition-colors"
          >
            <ChevronDown size={10} />
          </Button>
          <span className={`text-[11px] font-mono font-bold w-4 text-center ${recordMode ? 'text-accent-error' : 'text-accent-primary'}`}>
            {editStep}
          </span>
          <Button variant="ghost" size="sm"
            {...holdStep(1)}
            disabled={editStep >= 16}
            className="text-ft2-textDim hover:text-text-primary disabled:opacity-30 transition-colors"
          >
            <ChevronUp size={10} />
          </Button>
        </div>
      </div>

      <div className="w-px h-3 bg-dark-border" />

      {/* Octave */}
      <div className="flex items-center gap-1" title="Base octave for note input">
        <span className="text-[9px] font-mono text-ft2-textDim uppercase">Oct</span>
        <div className="flex items-center gap-1">
          <Button variant="ghost" size="sm"
            {...holdOctave(-1)}
            disabled={octave <= TYPING_OCTAVE_LOWEST}
            className="text-ft2-textDim hover:text-text-primary disabled:opacity-30 transition-colors"
          >
            <ChevronDown size={10} />
          </Button>
          <span className="text-[11px] font-mono font-bold w-3 text-center text-accent-primary">
            {octave}
          </span>
          <Button variant="ghost" size="sm"
            {...holdOctave(1)}
            disabled={octave >= TYPING_OCTAVE_HIGHEST}
            className="text-ft2-textDim hover:text-text-primary disabled:opacity-30 transition-colors"
          >
            <ChevronUp size={10} />
          </Button>
        </div>
      </div>

      <div className="w-px h-3 bg-dark-border" />

      {/* Column Visibility Toggles */}
      <div className="flex items-center gap-1">
        <span className="text-[9px] font-mono text-ft2-textDim uppercase mr-1">Cols</span>
        {COLUMN_TOGGLES.filter(({ key }) => formatColumns[key] !== false).map(({ key, label, title }) => (
          <Button variant="default" size="sm"
            key={key}
            onClick={() => {
              const refusal = isMixColumn(key) ? mixColumnsRefusal(useFormatStore.getState().editorMode) : null;
              if (refusal && !columnVisibility[key]) notify.warning(refusal);
              else setColumnVisibility({ [key]: !columnVisibility[key] });
            }}
            className={`font-mono ${
              columnVisibility[key]
                ? 'bg-accent-primary/25 text-accent-primary'
                : 'bg-dark-bgSecondary/50 text-ft2-textDim hover:text-text-secondary'
            }`}
            title={`${title} — ${columnVisibility[key] ? 'visible' : 'hidden'}`}
          >
            {label}
          </Button>
        ))}
      </div>

      <div className="w-px h-3 bg-dark-border" />

      {/* Paste Mode & Mask (moved from EditorControlsBar) */}
      <div className="flex items-center gap-1">
        <DropdownButton
          items={([
            { id: 'overwrite', label: 'Overwrite', radio: true, checked: pasteMode === 'overwrite', onClick: () => setPasteMode('overwrite') },
            { id: 'mix', label: 'Mix paste', radio: true, checked: pasteMode === 'mix', onClick: () => setPasteMode('mix') },
            { id: 'flood', label: 'Flood fill', radio: true, checked: pasteMode === 'flood', onClick: () => setPasteMode('flood') },
            { id: 'insert', label: 'Insert rows', radio: true, checked: pasteMode === 'insert', onClick: () => setPasteMode('insert') },
          ] as MenuItemType[])}
          dataUi="select"
          className="h-[18px] px-1.5 bg-dark-bgSecondary/50 text-ft2-textDim text-[9px] font-mono border border-dark-border rounded cursor-pointer hover:text-text-primary hover:border-accent-highlight/50 transition-colors"
        >
          {pasteMode === 'overwrite' ? 'Paste' : pasteMode === 'mix' ? 'Mix' : pasteMode === 'flood' ? 'Flood' : 'Insert'} ▾
        </DropdownButton>
        <div className="flex gap-1" title="Paste mask — toggle columns affected by paste">
          {([
            ['N', MASK_NOTE],
            ['I', MASK_INSTRUMENT],
            ['V', MASK_VOLUME],
            ['E', MASK_EFFECT],
            ['E2', MASK_EFFECT2],
          ] as const).map(([label, bit]) => (
            <Button variant="default" size="sm"
              key={label}
              className={`font-mono ${
                pasteMask & (bit as number)
                  ? 'bg-accent-primary/25 text-accent-primary'
                  : 'bg-dark-bgSecondary/50 text-ft2-textDim hover:text-text-secondary'
              }`}
              onClick={() => toggleMaskBit('paste', bit as number)}
              title={`Toggle ${label} in paste`}
            >
              {label}
            </Button>
          ))}
        </div>
      </div>

      <PatternZoomControl className="ml-auto" scale={trackerScale} fit={fit} onZoom={setTrackerZoom} onFit={() => setFit(true)} />
    </div>
  );
};

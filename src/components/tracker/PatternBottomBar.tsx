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
import { clampZoomPercent, ZOOM_MAX_PERCENT, ZOOM_MIN_PERCENT } from '@/lib/tracker/patternZoom';
import { SheetBody, SheetSection, SheetStepper, SheetSwitch, usePhonePanelBody } from './mobile/sheetParts';

/** `name`: the whole word, for the sheet of a phone held upright. */
const COLUMN_TOGGLES: { key: keyof ColumnVisibility; label: string; name: string; title: string }[] = [
  { key: 'note', label: 'Not', name: 'Note', title: 'Note column' },
  { key: 'instrument', label: 'Ins', name: 'Instrument', title: 'Instrument column' },
  { key: 'volume', label: 'Vol', name: 'Volume', title: 'Volume column' },
  { key: 'effect', label: 'Fx1', name: 'Effect 1', title: 'Effect column' },
  { key: 'effect2', label: 'Fx2', name: 'Effect 2', title: 'Effect 2 column' },
  { key: 'probability', label: 'Prb', name: 'Probability', title: 'Probability column' },
  { key: 'mixPan', label: 'Pan', name: 'Pan', title: 'Pan column (00 left, 80 centre, FF right)' },
  { key: 'sendA', label: 'SdA', name: 'Send A', title: 'Send A column (send bus 1)' },
  { key: 'sendB', label: 'SdB', name: 'Send B', title: 'Send B column (send bus 2)' },
];

const PASTE_MODES = [
  { id: 'overwrite', label: 'Overwrite', short: 'Paste' },
  { id: 'mix', label: 'Mix paste', short: 'Mix' },
  { id: 'flood', label: 'Flood fill', short: 'Flood' },
  { id: 'insert', label: 'Insert rows', short: 'Insert' },
] as const;

const PASTE_MASK = [
  ['N', 'Note', MASK_NOTE],
  ['I', 'Instrument', MASK_INSTRUMENT],
  ['V', 'Volume', MASK_VOLUME],
  ['E', 'Effect 1', MASK_EFFECT],
  ['E2', 'Effect 2', MASK_EFFECT2],
] as const;

/** One row of sheet buttons, each as wide as its own word plus an equal share of what is left (equal columns cut the
 *  long words in the bitmap fonts); where the row is too tight every button gives a little of its padding. Under 360 px
 *  the row wraps. */
const WORD_ROW = 'flex gap-1 max-[359px]:flex-wrap [&>*]:flex-auto';

/** One step of the zoom buttons of the phone sheet, in percent. */
const ZOOM_STEP = 10;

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
  const upright = usePhonePanelBody();

  const toggleColumn = (key: keyof ColumnVisibility) => {
    const refusal = isMixColumn(key) ? mixColumnsRefusal(useFormatStore.getState().editorMode) : null;
    if (refusal && !columnVisibility[key]) notify.warning(refusal);
    else setColumnVisibility({ [key]: !columnVisibility[key] });
  };

  // A phone held upright: the same controls as large buttons and steppers, all on one sheet.
  if (upright) {
    const percent = clampZoomPercent(trackerScale * 100);
    return (
      <SheetBody name="options">
        <div className="grid grid-cols-3 gap-2 max-[359px]:grid-cols-1 max-[359px]:gap-1">
          <SheetStepper name="Step" value={String(editStep)} alert={recordMode} canDown={editStep > 0} canUp={editStep < 16}
            onStep={(dir) => setEditStep(Math.max(0, Math.min(16, useEditorStore.getState().editStep + dir)))} />
          <SheetStepper name="Octave" value={String(octave)} canDown={octave > TYPING_OCTAVE_LOWEST} canUp={octave < TYPING_OCTAVE_HIGHEST}
            onStep={(dir) => setOctave(Math.max(TYPING_OCTAVE_LOWEST, Math.min(TYPING_OCTAVE_HIGHEST, useEditorStore.getState().currentOctave + dir)))} />
          <SheetStepper name="Zoom" value={`${percent}%`} canDown={percent > ZOOM_MIN_PERCENT} canUp={percent < ZOOM_MAX_PERCENT}
            onStep={(dir) => setTrackerZoom(clampZoomPercent(Math.round(useUIStore.getState().trackerScale * 100 / ZOOM_STEP) * ZOOM_STEP + dir * ZOOM_STEP))} />
        </div>
        <SheetSwitch on={fit} onClick={() => setFit(true)} title="Shrink the pattern so every channel is on screen. A zoom step turns it off.">Fit all channels on the screen</SheetSwitch>
        <SheetSection title="Columns">
          {COLUMN_TOGGLES.map(({ key, name, title }) => (formatColumns[key] === false ? null : (
            <SheetSwitch key={key} on={columnVisibility[key] === true} onClick={() => toggleColumn(key)} title={title}>{name}</SheetSwitch>
          )))}
        </SheetSection>
        {/* In the bitmap fonts "Instrument" was 80 px in a 70 px fifth of the row. */}
        <SheetSection title="Paste" className={WORD_ROW}>
          {PASTE_MODES.map(({ id, label }) => (
            <SheetSwitch key={id} on={pasteMode === id} onClick={() => setPasteMode(id)}>{label}</SheetSwitch>
          ))}
        </SheetSection>
        <SheetSection title="Paste into" className={WORD_ROW}>
          {PASTE_MASK.map(([, name, bit]) => (
            <SheetSwitch key={name} on={(pasteMask & bit) !== 0} onClick={() => toggleMaskBit('paste', bit)}>{name}</SheetSwitch>
          ))}
        </SheetSection>
      </SheetBody>
    );
  }

  return (
    <div data-pattern-footer className="flex-shrink-0 flex flex-wrap items-center gap-x-3 gap-y-1 px-2 py-1 min-h-[26px] bg-ft2-bg border-t border-dark-border select-none">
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
      <div className="flex flex-wrap items-center gap-1">
        <span className="text-[9px] font-mono text-ft2-textDim uppercase mr-1">Cols</span>
        {COLUMN_TOGGLES.filter(({ key }) => formatColumns[key] !== false).map(({ key, label, title }) => (
          <Button variant="default" size="sm"
            key={key}
            onClick={() => toggleColumn(key)}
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
          items={(PASTE_MODES.map(({ id, label }) => ({ id, label, radio: true, checked: pasteMode === id, onClick: () => setPasteMode(id) })) as MenuItemType[])}
          dataUi="select"
          className="h-[18px] px-1.5 bg-dark-bgSecondary/50 text-ft2-textDim text-[9px] font-mono border border-dark-border rounded cursor-pointer hover:text-text-primary hover:border-accent-highlight/50 transition-colors"
        >
          {PASTE_MODES.find((mode) => mode.id === pasteMode)?.short ?? 'Paste'} ▾
        </DropdownButton>
        <div className="flex gap-1" title="Paste mask — toggle columns affected by paste">
          {PASTE_MASK.map(([label, , bit]) => (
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

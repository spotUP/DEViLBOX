/**
 * The song's instrument list on a phone, as a sheet from the bottom. The Instruments entry of the touch
 * navigation and the instrument name in the tracker's top bar open it (owner 2026-12-28: "the instrument
 * list is hard to reach"). A tap selects and the list stays open; Add, Edit and each row's Edit button and menu are in the list itself.
 */
import React, { useEffect, useRef } from 'react';
import { BottomSheet } from '@components/ui/BottomSheet';
import { useMobilePanelStore } from '@stores/useMobilePanelStore';
import { useInstrumentStore } from '@stores/useInstrumentStore';
import { haptics } from '@/utils/haptics';
import { InstrumentList } from '../InstrumentList';
import { editCurrentInstrument } from '../editCurrentInstrument';
import { PHONE_INSTRUMENT_SHEET } from './phoneInstrumentSheetId';

const close = () => useMobilePanelStore.getState().closePanel();

/**
 * The list at finger size. A row is the 48 px of index.css's touch rule and no more: its padding goes and its menu
 * button fills the height. A blanket 44 px on every button made each row 68 px, eight rows on a 390 x 844 phone. Add
 * and Edit are 44 px, the sort headers 36 px. The count leaves a screen held sideways, where every pixel is a row.
 */
const PHONE_LIST_FRAME = [
  'h-full',
  '[&_[data-instrument-list-actions]_button]:min-h-[44px]',
  '[&_[data-instrument-list-header]_button]:min-h-[36px]',
  '[&_.instrument-list-item]:!py-0',
  '[&_.instrument-action-buttons_button]:min-h-[44px] [&_.instrument-action-buttons_button]:min-w-[36px] [&_.instrument-action-buttons_button]:justify-center',
  // The row's Edit button is a full 44 px wide; the menu button beside it keeps its 36.
  '[&_[data-instrument-edit]]:!min-w-[44px]',
  '[&_[data-instrument-list]]:overscroll-contain',
  '[@media(max-height:500px)]:[&_[data-instrument-list-footer]]:hidden',
].join(' ');

export const PhoneInstrumentSheet: React.FC<{ onShowInstruments?: () => void }> = ({ onShowInstruments }) => {
  const open = useMobilePanelStore((s) => s.openPanelId === PHONE_INSTRUMENT_SHEET);
  const frame = useRef<HTMLDivElement>(null);
  // The list opens with the chosen instrument in the middle, not at the edge where the nearest scroll leaves it.
  useEffect(() => {
    if (!open) return;
    const id = useInstrumentStore.getState().currentInstrumentId;
    frame.current?.querySelector(`.instrument-list-item[data-instrument-id="${id}"]`)?.scrollIntoView({ block: 'center' });
  }, [open]);
  return (
    <BottomSheet isOpen={open} onClose={close} title="Instruments" snapPoints={[0.9]}>
      <div ref={frame} data-phone-instrument-list="" className={PHONE_LIST_FRAME}>
        <InstrumentList
          variant="ft2"
          showEditButton
          narrow
          // A tap selects and the list stays: the next tap may be another instrument, Edit or Close.
          onInstrumentChange={() => haptics.selection()}
          onEditInstrument={(id) => {
            useInstrumentStore.getState().setCurrentInstrument(id);
            close();
            editCurrentInstrument(onShowInstruments);
          }}
        />
      </div>
    </BottomSheet>
  );
};

/**
 * The song's instrument list as a part of the phone's Instruments page: the name at the top of the page and the
 * instrument name in the tracker's bar lead here. A tap on a row selects that instrument and nothing else: the list
 * stays (owner 2026-12-29: "When i tap an instrument in the list it opens it should only select it"). The back arrow,
 * Edit and each row's Edit button go to the sound; Add and each row's menu are in the list itself.
 */
import React, { useEffect, useRef } from 'react';
import { useInstrumentStore } from '@stores/useInstrumentStore';
import { haptics } from '@/utils/haptics';
import { InstrumentList } from '../InstrumentList';
import { PhoneSubPage } from './PhoneSubPage';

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

export const PhoneInstrumentListPage: React.FC<{ onBack: () => void }> = ({ onBack }) => {
  const frame = useRef<HTMLDivElement>(null);
  // The list opens with the chosen instrument in the middle, not at the edge where the nearest scroll leaves it.
  useEffect(() => {
    const id = useInstrumentStore.getState().currentInstrumentId;
    frame.current?.querySelector(`.instrument-list-item[data-instrument-id="${id}"]`)?.scrollIntoView({ block: 'center' });
  }, []);
  return (
    <PhoneSubPage title="Instruments" onBack={onBack}>
      <div ref={frame} data-phone-instrument-list="" className={PHONE_LIST_FRAME}>
        <InstrumentList
          variant="ft2"
          showEditButton
          narrow
          // A tap selects and the list stays: the next tap may be another instrument, Edit or the back arrow.
          onInstrumentChange={() => haptics.selection()}
          onEditInstrument={(id) => { useInstrumentStore.getState().setCurrentInstrument(id); onBack(); }}
        />
      </div>
    </PhoneSubPage>
  );
};

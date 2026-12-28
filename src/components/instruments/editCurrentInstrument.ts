/** Opens the editor of the current instrument. An AU bridge instrument opens its own window instead of ours. */
import { useInstrumentStore } from '@stores/useInstrumentStore';

export function editCurrentInstrument(openEditor?: () => void): void {
  const { currentInstrumentId, instruments } = useInstrumentStore.getState();
  const inst = instruments.find((i) => i.id === currentInstrumentId);
  if (inst?.synthType === 'Kontakt' || inst?.synthType === 'AUPlugin') {
    void import('@stores/useKontaktStore').then(({ useKontaktStore }) => {
      useKontaktStore.getState().showGUI(inst.bridgeSlotId);
    });
  } else {
    openEditor?.();
  }
}

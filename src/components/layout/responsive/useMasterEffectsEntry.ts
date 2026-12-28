/**
 * The master chain in the panel bar of a touch screen, first in the row so that it is in sight without scrolling. It
 * was only an entry far down in the menu (owner 2026-12-28: "I cant find the master fx in the mobile ui").
 */
import { useEffect } from 'react';
import { useMobilePanelStore } from '@stores/useMobilePanelStore';
import { useUIStore } from '@stores/useUIStore';

export function useMasterEffectsEntry(touch: boolean): void {
  useEffect(() => {
    if (!touch) return;
    const { registerPanel, unregisterPanel } = useMobilePanelStore.getState();
    registerPanel({ id: 'master-effects', title: 'Master Effects', order: 5, onPress: () => useUIStore.getState().openModal('masterFx') });
    return () => unregisterPanel('master-effects');
  }, [touch]);
}

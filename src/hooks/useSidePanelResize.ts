/**
 * Wiring for a side panel resized by a VerticalResizeHandle with axis="x": the dragged width from
 * useUIStore.sidePanelWidths (undefined = the panel's default), the panel ref the handle measures, and the
 * handle props. The row the panel shares with the editor is the handle's parent element.
 */

import { useRef } from 'react';
import { useUIStore } from '@stores/useUIStore';
import type { SidePanelId } from '@/lib/tracker/orderMatrixHeight';
import type { VerticalResizeHandleProps } from '@components/ui/VerticalResizeHandle';

export function useSidePanelResize(id: SidePanelId, label: string, panelSide: 'left' | 'right') {
  const width = useUIStore((s) => s.sidePanelWidths[id]);
  const panelRef = useRef<HTMLDivElement>(null);
  const handleProps: VerticalResizeHandleProps = {
    axis: 'x',
    height: width ?? 0,
    panelRef,
    growsUpward: panelSide === 'right',
    onResize: (w, handle) => useUIStore.getState().setSidePanelWidth(id, w, handle.parentElement?.clientWidth),
    onReset: () => useUIStore.getState().setSidePanelWidth(id, null),
    label,
  };
  return { width, panelRef, handleProps };
}

import { useEffect } from 'react';
import { getToneEngine } from '@engine/ToneEngine';

/** Tell a noise effect that its editor is open, so it sounds as a preview while nothing plays. */
export function usePreviewWhileOpen(effectId: string): void {
  useEffect(() => {
    const nodes = () => getToneEngine().getEffectNodes(effectId) as Array<{ setEditorOpen?: (open: boolean) => void }>;
    // One copy is enough to hear; every copy together would add up.
    nodes()[0]?.setEditorOpen?.(true);
    return () => nodes().forEach((n) => n.setEditorOpen?.(false));
  }, [effectId]);
}

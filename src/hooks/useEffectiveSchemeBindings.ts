/**
 * Key -> command bindings of the effective key scheme (useEffectiveKeyScheme), for display: the shortcut sheet and
 * the tutorial key names. Read from public/keyboard-schemes/<scheme>.json, or the custom bindings in the store.
 */
import { useEffect, useState } from 'react';
import { useKeyboardStore } from '@stores/useKeyboardStore';
import { normalizeUrl } from '@/utils/urlUtils';
import { useEffectiveKeyScheme } from './useEffectiveKeyScheme';

export type SchemeBindings = Record<string, string>;

const isMac = (): boolean => typeof navigator !== 'undefined'
  && (navigator.platform?.includes('Mac') || navigator.userAgent?.includes('Mac'));

/** Bindings of the effective scheme for this platform; null while loading or when the scheme file is missing. */
export function useEffectiveSchemeBindings(enabled = true): { scheme: string; bindings: SchemeBindings | null } {
  const scheme = useEffectiveKeyScheme();
  const custom = useKeyboardStore((s) => s.customBindings);
  const [loaded, setLoaded] = useState<{ scheme: string; bindings: SchemeBindings | null } | null>(null);

  useEffect(() => {
    if (!enabled || scheme === 'custom') return;
    let live = true;
    fetch(normalizeUrl(`/keyboard-schemes/${scheme}.json`))
      .then((r) => r.json())
      .then((data) => {
        const plat = data.platform || data;
        if (live) setLoaded({ scheme, bindings: plat[isMac() ? 'mac' : 'pc'] || plat.pc || {} });
      })
      .catch(() => { if (live) setLoaded({ scheme, bindings: null }); });
    return () => { live = false; };
  }, [enabled, scheme]);

  if (scheme === 'custom') return { scheme, bindings: custom ? (isMac() ? custom.mac : custom.pc) : null };
  return { scheme, bindings: loaded?.scheme === scheme ? loaded.bindings : null };
}

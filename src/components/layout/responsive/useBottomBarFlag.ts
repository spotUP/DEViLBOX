/**
 * Says on <html> that the phone's bottom tab bar is shown (`data-bottom-bar`).
 *
 * CSS reads it for what must stay clear of the bar wherever it is mounted:
 * dialogs (`dialog-screen`) and notices (`toast-stack`), see the end of
 * src/index.css. One flag, set where the bar is decided (AppLayout).
 */
import { useEffect } from 'react';

export function useBottomBarFlag(shown: boolean): void {
  useEffect(() => {
    if (!shown) return;
    const root = document.documentElement;
    root.setAttribute('data-bottom-bar', '');
    return () => root.removeAttribute('data-bottom-bar');
  }, [shown]);
}

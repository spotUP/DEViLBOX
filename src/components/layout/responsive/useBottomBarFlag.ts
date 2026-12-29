/**
 * Says on <html> that this is a phone (`data-phone`) and that its bottom tab bar is shown (`data-bottom-bar`).
 *
 * CSS reads it for what must stay clear of the bar wherever it is mounted:
 * dialogs (`dialog-screen`) and notices (`toast-stack`), see the end of
 * src/index.css. One flag, set where the bar is decided (AppLayout).
 */
import { useEffect } from 'react';

export function useBottomBarFlag(shown: boolean, phone: boolean = shown): void {
  useEffect(() => {
    if (!phone) return;
    const root = document.documentElement;
    root.setAttribute('data-phone', '');
    return () => root.removeAttribute('data-phone');
  }, [phone]);
  useEffect(() => {
    if (!shown) return;
    const root = document.documentElement;
    root.setAttribute('data-bottom-bar', '');
    return () => root.removeAttribute('data-bottom-bar');
  }, [shown]);
}

import { notify } from '@stores/useNotificationStore';

let told = false;

/** Browsers give AudioWorklet, which every sound engine needs, only to https and localhost pages. Says so once, until closed. */
export function tellSoundNeedsHttps(): void {
  if (told || window.isSecureContext) return;
  told = true;
  notify.error('Sound needs an https address or localhost. This page was opened without https, so the browser keeps the sound engines off.', 0);
}

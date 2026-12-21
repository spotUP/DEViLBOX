import { useLayoutEffect, useRef } from 'react';
import { fadeOutBootScreen } from './revealGate';

/**
 * A screen in the boot screen's default look (spinner, dark background, default font), for a
 * loading state the app shows before its UI draws.
 *
 * While index.html's boot screen is still up, BootLook holds it (the reveal gate does not fade a
 * held boot screen) and releases it on unmount: the same logo element stays, so its animation
 * runs on and never starts over (owner 2026-12-21: "it should stay in"). Only when the boot
 * screen is already gone does it copy that shadow root, so the restored song's theme (global
 * `body *` font and corner rules, colour variables) cannot reach it: a shadow tree only inherits
 * from its host, and `.screen` resets that.
 */
export function BootLook({ text }: { text: string }) {
  const ref = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const boot = document.getElementById('boot-screen');
    const source = boot?.shadowRoot;
    if (boot && source && !boot.classList.contains('boot-done')) {
      boot.dataset.held = '1';
      const label = source.querySelector('.text');
      if (label) label.textContent = text;
      return () => {
        delete boot.dataset.held;
        // Still hidden: the reveal gate fades it when the app shows.
        if (!document.getElementById('root')?.classList.contains('boot-hidden')) fadeOutBootScreen(boot);
      };
    }
    const host = ref.current;
    if (!host || !source) return;
    const root = host.shadowRoot ?? host.attachShadow({ mode: 'open' });
    root.innerHTML = source.innerHTML;
    const label = root.querySelector('.text');
    if (label) label.textContent = text;
  }, [text]);
  return <div ref={ref} className="h-screen" />;
}

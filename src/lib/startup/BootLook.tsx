import { useLayoutEffect, useRef } from 'react';

/**
 * A screen in the boot screen's default look (spinner, dark background, default font), for a
 * loading state the app shows before its UI draws. It copies index.html's boot-screen shadow
 * root, so the restored song's theme (global `body *` font and corner rules, colour variables)
 * cannot reach it: a shadow tree only inherits from its host, and `.screen` resets that.
 */
export function BootLook({ text }: { text: string }) {
  const ref = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const host = ref.current;
    const source = document.getElementById('boot-screen')?.shadowRoot;
    if (!host || !source) return;
    const root = host.shadowRoot ?? host.attachShadow({ mode: 'open' });
    root.innerHTML = source.innerHTML;
    const label = root.querySelector('.text');
    if (label) label.textContent = text;
  }, [text]);
  return <div ref={ref} className="h-screen" />;
}

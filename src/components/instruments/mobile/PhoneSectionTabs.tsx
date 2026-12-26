/**
 * One knob section per tab on a phone (owner 2026-12-20: "one section per tab, all knobs available").
 * Wraps the present editor and shows one of its own section cards at a time; off a phone it renders the
 * children and nothing else. Rule and section discovery: instrumentTouchLayout.ts.
 */
import React, { useLayoutEffect, useRef, useState } from 'react';
import { TabStrip } from '@components/ui/TabStrip';
import { collectSections, TOUCH_TARGET_PX } from './instrumentTouchLayout';

const Tabs: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const rootRef = useRef<HTMLDivElement>(null);
  const [titles, setTitles] = useState<string[]>([]);
  const [active, setActive] = useState(0);
  const shown = Math.min(active, Math.max(0, titles.length - 1));

  useLayoutEffect(() => {
    const root = rootRef.current;
    if (!root) return;
    const apply = () => {
      const sections = collectSections(root);
      const show = Math.min(active, Math.max(0, sections.length - 1));
      // An editor that swapped its cards (its own tabs, a preset) leaves no stale hidden card behind.
      root.querySelectorAll<HTMLElement>('[data-phone-section]').forEach((el) => {
        if (!sections.some((s) => s.cards.includes(el))) { delete el.dataset.phoneSection; el.hidden = false; }
      });
      sections.forEach((s, i) => s.cards.forEach((el) => { el.dataset.phoneSection = String(i); el.hidden = i !== show; }));
      const next = sections.map((s) => s.title);
      setTitles((prev) => (prev.length === next.length && prev.every((t, i) => t === next[i]) ? prev : next));
    };
    apply();
    // Editors mount their panels lazily; attribute writes above are not child-list changes, so this cannot loop.
    const observer = new MutationObserver(apply);
    observer.observe(root, { childList: true, subtree: true });
    return () => observer.disconnect();
  }, [active]);

  return (
    <div ref={rootRef} data-phone-sections-root className="min-w-0">
      {titles.length >= 2 && (
        <div data-phone-section-strip className="sticky top-0 z-10 overflow-x-auto bg-dark-bg border-b border-dark-border px-2 py-1">
          <TabStrip
            tabs={titles.map((label, i) => ({ id: String(i), label }))}
            active={String(shown)}
            onChange={(id) => setActive(Number(id))}
            ariaLabel="Section"
            tabHeight={TOUCH_TARGET_PX}
            className="flex-nowrap w-max min-w-full"
          />
        </div>
      )}
      {children}
    </div>
  );
};

export const PhoneSectionTabs: React.FC<{ enabled: boolean; children: React.ReactNode }> = ({ enabled, children }) =>
  enabled ? <Tabs>{children}</Tabs> : <>{children}</>;

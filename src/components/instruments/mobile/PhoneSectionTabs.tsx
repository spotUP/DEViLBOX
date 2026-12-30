/**
 * One knob section per tab on a phone (owner 2026-12-20: "one section per tab, all knobs available").
 * Wraps the present editor and shows one of its own section cards at a time; off a phone it renders the
 * children and nothing else. Rule and section discovery: instrumentTouchLayout.ts.
 */
import React, { useContext, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { Button } from '@components/ui/Button';
import { TabStrip } from '@components/ui/TabStrip';
import { collectSections, TOUCH_TARGET_PX } from './instrumentTouchLayout';
import { PhoneEditorTabsContext, PHONE_SOUND_TAB, SidewaysEditorContext } from './phoneEditorTabs';

const Tabs: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const rootRef = useRef<HTMLDivElement>(null);
  const [titles, setTitles] = useState<string[]>([]);
  const [active, setActive] = useState(0);
  const sideways = useContext(SidewaysEditorContext) !== null;
  const shown = Math.min(active, Math.max(0, titles.length - 1));

  useLayoutEffect(() => {
    const root = rootRef.current;
    if (!root) return;
    const apply = () => {
      const sections = collectSections(root);
      // The header's own panels (macros and modulators, scope): tabs after the editor's sections. An empty one is no tab.
      const extras = [...root.querySelectorAll<HTMLElement>('[data-phone-tab]')].filter((el) => el.childElementCount > 0);
      // An editor of one page is the tab "Sound" beside them.
      const sound = sections.length ? sections.map((s) => s.title) : extras.length ? [PHONE_SOUND_TAB] : [];
      const next = [...sound, ...extras.map((el) => el.dataset.phoneTab ?? '')];
      const show = Math.min(active, Math.max(0, next.length - 1));
      // An editor that swapped its cards (its own tabs, a preset) leaves no stale hidden card behind.
      root.querySelectorAll<HTMLElement>('[data-phone-section]').forEach((el) => {
        if (!sections.some((s) => s.cards.includes(el))) { delete el.dataset.phoneSection; el.hidden = false; }
      });
      sections.forEach((s, i) => s.cards.forEach((el) => { el.dataset.phoneSection = String(i); el.hidden = i !== show; }));
      extras.forEach((el, i) => { el.hidden = sound.length + i !== show; });
      root.querySelectorAll<HTMLElement>('[data-phone-tab]').forEach((el) => { if (!extras.includes(el)) el.hidden = true; });
      // On an extra tab the editor's own controls are away (index.css hides what follows data-phone-header-end).
      root.toggleAttribute('data-phone-extra', show >= sound.length && extras.length > 0);
      setTitles((prev) => (prev.length === next.length && prev.every((t, i) => t === next[i]) ? prev : next));
    };
    apply();
    // Editors mount their panels lazily; attribute writes above are not child-list changes, so this cannot loop.
    const observer = new MutationObserver(apply);
    observer.observe(root, { childList: true, subtree: true });
    return () => observer.disconnect();
  }, [active]);

  const shownTitle = titles[shown] ?? '';
  const context = useMemo(() => ({ tab: shownTitle }), [shownTitle]);

  return (
    <div ref={rootRef} data-phone-sections-root data-sideways-sections={sideways ? '' : undefined} className={sideways ? 'flex h-full min-w-0' : 'min-w-0'}>
      {titles.length >= 2 && sideways && (
        <div data-phone-section-strip role="tablist" aria-orientation="vertical" aria-label="Section" className="flex w-[88px] shrink-0 flex-col gap-1 overflow-y-auto border-r border-dark-border bg-dark-bgSecondary p-1">
          {titles.map((label, i) => (
            <Button key={i} variant={i === shown ? 'primary' : 'default'} size="sm" role="tab" aria-selected={i === shown} onClick={() => setActive(i)}
              className="min-h-[44px] max-h-14 w-full flex-1 shrink-0 justify-center !whitespace-normal !px-1 text-center text-[11px] font-normal leading-tight">
              {label}
            </Button>
          ))}
        </div>
      )}
      {titles.length >= 2 && !sideways && (
        <div data-phone-section-strip className="sticky top-0 z-10 overflow-x-auto bg-dark-bg border-b border-dark-border px-2 py-1">
          <TabStrip
            tabs={titles.map((label, i) => ({ id: String(i), label }))}
            active={String(shown)}
            onChange={(id) => setActive(Number(id))}
            ariaLabel="Section"
            tabHeight={TOUCH_TARGET_PX}
            /* Each tab as wide as its name: the 44 px minimum width of the touch rule replaces the automatic one,
               so tabs of equal share shrank under their names and "Wobble and envelope" ran over its neighbour. */
            className="flex-nowrap w-max min-w-full [&>[role=tab]]:flex-auto [&>[role=tab]]:shrink-0"
          />
        </div>
      )}
      <PhoneEditorTabsContext.Provider value={context}>
        {/* One wrapper in both positions: turning the phone keeps the editor as it stands. */}
        <div className={sideways ? 'min-w-0 flex-1 overflow-y-auto' : 'contents'}>{children}</div>
      </PhoneEditorTabsContext.Provider>
    </div>
  );
};

export const PhoneSectionTabs: React.FC<{ enabled: boolean; children: React.ReactNode }> = ({ enabled, children }) =>
  enabled ? <Tabs>{children}</Tabs> : <>{children}</>;

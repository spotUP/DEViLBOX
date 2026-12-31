/**
 * One knob section per tab on a phone (owner 2026-12-20: "one section per tab, all knobs available").
 * Wraps the present editor and shows one of its own section cards at a time; off a phone it renders the
 * children and nothing else. Rule and section discovery: instrumentTouchLayout.ts.
 */
import React, { useContext, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { Button } from '@components/ui/Button';
import { TabStrip } from '@components/ui/TabStrip';
import { collectOwnTabs, collectSections, plainTabName, TOUCH_TARGET_PX } from './instrumentTouchLayout';
import { PhoneEditorTabsContext, PHONE_SOUND_TAB, SidewaysEditorContext } from './phoneEditorTabs';

/** What a tab says: its parts with a space between them (a page number beside the name), else its title. */
const tabText = (tab: HTMLElement) =>
  [...tab.childNodes].map((n) => n.textContent?.trim()).filter(Boolean).join(' ') || tab.title || tab.getAttribute('aria-label') || '';

const Tabs: React.FC<{ synthName?: string; children: React.ReactNode }> = ({ synthName, children }) => {
  const rootRef = useRef<HTMLDivElement>(null);
  const stripRef = useRef<HTMLDivElement>(null);
  const ownTabsRef = useRef<HTMLElement[]>([]);
  // The chosen tab as last shown: its place and its name
  const heldRef = useRef<{ index: number; title: string } | null>(null);
  const [titles, setTitles] = useState<string[]>([]);
  const [active, setActive] = useState(0);
  // An editor with tabs of its own: how many, and which one it shows. The strip then is those tabs and the extras.
  const [own, setOwn] = useState<{ count: number; active: number } | null>(null);
  const [onExtra, setOnExtra] = useState<number | null>(null);
  const sideways = useContext(SidewaysEditorContext) !== null;
  const shown = own
    ? (onExtra !== null && own.count + onExtra < titles.length ? own.count + onExtra : own.active)
    : Math.min(active, Math.max(0, titles.length - 1));

  useLayoutEffect(() => {
    const root = rootRef.current;
    if (!root) return;
    const apply = () => {
      const sections = collectSections(root);
      // The header's own panels (macros and modulators, scope): tabs after the editor's sections. An empty one is no tab.
      const extras = [...root.querySelectorAll<HTMLElement>('[data-phone-tab]')].filter((el) => el.childElementCount > 0);
      // The editor's own tabs are the section tabs (owner 2026-12-30: one row, not two). Its own row is put away.
      const ownTabs = sections.length ? null : collectOwnTabs(root);
      root.querySelectorAll<HTMLElement>('[data-phone-own-tabs]').forEach((el) => {
        if (!ownTabs?.hide.includes(el)) { delete el.dataset.phoneOwnTabs; el.hidden = false; }
      });
      ownTabs?.hide.forEach((el) => { el.dataset.phoneOwnTabs = ''; el.hidden = true; });
      ownTabsRef.current = ownTabs?.tabs ?? [];
      const name = (title: string) => plainTabName(title, synthName);
      // An editor of one page is the tab "Sound" beside them.
      const sound = ownTabs ? ownTabs.tabs.map((tab) => name(tabText(tab)))
        : sections.length ? sections.map((s) => name(s.title)) : extras.length ? [PHONE_SOUND_TAB] : [];
      const next = [...sound, ...extras.map((el) => el.dataset.phoneTab ?? '')];
      // The tabs changed under the chosen one (the editor went from its knobs to its drawn panel, another
      // instrument came, a tab was put in before it): the chosen tab is followed by its name, and when it is gone
      // the first tab shows. By position alone "Filters" of the knob view became "Scope" of the drawn panel.
      if (!ownTabs) {
        const at = Math.min(active, Math.max(0, next.length - 1));
        const held = heldRef.current;
        if (held && held.index === active && held.title !== next[at] && next.length > 0) {
          const moved = next.indexOf(held.title);
          const to = moved >= 0 ? moved : 0;
          heldRef.current = { index: to, title: next[to] };
          if (to !== active) { setActive(to); return; }
        }
        heldRef.current = next.length > 0 ? { index: at, title: next[at] } : null;
      }
      const extraShown = ownTabs && onExtra !== null && onExtra < extras.length;
      const show = ownTabs ? (extraShown ? sound.length + onExtra : ownTabs.active) : Math.min(active, Math.max(0, next.length - 1));
      setOwn((prev) => {
        const now = ownTabs ? { count: ownTabs.tabs.length, active: ownTabs.active } : null;
        return prev?.count === now?.count && prev?.active === now?.active ? prev : now;
      });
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
    // The chosen tab of the editor's own row is an attribute; `hidden` and the data marks written above are not watched.
    observer.observe(root, { childList: true, subtree: true, attributes: true, attributeFilter: ['aria-selected', 'aria-pressed'] });
    return () => observer.disconnect();
  }, [active, onExtra, synthName]);

  const choose = (i: number) => {
    if (!own) { setActive(i); return; }
    if (i >= own.count) { setOnExtra(i - own.count); return; }
    setOnExtra(null);
    ownTabsRef.current[i]?.click();
    // The editor answers after this handler: show the choice at once, then what the editor really shows.
    setOwn({ count: own.count, active: i });
    window.setTimeout(() => {
      const now = rootRef.current && collectOwnTabs(rootRef.current);
      if (now) setOwn((prev) => (prev?.count === now.tabs.length && prev.active === now.active ? prev : { count: now.tabs.length, active: now.active }));
    }, 0);
  };

  // A row of more names than fit scrolls sideways (the column: up and down); the chosen tab stays in sight.
  useEffect(() => {
    const tab = stripRef.current?.querySelector<HTMLElement>('[role="tab"][aria-selected="true"]');
    if (tab && typeof tab.scrollIntoView === 'function') tab.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  }, [shown, titles]);

  const shownTitle = titles[shown] ?? '';
  const context = useMemo(() => ({ tab: shownTitle }), [shownTitle]);

  return (
    <div ref={rootRef} data-phone-sections-root data-sideways-sections={sideways ? '' : undefined} className={sideways ? 'flex h-full min-w-0' : 'min-w-0'}>
      {titles.length >= 2 && sideways && (
        <div ref={stripRef} data-phone-section-strip role="tablist" aria-orientation="vertical" aria-label="Section" className="flex w-[88px] shrink-0 flex-col gap-1 overflow-y-auto border-r border-dark-border bg-dark-bgSecondary p-1">
          {titles.map((label, i) => (
            <Button key={i} variant={i === shown ? 'primary' : 'default'} size="sm" role="tab" aria-selected={i === shown} onClick={() => choose(i)}
              className="min-h-[44px] max-h-14 w-full flex-1 shrink-0 justify-center !whitespace-normal !px-1 text-center text-[11px] font-normal leading-tight">
              {label}
            </Button>
          ))}
        </div>
      )}
      {titles.length >= 2 && !sideways && (
        <div ref={stripRef} data-phone-section-strip className="sticky top-0 z-10 overflow-x-auto bg-dark-bg border-b border-dark-border px-2 py-1">
          <TabStrip
            tabs={titles.map((label, i) => ({ id: String(i), label }))}
            active={String(shown)}
            onChange={(id) => choose(Number(id))}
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

export const PhoneSectionTabs: React.FC<{ enabled: boolean; synthName?: string; children: React.ReactNode }> = ({ enabled, synthName, children }) =>
  enabled ? <Tabs synthName={synthName}>{children}</Tabs> : <>{children}</>;

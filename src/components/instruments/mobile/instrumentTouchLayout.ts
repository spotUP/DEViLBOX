/**
 * Which touch layout the instrument editor takes (owner decisions 2026-12-20, mockup `?mobile-mock`
 * instrument): a phone shows one knob section per tab and the instrument list as a sheet; a tablet shows
 * every section in two columns beside the list; a desktop has none of it.
 *
 * The sections are not a second editor: they are the cards the editors already flow into columns
 * (`flowItems`, src/hooks/useColumnBalance.ts), so every editor built on those containers gets the tabs.
 */
import { isTouchTablet, type BreakpointState } from '@hooks/useBreakpoint';
import { CONTAINER_SELECTOR, flowItems } from '@hooks/useColumnBalance';

/** Smallest hit target on a finger screen (Apple HIG 44 pt). */
export const TOUCH_TARGET_PX = 44;

export interface InstrumentTouchLayout {
  /** Touch sizes (class `instrument-touch`, src/index.css). */
  touch: boolean;
  /** How the knob sections are laid out. */
  sections: 'tabs' | 'columns' | 'desktop';
  /** Where the instrument list is. */
  list: 'sheet' | 'side';
  /** Classes for the editor root. */
  className: string;
}

export function instrumentTouchLayout(s: Pick<BreakpointState, 'isPhone' | 'isCoarsePointer'>): InstrumentTouchLayout {
  if (s.isPhone) return { touch: true, sections: 'tabs', list: 'sheet', className: 'instrument-touch' };
  if (isTouchTablet(s)) return { touch: true, sections: 'columns', list: 'side', className: 'instrument-touch instrument-touch-columns' };
  return { touch: false, sections: 'desktop', list: 'side', className: '' };
}

const SECTIONS_SELECTOR = `${CONTAINER_SELECTOR}, [data-editor-sections]`;
const TITLE_SELECTOR = '[data-section-title], h1, h2, h3, h4, legend';

/** One tab: the title as the editor wrote it, and the cards it shows. */
export interface PhoneSection {
  title: string;
  cards: HTMLElement[];
}

/** A row of several cards that make one tab carries the tab's name itself (`data-section-tab`, Wobble Bass). */
const tabName = (card: HTMLElement) => card.dataset.sectionTab ?? titleOf(card)?.textContent?.trim();
const titleOf = (card: HTMLElement) => [...card.querySelectorAll<HTMLElement>(TITLE_SELECTOR)].find((el) => el.textContent?.trim());

/** The header's own panels on a phone (macros, scope). They have a tab each; what is in them is no part of the editor. */
const HEADER_PANEL = '[data-phone-tab]';

/** Tabs of the editor itself (DX7, Surge, DOMSynthPanel). Tabs below a card's title belong to that card only. */
function hasOwnTabs(root: HTMLElement, cards: HTMLElement[]): boolean {
  return [...root.querySelectorAll('[role="tab"]')].some((tab) => {
    if (tab.closest(`[data-phone-section-strip], ${HEADER_PANEL}`)) return false;
    const title = cards.filter((card) => card.contains(tab)).map(titleOf)[0];
    return !title || !(title.compareDocumentPosition(tab) & Node.DOCUMENT_POSITION_FOLLOWING);
  });
}

/**
 * The knob sections under an editor root: the cards of every innermost flow container, and the sections of the
 * layout-driven panel (`data-editor-sections`, DOMSynthPanel). A card without a title goes with the card before
 * it (a first one with the card after it). A status text is no section and is never hidden. An editor with its
 * own tabs, or with fewer than two titled cards, has no sections and stays one page.
 */
export function collectSections(root: HTMLElement): PhoneSection[] {
  const containers = [...root.querySelectorAll<HTMLElement>(SECTIONS_SELECTOR)].filter((c) => !c.querySelector(SECTIONS_SELECTOR) && !c.closest(HEADER_PANEL));
  const cards = containers.map((c) => flowItems(c).filter((el) => !el.matches('[role="status"], [role="alert"]')));
  if (hasOwnTabs(root, cards.flat())) return [];
  const sections: PhoneSection[] = [];
  let untitled: HTMLElement[] = [];
  for (const card of cards.flat()) {
    const title = tabName(card);
    if (title) {
      sections.push({ title, cards: [...untitled, card] });
      untitled = [];
    } else (sections.at(-1)?.cards ?? untitled).push(card);
  }
  return sections.length >= 2 ? sections : [];
}

/** Faceplate zoom: 1 = the whole panel fits the width; never smaller than that, at most 4 times the drawn size. */
export function faceplateZoom(naturalWidth: number, frameWidth: number, userZoom: number): number {
  if (!(naturalWidth > 0) || !(frameWidth > 0)) return 1;
  const fit = Math.min(1, frameWidth / naturalWidth);
  return Math.min(4, Math.max(fit, fit * userZoom));
}

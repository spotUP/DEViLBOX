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
function isOwnTab(tab: Element, cards: HTMLElement[]): boolean {
  if (tab.closest(`[data-phone-section-strip], ${HEADER_PANEL}`)) return false;
  const title = cards.filter((card) => card.contains(tab)).map(titleOf)[0];
  return !title || !(title.compareDocumentPosition(tab) & Node.DOCUMENT_POSITION_FOLLOWING);
}

function hasOwnTabs(root: HTMLElement, cards: HTMLElement[]): boolean {
  return [...root.querySelectorAll('[role="tab"]')].some((tab) => isOwnTab(tab, cards));
}

const flowCards = (root: HTMLElement): HTMLElement[][] => {
  const containers = [...root.querySelectorAll<HTMLElement>(SECTIONS_SELECTOR)].filter((c) => !c.querySelector(SECTIONS_SELECTOR) && !c.closest(HEADER_PANEL));
  return containers.map((c) => flowItems(c).filter((el) => !el.matches('[role="status"], [role="alert"]')));
};

/** The tabs an editor draws itself: on a phone they are the section tabs, and the editor's own row is put away. */
export interface OwnTabs {
  /** What to hide: the tab list, or the tabs one by one where they share their row with other controls. */
  hide: HTMLElement[];
  tabs: HTMLElement[];
  /** The tab the editor shows now. */
  active: number;
}

const isSelected = (tab: HTMLElement) => tab.getAttribute('aria-selected') === 'true' || tab.getAttribute('aria-pressed') === 'true';

/**
 * The editor's own first row of tabs (owner 2026-12-30: "One row, the synth's tabs at the top"). Tabs further in,
 * under one of those, stay where the editor draws them. `null` for an editor without tabs of its own.
 */
export function collectOwnTabs(root: HTMLElement): OwnTabs | null {
  const cards = flowCards(root).flat();
  const first = [...root.querySelectorAll<HTMLElement>('[role="tab"]')].find((tab) => isOwnTab(tab, cards));
  if (!first) return null;
  const list = first.closest<HTMLElement>('[role="tablist"]') ?? first.parentElement!;
  const tabs = [...list.querySelectorAll<HTMLElement>('[role="tab"]')].filter((tab) => (tab.closest('[role="tablist"]') ?? tab.parentElement) === list);
  if (tabs.length < 2) return null;
  const onlyTabs = [...list.children].every((child) => child.matches('[role="tab"]') || child.querySelector('[role="tab"]'));
  return { hide: onlyTabs ? [list] : tabs, tabs, active: Math.max(0, tabs.findIndex(isSelected)) };
}

/** Short words in capitals that are names and stay as written. */
const KEEP_CAPITALS = new Set(['ADSR', 'MIDI', 'LFO', 'EQ', 'FM', 'PCM', 'VCF', 'VCA', 'VCO', 'DCO', 'EG', 'FX', 'AM', 'PWM', 'SID', 'OP', 'ROM', 'RAM', 'CV', 'BPM']);

/**
 * A tab's name on a phone: not in capitals, and without the synth's own name shouted before it ("SAM TEXT" is
 * "Text", "Speech Text" of V2 Speech is "Text", "OSCILLATOR" is "Oscillator"). Else a name in plain case is left
 * as the editor wrote it.
 */
export function plainTabName(title: string, synthName = ''): string {
  let name = title.trim();
  const shouted = (text: string) => text === text.toUpperCase() && /[A-Z]{4,}|[A-Z]{2,}\s+[A-Z]{2,}/.test(text);
  const words = name.split(/\s+/);
  const synthWords = synthName.toUpperCase().split(/\s+/);
  // "Speech Text" of V2 Speech is "Text"; "Wobble and envelope" keeps its first word, the rest is no name alone.
  const named = words.length > 1 && synthWords.includes(words[0].toUpperCase()) && /^[A-Z]/.test(words[1]);
  if (named) words.shift();
  if (!shouted(name)) return words.join(' ');
  name = words.map((w) => (KEEP_CAPITALS.has(w) || /\d/.test(w) ? w : w.toLowerCase())).join(' ');
  return name.charAt(0).toUpperCase() + name.slice(1);
}

/**
 * The knob sections under an editor root: the cards of every innermost flow container, and the sections of the
 * layout-driven panel (`data-editor-sections`, DOMSynthPanel). A card without a title goes with the card before
 * it (a first one with the card after it). A status text is no section and is never hidden. An editor with its
 * own tabs, or with fewer than two titled cards, has no sections and stays one page.
 */
export function collectSections(root: HTMLElement): PhoneSection[] {
  const cards = flowCards(root);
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

/**
 * Faceplate zoom: 1 = the whole panel fits the width; never smaller than that, at most `most` times the drawn size.
 * The window of a plugin is drawn at the frame's width already, a third of its own size on a phone: its `most` is
 * counted in its own pixels (FaceplateTouchFrame).
 */
export function faceplateZoom(naturalWidth: number, frameWidth: number, userZoom: number, most = 4): number {
  if (!(naturalWidth > 0) || !(frameWidth > 0)) return 1;
  const fit = Math.min(1, frameWidth / naturalWidth);
  return Math.min(most, Math.max(fit, fit * userZoom));
}

/**
 * Which keys stand under an instrument editor.
 *
 * On a desktop a panel with its own note input (the drum machines' steps, the 303's notes, the drawn keyboard of
 * the VIBE panels) makes the keys redundant. On an upright phone it does not: the drum machines and the 303 open on
 * knobs there with no input at all, and the drawn keyboards are a few pixels per key until zoomed (owner
 * 2027-01-01: "Some hw ui's have no keyboard ... so i can't play it"). There the keys are always present; they
 * fold away under their own title row. Held sideways the height is short and those panels keep it.
 */
export function editorKeys(at: { isPhone: boolean; sideways: boolean; ownInput: boolean }): 'upright' | 'sideways' | 'desktop' | null {
  if (at.isPhone && !at.sideways) return 'upright';
  if (at.ownInput) return null;
  return at.sideways ? 'sideways' : 'desktop';
}

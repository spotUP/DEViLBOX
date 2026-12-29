/**
 * The instrument editor on a phone is one view (owner 2026-12-29: "The instrument editor sucks is split in two
 * views", then of the two layouts drawn: "A: preset row, tabs"): the tab strip, one preset row, then the controls.
 * What stood between the name and the first knob is moved, not removed: the macros and modulators and the scope are
 * tabs of their own at the end of the strip, and the synth type, Live mode, Monophonic, Bake and the editor's own
 * buttons are in the Options sheet of the preset row.
 *
 * Set inside PhoneSectionTabs on a phone, null elsewhere. EditorHeader reads it and draws that layout: its panels for
 * the two extra tabs carry `data-phone-tab="<title>"`, and `data-phone-header-end` marks where the editor's own
 * controls begin. `tab` is the title of the tab on screen, so a panel that costs frames (the scope) runs only while
 * it is shown.
 */
import { createContext } from 'react';

export const PhoneEditorTabsContext = createContext<{ tab: string } | null>(null);

export const PHONE_MODULATORS_TAB = 'Modulators';
export const PHONE_SCOPE_TAB = 'Scope';

/** The tab of an editor whose controls are one page: everything that is not Modulators or Scope. */
export const PHONE_SOUND_TAB = 'Sound';

/**
 * A phone held sideways (owner 2026-12-29, layout "A: twelve knobs and the keys"): one top row, the section tabs in a
 * column at the left, two octaves of keys below. `presetSlot` is the place in the top row where EditorHeader puts its
 * preset button and Options. Null: held upright, or no phone.
 */
export const SidewaysEditorContext = createContext<{ presetSlot: HTMLElement | null } | null>(null);

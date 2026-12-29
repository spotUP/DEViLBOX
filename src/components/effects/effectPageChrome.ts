/**
 * True below the phone's effect page: the page itself has the effect's name, switch, mix and preset in its top row,
 * so the editor draws its controls and nothing around them (no title card, no enclosure, no second mix knob), a
 * scope shows only while there is sound, and a 19 inch front stands at a readable height and scrolls sideways.
 */
import { createContext } from 'react';

export const EffectPageBareContext = createContext(false);

/**
 * knobHidden: lets a page that shows one value itself keep the editors below from showing it a second time.
 *
 * The context holds null in normal use. A page gives it the change handler of that value; a shared Knob whose
 * `onChange` is that very function draws nothing. Matched by the handler, not by a label: an effect's own "Mix"
 * parameter is another handler and stays. Used by the phone's effect page, which has the mix in its top row.
 */
import { createContext } from 'react';

export const HiddenKnobChangeContext = createContext<((value: number) => void) | null>(null);

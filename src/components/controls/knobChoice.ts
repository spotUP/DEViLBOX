/**
 * knobChoice: lets a panel ask for one of the knobs on screen ("click the knob this LFO shall move").
 *
 * The context holds null in normal use. While a choice is open, every shared Knob below the provider asks `find` with
 * its lane name; a Knob that can be chosen is marked, and a click on it chooses instead of turning.
 */
import { createContext } from 'react';

export interface KnobChoice {
  /** The lane the knob stands for. */
  parameter: string;
  /** What a click does, for the tooltip and the accessible name. */
  label: string;
  /** Null: the knob is known, but cannot be chosen now, so it is not marked and turns as usual. */
  choose: (() => void) | null;
}

export interface KnobChooser {
  find: (key: string) => KnobChoice | null;
  /** A knob of this lane is on screen, until the returned function is called. Keeps its identity while a choice is open. */
  onPage: (parameter: string) => () => void;
}

export const KnobChooserContext = createContext<KnobChooser | null>(null);

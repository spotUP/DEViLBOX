/**
 * tingMaterials.ts - the one material table of Up Rough Ting: the cream box and its dark edition.
 *
 * Every drawn part takes its colour as a CSS custom property (`var(--ting-...)`), and each root of the panel sets the
 * properties with TING_MATERIALS. A property holds both sets as `light-dark(cream, dark)`; the browser picks one by the
 * `color-scheme` the theme store writes on the document (applyTheme in useThemeStore.ts), so a theme change needs no
 * remount and no switch. The accent, the green glass and the ink under the glass are the same in both sets.
 */
import type React from 'react';

/** [cream box, dark edition] */
export const TING_MATERIAL_SETS = {
  /** the plastic of the case */
  case: ['#e9e2d0', '#2e2f32'],
  /** the case in shade: the tab of a socket */
  caseShade: ['#ddd5bf', '#232427'],
  /** the cap of a key and of the fader */
  key: ['#ece6d6', '#3b3c40'],
  /** the painted plate and the pads */
  white: ['#f8f6f0', '#1f2022'],
  /** the print, and the parts of its colour: Play, knob Y, the strip of Sync and MIDI */
  ink: ['#0f4a3d', '#e9e2d0'],
  /** the crown of a knob of the ink's colour */
  inkCrown: ['#1b5c4d', '#f8f6f0'],
  /** the print on the ink's colour and on the accent */
  pale: ['#f8f6f0', '#141416'],
  /** a well of the case */
  well: ['#2b2a26', '#111113'],
  /** the brim and the crown of a plain knob */
  knob: ['#ebe7db', '#3b3c40'],
  knobCrown: ['#f8f6f0', '#4a4b50'],
  /** print in the accent's colour on the case: the dark case needs the accent's lighter crown to be read */
  accentPrint: ['#f4511e', '#ff6a36'],
  /** the lit edge of a cap */
  edge: ['#ffffff', '#8e9096'],
  /** the lit top edge of the case */
  lit: ['rgba(255,255,255,0.7)', 'rgba(255,255,255,0.1)'],
} as const;

type Material = keyof typeof TING_MATERIAL_SETS;
const property = (m: Material): string => `--ting-${m.replace(/[A-Z]/g, (c) => `-${c.toLowerCase()}`)}`;
const material = (m: Material): string => `var(${property(m)})`;

/** The style of a root of the panel: every material, both sets. */
export const TING_MATERIALS = Object.fromEntries(
  (Object.keys(TING_MATERIAL_SETS) as Material[]).map((m) => [property(m), `light-dark(${TING_MATERIAL_SETS[m].join(', ')})`]),
) as React.CSSProperties;

export const TING_CASE = material('case');
export const TING_CASE_SHADE = material('caseShade');
export const TING_KEY_COLOR = material('key');
export const TING_WHITE = material('white');
export const TING_DARK = material('ink');
export const TING_DARK_CROWN = material('inkCrown');
export const TING_PALE = material('pale');
export const TING_WELL = material('well');
export const TING_KNOB = material('knob');
export const TING_KNOB_CROWN = material('knobCrown');
export const TING_EDGE = material('edge');
export const TING_ACCENT_PRINT = material('accentPrint');
/** The faintest a print may be on a key or a pad and still be read (4.5:1 in both sets). */
export const TING_DIM = 0.8;
/** The shadow of the case as a box of the page. */
export const TING_CASE_SHADOW = `inset 0 1px 0 ${material('lit')}, inset 0 -3px 0 rgba(0,0,0,0.14), 0 2px 6px rgba(0,0,0,0.45)`;
export const TING_ACCENT = '#f4511e';
export const TING_ACCENT_CROWN = '#ff6a36';
export const TING_GLASS = '#3fc48f';
/** the ink of the display */
export const TING_INK = '#083327';

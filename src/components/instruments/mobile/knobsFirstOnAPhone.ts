/**
 * Which view an instrument editor opens with.
 *
 * Owner 2026-12-31: on a phone Odin2, the DX7, Helm, OB-Xf and Surge open with large knobs in section tabs, not
 * with the synth's own drawn editor. Their drawn editors are pictures of a desktop plugin, 1200 px wide and more:
 * on a 390 px screen a knob of the picture is a few millimetres across. The picture is not gone: the Hardware UI
 * switch in Options opens it, and its engine is fetched only then.
 *
 * Everywhere else (desktop, tablet) the editor opens as before.
 */
import type { SynthType } from '@typedefs/instrument';

/** The synths whose drawn editor is a desktop plugin's window. */
export const KNOBS_FIRST_ON_A_PHONE: ReadonlySet<SynthType> = new Set<SynthType>(['Odin2', 'DX7', 'Helm', 'OBXf', 'Surge']);

export function openingUIMode(synthType: SynthType, hardwareIsDefault: boolean, phone: boolean): 'simple' | 'hardware' {
  if (phone && KNOBS_FIRST_ON_A_PHONE.has(synthType)) return 'simple';
  return hardwareIsDefault ? 'hardware' : 'simple';
}

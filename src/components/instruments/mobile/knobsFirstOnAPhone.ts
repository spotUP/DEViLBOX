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
export function openingUIMode(hardwareIsDefault: boolean, pluginWindow: boolean, phone: boolean): 'simple' | 'hardware' {
  return hardwareIsDefault && !(phone && pluginWindow) ? 'hardware' : 'simple';
}

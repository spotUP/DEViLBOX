/**
 * vibeFirmwareControls.ts - which VIBE buttons and pads the loaded firmware uses, so the faceplate hides the rest
 * (owner 2026-12-17: hide and reflow). The used sets are measured by `tools/vibe-hub-check.ts --controls` (each control
 * pressed and held on a booted firmware, compared with an untouched run; a boot label counts too) into
 * vibeFirmwareFlags.json. A firmware with no measurement shows every control.
 */
import vibeFirmwareFlags from './vibeFirmwareFlags.json';

/** vibe.h enum vibe_button: SHIFT is a modifier, a press alone changes nothing, so the scan cannot see it */
const SHIFT = 6;

const FLAGS = vibeFirmwareFlags as Record<string, { buttons?: number[]; pads?: number[] }>;

/** A button is shown when the firmware labels it now, the scan saw it answer, it is SHIFT, or nothing was measured. */
export function vibeButtonShown(firmwareId: string, id: number, label = ''): boolean {
  const used = FLAGS[firmwareId]?.buttons;
  return !used || id === SHIFT || label.trim() !== '' || used.includes(id);
}

/** A pad is shown when the scan saw it answer, or nothing was measured. */
export function vibePadShown(firmwareId: string, pad: number): boolean {
  const used = FLAGS[firmwareId]?.pads;
  return !used || used.includes(pad);
}

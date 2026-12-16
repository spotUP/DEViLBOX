/**
 * followSIDHardware — the one place a SID engine learns whether SID Hardware
 * Output (USBSID-Pico over WebUSB / Web Serial, or ASID) is live.
 *
 * Calls onChange(true) when the manager has a connected device, onChange(false)
 * when it goes away, once with the current state at subscribe time, and only
 * on a real change after that. Engines route their register writes to the
 * board and mute their software output on true; undo both on false.
 */

import { getSIDHardwareManager } from './SIDHardwareManager';

type HardwareSource = Pick<ReturnType<typeof getSIDHardwareManager>, 'isActive' | 'onStatusChange'>;

export function followSIDHardware(
  onChange: (on: boolean) => void,
  source: HardwareSource = getSIDHardwareManager(),
): () => void {
  let on: boolean | null = null;
  const apply = (connected: boolean) => {
    if (connected === on) return;
    on = connected;
    onChange(connected);
  };
  apply(source.isActive);
  return source.onStatusChange((s) => apply(s.connected));
}

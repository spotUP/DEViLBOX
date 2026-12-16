/**
 * ASIDProtocol.ts
 *
 * ASID device detection. Message encoding lives in ASIDMidiTransport.ts.
 *
 * The earlier per-register builders here sent F0 2D 4D <reg> <val> F7. 0x4D is the
 * ASID stop command, so every register write told the receiver to stop playback.
 * They are removed; ASIDMidiTransport sends the real start (0x4C) and snapshot
 * (0x4E/0x50/0x51/0x52) messages.
 */

/**
 * Test if a MIDI device supports the ASID protocol.
 * Heuristic based on device name patterns: USBSID-Pico and TherapSID carry "SID" in the name.
 */
export function isASIDDevice(device: MIDIOutput): boolean {
  const name = device.name?.toLowerCase() || '';
  const patterns = ['usbsid', 'usb-sid', 'pico', 'therapsid', 'sid hardware', 'asid'];
  return patterns.some((pattern) => name.includes(pattern));
}

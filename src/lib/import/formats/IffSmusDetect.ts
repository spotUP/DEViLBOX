/** IFF SMUS score (Sonix, Appetizer, DeluxeMusic): FORM....SMUS, whatever the file is named. */
export const isIffSmusHeader = (b: Uint8Array): boolean =>
  b.length >= 12 && String.fromCharCode(...b.subarray(0, 4)) === 'FORM' && String.fromCharCode(...b.subarray(8, 12)) === 'SMUS';

/** The instrument names an IFF SMUS score asks for: its INS1 chunks (register, type, two data bytes, name). */
export function smusInstrumentNames(b: Uint8Array): string[] {
  if (!isIffSmusHeader(b)) return [];
  const view = new DataView(b.buffer, b.byteOffset, b.byteLength);
  const names = new Set<string>();
  for (let at = 12; at + 8 <= b.length;) {
    const size = view.getUint32(at + 4);
    if (String.fromCharCode(...b.subarray(at, at + 4)) === 'INS1') {
      const name = String.fromCharCode(...b.subarray(at + 12, at + 8 + size)).split('\0')[0].trim();
      if (name) names.add(name);
    }
    at += 8 + size + (size & 1);
  }
  return [...names];
}

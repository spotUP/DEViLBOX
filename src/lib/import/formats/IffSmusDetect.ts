/** IFF SMUS score (Sonix, Appetizer, DeluxeMusic): FORM....SMUS, whatever the file is named. */
export const isIffSmusHeader = (b: Uint8Array): boolean =>
  b.length >= 12 && String.fromCharCode(...b.subarray(0, 4)) === 'FORM' && String.fromCharCode(...b.subarray(8, 12)) === 'SMUS';

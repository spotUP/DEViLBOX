/** Ids from here up are the reserved negative ids (-256..-1); pads use 50000 + pad id. */
const FIRST_NEGATIVE = 0x10000 - 256;

/**
 * Instrument id of a composite key (ToneEngine.getInstrumentKey: id in the upper 16 bits, channel in the lower).
 * Never shift by hand: `>>> 16` loses the create dialog's -1, `>> 16` loses the pads' 50000.
 */
export function instrumentIdFromKey(key: number): number {
  const id = key >>> 16;
  return id >= FIRST_NEGATIVE ? id - 0x10000 : id;
}

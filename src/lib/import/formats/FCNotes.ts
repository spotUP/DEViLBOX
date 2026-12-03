/** Future Composer note helpers shared by the parser and soundedGridNote (no parser weight in the engine). */

/**
 * Convert an FC period table index to an XM note number.
 *
 * Mirrors FlodJS FCPlayer.process exactly:
 *   periodIdx = (frqTranspose_unsigned + fcNote + seqTranspose) & 0x7F
 *   xmNote    = periodIdx + 1 (FC index 0=sub-bass, index 12=856=C-1=XM13, index 24=428=C-2=XM25)
 *
 * Derivation (createSamplerInstrument uses baseNote:'C3'=XM37, sampleRate=8287 Hz):
 *   - FC period index 12 → period 856 → Amiga C-1 = XM note 13 → formula: 12+1=13 ✓
 *   - FC period index 36 → period 214 → Amiga C-3 = XM note 37 → formula: 36+1=37 ✓
 *   - Playback rate check: 8287 * 2^((13-37)/12) = 8287/16 ≈ 2072 Hz = 3546895/(856*2) ✓
 *
 * frqTranspose MUST be the raw unsigned byte value (0-255) from the freq macro,
 * NOT sign-extended. In FlodJS all bytes are read unsigned, so the & 0x7F wrap
 * handles the full range including "negative" offsets stored as 0x80-0xFF.
 */
/**
 * Convert FC period table index to XM note number via actual Amiga period lookup.
 * The FC period table is non-linear (indices 48-59 are padding, 60+ wrap),
 * so we look up the actual period and convert to semitones.
 */
export function fcPeriodIdxToXM(periodIdx: number): number {
  const idx = periodIdx & 0x7F;
  const period = idx < FC_PERIODS.length ? FC_PERIODS[idx] : 113;
  // Convert Amiga period → XM note: note = 12 * log2(3424/period) + 1
  // FC index 0 (period 1712) → C-1 (note 13), index 12 (856) → C-2 (note 25),
  // index 24 (428) → C-3 (note 37), index 36 (214) → C-4 (note 49)
  const p = Math.max(113, Math.min(3424, period));
  const note = Math.round(12 * Math.log2(3424 / p)) + 1;
  return Math.max(1, Math.min(96, note));
}

// ── FC Period Table (from FlodJS FCPlayer) ────────────────────────────────
// Index 0-47: octaves 0-3, then padding to 59, then octaves -1 to 3 again

export const FC_PERIODS = [
  1712, 1616, 1524, 1440, 1356, 1280, 1208, 1140, 1076, 1016,  960,  906,
   856,  808,  762,  720,  678,  640,  604,  570,  538,  508,  480,  453,
   428,  404,  381,  360,  339,  320,  302,  285,  269,  254,  240,  226,
   214,  202,  190,  180,  170,  160,  151,  143,  135,  127,  120,  113,
   113,  113,  113,  113,  113,  113,  113,  113,  113,  113,  113,  113,
  3424, 3232, 3048, 2880, 2712, 2560, 2416, 2280, 2152, 2032, 1920, 1812,
  1712, 1616, 1524, 1440, 1356, 1280, 1208, 1140, 1076, 1016,  960,  906,
   856,  808,  762,  720,  678,  640,  604,  570,  538,  508,  480,  453,
   428,  404,  381,  360,  339,  320,  302,  285,  269,  254,  240,  226,
   214,  202,  190,  180,  170,  160,  151,  143,  135,  127,  120,  113,
   113,  113,  113,  113,  113,  113,  113,  113,  113,  113,  113,  113,
];

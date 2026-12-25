/**
 * The D-50's own patch: 448 bytes, seven blocks of 64 in the order of the machine's memory. It is the whole
 * description of the sound. The byte meanings and ranges are Roland's (MIDI implementation), listed in
 * thoughts/shared/research/d50-parameter-audit-2026-12-24.md; d50-wasm turns the bytes into sound.
 *
 * An instrument stores its patch in `parameters`: `b0` to `b447` hold the bytes that differ from D50_INIT_PATCH.
 */

export const D50_PATCH_BYTES = 448;
/** Where each block starts. */
export const D50_BLOCK = {
  upperPartial1: 0, upperPartial2: 64, upperCommon: 128,
  lowerPartial1: 192, lowerPartial2: 256, lowerCommon: 320, patch: 384,
} as const;

const PARTIALS = [D50_BLOCK.upperPartial1, D50_BLOCK.upperPartial2, D50_BLOCK.lowerPartial1, D50_BLOCK.lowerPartial2];
const COMMONS = [D50_BLOCK.upperCommon, D50_BLOCK.lowerCommon];

/** The parameter key of a patch byte, and back (undefined for any other key). */
export const d50ByteKey = (position: number): string => `b${position}`;
function d50BytePosition(key: string): number | undefined {
  const position = /^b(\d{1,3})$/.exec(key)?.[1];
  return position !== undefined && Number(position) < D50_PATCH_BYTES ? Number(position) : undefined;
}

type ByteWrite = [position: number, value: number];
const scaled = (positions: number[], max: number) => (value: number): ByteWrite[] =>
  positions.map((p) => [p, Math.round(Math.max(0, Math.min(1, value)) * max)]);
const partials = (blocks: number[], byte: number) => blocks.map((b) => b + byte);

/**
 * The knobs (0 to 1) of songs saved before the D-50 had its own engine. Only their volume was ever heard; the others
 * now set the byte their name stands for. Volume is not a patch byte (D50Synth keeps it).
 */
const OLD_KNOBS: Record<string, (value: number) => ByteWrite[]> = {
  upper_level: scaled(partials(PARTIALS.slice(0, 2), 35), 100),
  lower_level: scaled(partials(PARTIALS.slice(2), 35), 100),
  upper_detune: scaled([D50_BLOCK.patch + 24], 100),
  lower_detune: scaled([D50_BLOCK.patch + 25], 100),
  cutoff: scaled(partials(PARTIALS, 13), 100),
  resonance: scaled(partials(PARTIALS, 14), 30),
  chorus: scaled(partials(COMMONS, 45), 100),
  reverb: scaled([D50_BLOCK.patch + 31], 100),
};

/** The patch bytes one stored parameter sets; none for a key that is not part of the patch. */
export function d50ByteWrites(key: string, value: number): ByteWrite[] {
  const position = d50BytePosition(key);
  if (position !== undefined) return [[position, Math.max(0, Math.min(127, Math.round(value)))]];
  return Object.hasOwn(OLD_KNOBS, key) ? OLD_KNOBS[key](value) : [];
}

/** The stored parameters with the knobs of an older song turned into the bytes they stand for; a stored byte wins. */
export function d50WithoutOldKnobs<T>(stored: Record<string, T | number>): Record<string, T | number> {
  const old = Object.keys(OLD_KNOBS).filter((key) => key in stored);
  if (!old.length) return stored;
  const next = { ...stored };
  for (const key of old) {
    delete next[key];
    for (const [position, byte] of OLD_KNOBS[key](Number(stored[key]))) next[d50ByteKey(position)] = stored[d50ByteKey(position)] ?? byte;
  }
  return next;
}

/** An older song's knob or controller lane (`cutoff`) turned to `value`: the bytes it stands for, over what is stored. */
export function d50WithOldKnob(stored: unknown, key: string, value: number): Record<string, unknown> {
  const bytes = Object.fromEntries(d50ByteWrites(key, value).map(([position, byte]) => [d50ByteKey(position), byte]));
  return { ...d50WithoutOldKnobs((stored ?? {}) as Record<string, unknown>), ...bytes };
}

function block(values: Record<number, number>): number[] {
  return Array.from({ length: 64 }, (_, i) => values[i] ?? 0);
}

/**
 * A synthesized sawtooth (1) or square (0) partial, `fine` cents either side of 50. The D-50's sawtooth plays an octave
 * above its square at the same Pitch Coarse, so the sawtooth stands at 24 and the square at 36 to play the key's pitch.
 */
const partial = (wave: 0 | 1, fine: number) => block({
  0: wave ? 24 : 36, 1: fine, 2: 11, 5: 1, 6: wave, 9: 7, 12: 7,                                  // pitch and waveform
  13: 70, 14: 9, 15: 5, 16: 64, 17: 7, 18: 25, 19: 40,                                // filter
  22: 0, 23: 55, 24: 60, 25: 60, 26: 50, 27: 100, 28: 60, 29: 40, 30: 40, 34: 7,      // its envelope
  35: 80, 36: 60, 37: 64, 38: 12,                                                     // level
  39: 5, 40: 50, 41: 60, 42: 60, 43: 45, 44: 100, 45: 90, 46: 80, 47: 80, 53: 7,      // its envelope
});
const common = block({
  17: 50, 18: 50, 19: 50, 20: 50, 21: 50, 23: 30,                                     // pitch envelope flat, lever
  26: 60, 30: 60, 34: 60, 38: 12, 41: 12, 43: 50, 44: 50, 45: 30, 46: 3, 47: 50,      // LFO rates, equalizer, chorus
});

/**
 * The starting sound: Dual, sawtooths above and squares below, no PCM waves, so it sounds without Roland's ROMs.
 * Made for DEViLBOX, not a Roland factory patch; the values the old knobs reach stand at the old knobs' defaults.
 */
export const D50_INIT_PATCH: Uint8Array = Uint8Array.from([
  ...partial(1, 46), ...partial(1, 54), ...common,
  ...partial(0, 47), ...partial(0, 53), ...common,
  ...block({ 18: 1, 19: 24, 22: 24, 23: 24, 24: 50, 25: 50, 26: 2, 27: 12, 31: 40, 32: 100, 33: 50 }),
]);

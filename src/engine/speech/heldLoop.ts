/** What every synth shares that sings from rendered buffers: the loop of a held vowel, and the times of its keys. */

/** Time constant of the glide between two joined notes. */
export const GLIDE_SEC = 0.06;
export const FADE_SEC = 0.05;
/** One source goes over into the next in this time, without a click. */
export const CROSS_SEC = 0.008;
/** How long the words wait after a key up for the next key. */
export const CARRY_ON_SEC = 0.08;

/** In samples: the shortest loop, how much of the wave is compared at its ends, and the step between the starts tried. */
export interface LoopSearch { least: number; match: number; step: number }

/** The loop inside `from` to `to` whose ends fit best, so that it turns without a click. */
export function bestLoop(wave: Float32Array, from: number, to: number, { least: shortest, match, step }: LoopSearch): [number, number] | null {
  let best: [number, number] | null = null;
  let least = Infinity;
  for (let start = from; start + shortest + match < to; start += step) {
    for (let end = start + shortest; end + match < to; end++) {
      let off = 0;
      for (let i = 0; i < match && off < least; i++) off += Math.abs(wave[start + i] - wave[end + i]);
      if (off < least) { least = off; best = [start, end]; }
    }
  }
  return best;
}

/** How the hits of a drum machine are rendered ahead of time; one HitPlan per machine, in its package. */

/** One rendered sound: a voice, or a pair that sounds different when struck together */
export interface HitSpec {
  /** The voices as bits, in the machine's own order (its lemus_strikes) */
  bits: number;
  /** The MIDI note of each voice */
  notes: readonly number[];
  /** Keys of the controls that change its sound. All other controls stay at their defaults while it is rendered. */
  controls: readonly string[];
  /** How many different strikes are kept, played in turn: noise and free-running oscillators never strike twice the same */
  variants: number;
  /** The longest it may ring, seconds */
  seconds: number;
  /** The machine's ROM (its lemus_set_rom index) that holds this sound: without it there is nothing to render */
  rom?: number;
}

export interface HitPlan {
  /** Count of voices; their bits are 0 .. voices - 1 */
  voices: number;
  /** Machines with two loudnesses: the bit of a strike that takes layer 1. Absent: strikes carry a velocity in their top byte. */
  accentBit?: number;
  /** The layers, softest first: the velocities at which every hit is rendered. A strike between two takes the nearer one, scaled. */
  velocities: readonly number[];
  /** Layers a song start waits for and a turned knob renders first. Absent: all. */
  first?: readonly number[];
  /** Velocities of a song's plain and accented notes */
  song: readonly [number, number];
  /** Two channels, one after the other in the samples */
  stereo?: true;
  /** Its first strikes at the defaults are in public/lemus/hits (tools/render-lemus-hits.ts) */
  shipped?: true;
  /** Controls that change the layers above the first only */
  accentControls: readonly string[];
  /** Pairs first, then every voice */
  hits: readonly HitSpec[];
  /** '<old voice>><new voice>': the time constant in seconds with which a ringing voice gives way to a new strike. Not named: it rings on. */
  fades: Readonly<Record<string, number>>;
}

export interface HitJob {
  /** One value per control of the machine */
  values: readonly number[];
  notes: readonly number[];
  velocity: number;
  seconds: number;
  /** Bits of the voices, for their gains */
  bits: number;
  stereo?: true;
}

export interface RenderedHit {
  samples: Float32Array<ArrayBuffer>;
  /** lemus_hit_gain of each voice as it was rendered */
  gains: number[];
  /** The root of its energy, to scale it for a velocity between two layers */
  loudness: number;
}

/** The engine module as the renderer uses it (lemus-wasm/src/lemus_abi.h) */
export interface HitModule {
  _lemus_set_param(index: number, value: number): void;
  _lemus_note_on(note: number, velocity: number): void;
  _lemus_process(input: number, left: number, right: number, frames: number): void;
  _lemus_hit_gain(voice: number): number;
  HEAPF32: Float32Array;
}

const BLOCK = 128;
/** A hit ends where it stays this far under its peak (-80 dB) */
const FLOOR = 1e-4;

const peakOf = (x: Float32Array): number => {
  let peak = 0;
  for (const v of x) peak = Math.max(peak, Math.abs(v));
  return peak;
};

/**
 * One strike of the live engine, recorded: the module runs as it does in the audio thread, so what comes out is what it would
 * have played. `left` and `right` are buffers of 128 frames in the module.
 */
export function renderHit(m: HitModule, job: HitJob, rate: number, left: number, right: number): RenderedHit {
  job.values.forEach((value, index) => m._lemus_set_param(index, value));
  const sides = job.stereo ? [left, right] : [left];
  const block = (): Float32Array[] => {
    m._lemus_process(0, left, right, BLOCK);
    return sides.map((at) => m.HEAPF32.subarray(at >> 2, (at >> 2) + BLOCK));
  };
  const loudest = (x: Float32Array[]): number => Math.max(...x.map(peakOf));
  // The strike before rings out and moved controls settle
  for (let i = 0, quiet = 0; i < (4 * rate) / BLOCK && quiet < (0.03 * rate) / BLOCK; i++) quiet = loudest(block()) < 1e-6 ? quiet + 1 : 0;

  for (const note of job.notes) m._lemus_note_on(note, job.velocity);
  const longest = Math.ceil((job.seconds * rate) / BLOCK) * BLOCK;
  const out = sides.map(() => new Float32Array(longest));
  const hold = Math.ceil((0.06 * rate) / BLOCK);
  let at = 0, peak = 0, quiet = 0;
  while (at < longest && quiet < hold) {
    const x = block();
    x.forEach((side, i) => out[i].set(side, at));
    at += BLOCK;
    const now = loudest(x);
    peak = Math.max(peak, now);
    quiet = now <= Math.max(peak * FLOOR, 1e-7) ? quiet + 1 : 0;
  }
  const length = Math.max(BLOCK, at - (quiet === hold ? (hold - 1) * BLOCK : 0));
  const samples = new Float32Array(length * sides.length);
  let energy = 0;
  out.forEach((side, i) => {
    for (let k = 0; k < BLOCK; k++) side[length - 1 - k] *= k / BLOCK;
    samples.set(side.subarray(0, length), i * length);
  });
  for (const v of samples) energy += v * v;
  const gains: number[] = [];
  for (let voice = 0; voice < 16; voice++) if ((job.bits >> voice) & 1) gains.push(m._lemus_hit_gain(voice));
  return { samples, gains, loudness: Math.sqrt(energy) };
}

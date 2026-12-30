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
}

export interface HitPlan {
  /** Count of voices; their bits are 0 .. voices - 1 */
  voices: number;
  accentBit: number;
  /** Velocities of a plain and an accented strike */
  velocities: readonly [number, number];
  /** Controls that change accented strikes only */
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
}

export interface RenderedHit {
  samples: Float32Array<ArrayBuffer>;
  /** lemus_hit_gain of each voice as it was rendered */
  gains: number[];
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
  const block = (): Float32Array => {
    m._lemus_process(0, left, right, BLOCK);
    return m.HEAPF32.subarray(left >> 2, (left >> 2) + BLOCK);
  };
  // The strike before rings out and moved controls settle
  for (let i = 0, quiet = 0; i < (4 * rate) / BLOCK && quiet < (0.03 * rate) / BLOCK; i++) quiet = peakOf(block()) < 1e-6 ? quiet + 1 : 0;

  for (const note of job.notes) m._lemus_note_on(note, job.velocity);
  const out = new Float32Array(Math.ceil((job.seconds * rate) / BLOCK) * BLOCK);
  const hold = Math.ceil((0.06 * rate) / BLOCK);
  let at = 0, peak = 0, quiet = 0;
  while (at < out.length && quiet < hold) {
    const x = block();
    out.set(x, at);
    at += BLOCK;
    const now = peakOf(x);
    peak = Math.max(peak, now);
    quiet = now <= Math.max(peak * FLOOR, 1e-7) ? quiet + 1 : 0;
  }
  const samples = out.slice(0, Math.max(BLOCK, at - (quiet === hold ? (hold - 1) * BLOCK : 0)));
  for (let i = 0; i < BLOCK; i++) samples[samples.length - 1 - i] *= i / BLOCK;
  const gains: number[] = [];
  for (let voice = 0; voice < 16; voice++) if ((job.bits >> voice) & 1) gains.push(m._lemus_hit_gain(voice));
  return { samples, gains };
}

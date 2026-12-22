/**
 * How late an effect's output is, for the mixer's delay compensation.
 *
 * Only values the effect documents and a test measures are listed
 * (__tests__/effectLatency.test.ts). Everything else is unknown: the mixer
 * says so and does not compensate for it.
 */
import type { EffectConfig } from '@typedefs/instrument';

/** Lookahead of the MultibandLimiter's WASM bands, in samples. */
const MULTIBAND_LIMITER_SAMPLES = 64;
const LIMITER_DEFAULT_LOOKAHEAD_MS = 5;
/** The limiter's delay line holds 1 to 4800 samples (LimiterWASM.cpp). */
const LIMITER_MAX_SAMPLES = 4800;

/** Web Audio effects whose direct sound measures zero samples late. */
export const ZERO_LATENCY_EFFECTS: readonly string[] = ['EQ3', 'Filter', 'AutoFilter', 'AutoPanner', 'Tremolo', 'StereoWidener', 'Chorus', 'Phaser', 'FeedbackDelay', 'PingPongDelay'];

/** Seconds, or null when nobody has measured it. */
export function effectLatencySec(fx: Pick<EffectConfig, 'type' | 'wet' | 'parameters'>, sampleRate: number): number | null {
  if (ZERO_LATENCY_EFFECTS.includes(fx.type)) return 0;
  // Part-dry, these two have no single latency: the dry share is on time.
  if (fx.wet < 100) return null;
  if (fx.type === 'Limiter') {
    const ms = Number(fx.parameters?.lookahead ?? LIMITER_DEFAULT_LOOKAHEAD_MS);
    return Number.isFinite(ms) ? Math.min(LIMITER_MAX_SAMPLES, Math.max(1, Math.floor((ms / 1000) * sampleRate))) / sampleRate : null;
  }
  if (fx.type === 'MultibandLimiter') return MULTIBAND_LIMITER_SAMPLES / sampleRate;
  return null;
}

/** The enabled effects' summed latency; `unknown` when any of them has none listed (counted as zero). */
export function chainLatency(chain: readonly EffectConfig[], sampleRate: number): { seconds: number; unknown: boolean } {
  let seconds = 0;
  let unknown = false;
  for (const fx of chain) {
    if (!fx.enabled) continue;
    const l = effectLatencySec(fx, sampleRate);
    if (l === null) unknown = true;
    else seconds += l;
  }
  return { seconds, unknown };
}

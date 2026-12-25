/**
 * Devil Fish mode for the SID 303: the parts of Robin Whittle's TB-303 modification that one SID voice and
 * GoatTracker's per-frame table programs can really do. It post-processes the patch compileSid303 built, so
 * a set without `devilFish` compiles exactly as before (LMan's Acid bytes).
 *
 * Done on the chip:
 *   - separate Normal Decay (the Decay knob) and Accent Decay: the accent instruments get their own filter program;
 *   - Accent Sweep with Fast / Normal / Slow speed: the accent's cutoff RISES for 1 / 3 / 8 frames to a higher
 *     peak before it decays (the plain 303 accent starts at its peak);
 *   - Soft Attack: SID attack nibble on the normal instruments, accents keep attack 0;
 *   - Filter Modulation: a cutoff raise of `depth` at the note start that fades over FM_FRAMES frames. Not the Devil
 *     Fish's audio-rate filter FM: GoatTracker writes $D416 once a frame, and alternating it chops the note at 25 Hz.
 * Not done, because the chip or the player cannot (measurements in sid303DevilFish.test.ts and
 * thoughts/shared/research/2026-12-14-sid303-devilfish-results.md): overdrive into the filter, filter tracking,
 * muffler, accent sweep that builds up over consecutive accents.
 */
import { cutoffRows, sid303BaseRegister, sid303CutoffCurve, sid303DecayMs, sid303DepthRegisters, type Sid303Config, type Sid303Patch, type Sid303Rows, type SidChipModel } from './sid303';

export type DevilFishSweepSpeed = 'fast' | 'normal' | 'slow';
export const DEVILFISH_SWEEP_SPEEDS: readonly DevilFishSweepSpeed[] = ['fast', 'normal', 'slow'];

/** Knobs 0..1. accentDecay uses the Decay law (20 ms .. 2 s); accentSweep is 0..128 cutoff registers on top of the accent peak. */
export interface DevilFishConfig {
  accentDecay: number;
  accentSweep: number;
  sweepSpeed: DevilFishSweepSpeed;
  /** Sweep Speed was chosen by hand. Flat sets (303F) stored a speed the player never used, so without this mark they
   *  keep the sound they were saved with: the accent peak at once. Baked sets (303L) always rise. */
  sweepRise?: boolean;
  softAttack: number;
  filterFm: number;
  /** DevilSID (engine 2) Accent Soft Attack 0..1 in 15 steps, absent = the chip default (15 ms): register ACCENT_SMOOTH, the
   *  rise time of the accent capacitor, 1.5 ms .. 150 ms (devilFishAccentSmoothMs). Other engines ignore it. */
  accentSoftAttack?: number;
}
export type DevilFishKnobKey = 'accentDecay' | 'accentSweep' | 'softAttack' | 'filterFm';
export const DEVILFISH_KNOB_KEYS: readonly DevilFishKnobKey[] = ['accentDecay', 'accentSweep', 'softAttack', 'filterFm'];

/** Switching the mode on changes nothing audible until a knob moves, except the accent decay, which the Devil Fish makes longer than the normal one. */
export const DEFAULT_DEVILFISH: DevilFishConfig = { accentDecay: 0.5, accentSweep: 0.25, sweepSpeed: 'normal', softAttack: 0, filterFm: 0 };

/** The Sweep Speed a set really plays, undefined for a flat set where it was never chosen (see sweepRise). */
export const playedSweepSpeed = (cfg: Sid303Config, df: DevilFishConfig): DevilFishSweepSpeed | undefined => (cfg.flat && !df.sweepRise ? undefined : df.sweepSpeed);

/** Time the accent's cutoff rises before its peak. Slow is longer than anything a 303 does, as on the Devil Fish. */
export const DEVILFISH_SWEEP_MS: Record<DevilFishSweepSpeed, number> = { fast: 20, normal: 60, slow: 160 };
/** Soft Attack 0..1 to the SID attack nibble 0..9 (2 ms .. 250 ms). Above 9 the note is over before the attack ends at tempo 6. */
export const devilFishAttackNibble = (softAttack: number) => Math.round(Math.max(0, Math.min(1, softAttack)) * 9);
/** Accent Soft Attack in the one hex digit the 303D name has room for (0..15). */
export const devilFishAccentSoftSteps = (v: number) => Math.round(Math.max(0, Math.min(1, v)) * 15);
/** Accent Soft Attack 0..1 to ms, 1.5 ms * 100^v: the knob centre is the chip's own default of 15 ms. */
export const devilFishAccentSmoothMs = (v: number) => 1.5 * Math.pow(100, Math.max(0, Math.min(1, v)));
/** Filter Modulation depth in cutoff registers each side of the envelope. */
export const devilFishFmRegisters = (filterFm: number) => Math.round(Math.max(0, Math.min(1, filterFm)) * 32);
/** Frames the modulation raise takes to fade out from the note start. */
const FM_FRAMES = 30;

const clampReg = (v: number) => Math.max(0, Math.min(255, Math.round(v)));

/** Accent cutoff per frame: rise from the plain accent peak (`start`) by `sweep` registers over the sweep time, then `decayCurve` (which starts at the raised peak). */
export function devilFishAccentCurve(decayCurve: number[], start: number, sweep: number, speed: DevilFishSweepSpeed, fps: number): number[] {
  if (sweep <= 0) return decayCurve;
  const frames = Math.max(1, Math.round((DEVILFISH_SWEEP_MS[speed] * fps) / 1000));
  return [...Array.from({ length: frames }, (_, f) => clampReg(start + (sweep * f) / frames)), ...decayCurve];
}

/**
 * Register-rate stand-in for the Devil Fish filter FM: the cutoff is raised by `depth` at the note start and the
 * raise fades out linearly over FM_FRAMES frames, on top of the plain curve. No per-frame alternation: GoatTracker
 * writes $D416 once a frame, so any +/- swing is a 25 Hz square on the cutoff; at full resonance it chopped the
 * note (the -depth frames clamped a dark cutoff to 0, every other frame).
 */
export function devilFishModulate(curve: number[], depth: number): number[] {
  if (depth <= 0) return curve;
  const rest = curve[curve.length - 1];
  const out = Array.from({ length: Math.max(curve.length, FM_FRAMES) }, (_, f) => clampReg((curve[f] ?? rest) + Math.max(0, depth * (1 - f / FM_FRAMES))));
  out.push(rest); // the program ends on the unmodulated resting cutoff
  return out;
}

/** The compiled patch with the Devil Fish filter programs and attack. `patch` is what compileSid303 built for `cfg`. */
export function applyDevilFish(patch: Sid303Patch, cfg: Sid303Config, df: DevilFishConfig, fps: number, model: SidChipModel = 1): Sid303Patch {
  // DevilSID (patch.devil): the chip's own envelope does Env Mod, Accent and Accent Decay; adding them here doubled the sweep.
  const hw = !!patch.devil;
  const base = sid303BaseRegister(cfg.cutoff), depth = hw ? 0 : sid303DepthRegisters(cfg.envMod), accentDepth = hw ? 0 : sid303DepthRegisters(cfg.accent);
  const sweep = sid303DepthRegisters(df.accentSweep), fm = devilFishFmRegisters(df.filterFm);
  const head = patch.voices[0].filter; // row 0: low pass + resonance and routing
  const program = (values: number[]): Sid303Rows => {
    const left = [head.left[0]], right = [head.right[0]];
    cutoffRows(devilFishModulate(values, fm), left, right);
    return { left, right };
  };
  const normal = program(sid303CutoffCurve(base, depth, sid303DecayMs(cfg.decay), fps, undefined, model));
  const accent = program(devilFishAccentCurve(
    sid303CutoffCurve(base, depth, sid303DecayMs(df.accentDecay), fps, accentDepth + sweep, model),
    base + depth + accentDepth, sweep, df.sweepSpeed, fps,
  ));
  const attack = devilFishAttackNibble(df.softAttack) << 4;
  const voices = patch.voices.map((v, i) => (i % 2 ? { ...v, filter: accent } : { ...v, ad: attack | (v.ad & 0x0f), filter: normal })) as Sid303Patch['voices'];
  return { ...patch, voices };
}

/** Flat set: the Devil Fish filter knobs run in the player envelope (sid303LiveEnvelope); only Soft Attack stays, on the normal voices. */
export function withDevilFishAttack(patch: Sid303Patch, df: DevilFishConfig): Sid303Patch {
  const attack = devilFishAttackNibble(df.softAttack) << 4;
  const voices = patch.voices.map((v, i) => (i % 2 ? v : { ...v, ad: attack | (v.ad & 0x0f) })) as Sid303Patch['voices'];
  return { ...patch, voices };
}

const hex2 = (v: number) => Math.round(Math.max(0, Math.min(1, v)) * 255).toString(16).toUpperCase().padStart(2, '0');
/** Speed digit 0-2, 3-5 when the speed was chosen (sweepRise). */
/** Devil Fish knobs as the name of the third instrument: "303D aassttffv" (accent decay, sweep, soft attack, filter modulation, speed). */
// Accent Soft Attack: one trailing hex digit, left off when absent, so older names read back unchanged (15 characters at most).
export const devilFishName = (df: DevilFishConfig) => `303D ${DEVILFISH_KNOB_KEYS.map(k => hex2(df[k])).join('')}${DEVILFISH_SWEEP_SPEEDS.indexOf(df.sweepSpeed) + (df.sweepRise ? 3 : 0)}${df.accentSoftAttack === undefined ? '' : devilFishAccentSoftSteps(df.accentSoftAttack).toString(16).toUpperCase()}`;
export function parseDevilFishName(name: string | undefined): DevilFishConfig | undefined {
  const m = /^303D ([0-9A-F]{8})([0-5])([0-9A-F]?)$/.exec(name ?? '');
  if (!m) return undefined;
  const [accentDecay, accentSweep, softAttack, filterFm] = m[1].match(/../g)!.map(h => parseInt(h, 16) / 255);
  const df: DevilFishConfig = { accentDecay, accentSweep, softAttack, filterFm, sweepSpeed: DEVILFISH_SWEEP_SPEEDS[Number(m[2]) % 3] };
  if (Number(m[2]) > 2) df.sweepRise = true;
  if (m[3]) df.accentSoftAttack = parseInt(m[3], 16) / 15;
  return df;
}

/** Starting points, tuned by register trace and level, not against Devil Fish hardware. */
export const DEVILFISH_PRESETS: ReadonlyArray<{ name: string; knobs: Partial<Omit<Sid303Config, 'devilFish'>>; devilFish: DevilFishConfig }> = [
  { name: 'Devil Fish Classic', knobs: { cutoff: 8 / 255, resonance: 1, envMod: 0.3, decay: 0.35, accent: 0.3 }, devilFish: { accentDecay: 0.55, accentSweep: 0.3, sweepSpeed: 'normal', softAttack: 0, filterFm: 0 } },
  { name: 'Deep Devil Fish', knobs: { cutoff: 0, resonance: 0.6, envMod: 0.12, decay: 0.5, accent: 0.2 }, devilFish: { accentDecay: 0.7, accentSweep: 0.15, sweepSpeed: 'slow', softAttack: 0.35, filterFm: 0 } },
  { name: 'Rubber Squelch', knobs: { cutoff: 4 / 255, resonance: 1, envMod: 0.45, decay: 0.25, accent: 0.25 }, devilFish: { accentDecay: 0.3, accentSweep: 0.4, sweepSpeed: 'fast', softAttack: 0, filterFm: 0 } },
  { name: 'Screaming Devil Fish', knobs: { cutoff: 40 / 255, resonance: 1, envMod: 0.6, decay: 0.45, accent: 0.6 }, devilFish: { accentDecay: 0.75, accentSweep: 0.8, sweepSpeed: 'slow', softAttack: 0, filterFm: 0 } },
  { name: 'Long Accent Sweep', knobs: { cutoff: 6 / 255, resonance: 1, envMod: 0.2, decay: 0.3, accent: 0.4 }, devilFish: { accentDecay: 0.9, accentSweep: 0.6, sweepSpeed: 'slow', softAttack: 0.1, filterFm: 0 } },
  { name: 'Experimental Devil Fish', knobs: { cutoff: 24 / 255, resonance: 1, envMod: 0.4, decay: 0.6, accent: 0.4 }, devilFish: { accentDecay: 0.6, accentSweep: 0.5, sweepSpeed: 'normal', softAttack: 0.2, filterFm: 0.5 } },
];

/**
 * SID 303: a TB-303 voice on one SID voice, as GoatTracker instruments + table programs.
 *
 * This is a patch compiler, not a player. The vendored GoatTracker playroutine (WASM)
 * plays the result, so it also lives in saved .sng files and exported .sid files.
 * Parameter laws follow DB303 (docs/SYNTH_TB303.md); the cutoff register curves were
 * measured per chip model through reSID (thoughts/shared/plans/2026-12-14-sid-303-and-dub-siren.md).
 *
 * Four instruments in consecutive slots (the SID has no velocity and one filter per chip):
 *   +0 normal, +1 accent, +2 normal held, +3 accent held.
 *
 * The technique is LMan's, read from his GoatTracker source
 * (public/data/songs/goat-tracker-ultra/LMan/$3LMan-SID-Chip-Club-Menu.sng, instruments 02 "Acid"
 * and 08 "Acid Accent"; analysis in thoughts/shared/research/2026-12-14-sid303-lman-deep.md):
 *   - every note runs a filter envelope: fast fall to about half depth, slow fall, then the base;
 *   - an accent is a higher filter peak only, the amplitude envelope is the same;
 *   - the gate stays up (AD $00 SR $E4) into the next note. Unlike LMan there is no hard restart
 *     (gatetimer $41, not $02) and the first wave is the note's own wave with gate ($21 / $41), not the
 *     test bit ($09): LMan's gate-off two frames early plus the test-bit frame left notes silent for
 *     ~60 ms of each 120 ms step at tempo 6, so they sounded cut off;
 *   - a slide is tone portamento (command 3) on the slid-to note: GoatTracker then does not restart
 *     the filter program, like the 303.
 * "Held" differs from the plain instrument only when Gate Length is below full: it has no
 * gate-off row, for the note before a slide.
 */
import { createGoatTrackerAdapter, writeGTInstrumentName } from './gtDesignerAdapter';
import { planKnobBake, placeKnobPrograms, type KnobBakeCell, type KnobBakePlan } from './sid303KnobExport';
import { useGTUltraStore, isGTInstrumentEmpty, takePatternEdit } from '@/stores/useGTUltraStore';
import { useSettingsStore } from '@/stores/useSettingsStore';
import { useInstrumentStore } from '@/stores/useInstrumentStore';
import { sidModelIndexFor } from '@/lib/sid/SIDHeaderParser';
import { planSid303Slides, sid303SlideFrames } from './sid303Slides';
import { applyDevilFish, withDevilFishAttack, devilFishFmRegisters, devilFishAccentSmoothMs, devilFishName, parseDevilFishName, DEVILFISH_SWEEP_MS, type DevilFishConfig } from './sid303DevilFish';
import { acidName, applyAcid, parseAcidName, type AcidConfig } from './sid303AcidModes';

/** All values 0..1, same normalisation as the DB303 knobs. */
export interface Sid303Config {
  waveform: 'saw' | 'square';
  cutoff: number;
  resonance: number;
  envMod: number;
  decay: number;
  accent: number;
  slideTime: number;
  gateLength: number;
  /** Devil Fish mode (sid303DevilFish.ts). Absent = the plain 303. */
  devilFish?: DevilFishConfig;
  /** Acid mode: squelch and scream shaping (sid303AcidModes.ts). Absent = the plain 303. */
  acid?: AcidConfig;
  /** Original 303 gate and slide (Zabutom): gate drops half a step before each new note, stays up into a slid note,
   *  and a note entered with no instrument slides. Absent = the LMan gate (Gate Length knob). See SID303_ORIGINAL_GATETIMER. */
  original?: boolean;
  /** Accent Volume (0..1, absent or 0 = off): normal notes sustain lower by round(value * 14) SID sustain steps, accents
   *  keep sustain E. Off leaves every byte as before. See withAccentVolume. */
  accentVolume?: number;
  /** DevilSID (engine 2) filter type, register FILT_TYPE: 0 SID3, 1 non-linear state variable, 2 transistor ladder,
   *  3 diode ladder. Absent = DEVILSID_DEFAULT_FILTER_TYPE (owner decision O4). Other engines ignore it. */
  filterType?: DevilsidFilterType;
  /** DevilSID (engine 2) Filter Tracking (0..1 in 15 steps, absent = 0): register KEY_TRACK, cutoff follows the note
   *  by up to one octave per octave. Other engines ignore it. */
  filterTracking?: number;
  /** DevilSID (engine 2) Filter Drive (0..1, absent = 0): register DRIVE_IN, the floor the Resonance drive zone climbs
   *  from (sid3host.c updateFilter). Other engines ignore it. */
  filterInputDrive?: number;
  /** Flat set (name prefix 303F): the filter table holds one row (routing, low pass, base cutoff) and the player runs
   *  the 303 envelope from the knobs (gt_set_live_envelope), so Env Mod, Decay and Accent act mid-note and pattern
   *  command A is the accent flag. Absent = the envelope baked into table programs (303L, the older demos). */
  flat?: boolean;
}

/** Knob envelope a flat set hands the player, in cutoff registers and frames (gtultra-wasm/src/gplay.c gtLiveEnvelopeOffset). */
export interface Sid303LiveEnvelope { depth: number; accentDepth: number; decayFrames: number; accentDecayFrames: number; fm: number;
  /** Accent Sweep rise: the last `sweepDepth` registers of the accent peak are reached over `sweepFrames` (0 = at once). */
  sweepDepth: number; sweepFrames: number }

/**
 * The live envelope of `cfg`, or null when the set stays baked: not flat, DevilSID (the chip runs its own envelope),
 * or an acid envelope other than fall (rise, riseFall and wah are table shapes the player law does not have).
 * Devil Fish: Accent Decay is the accent notes' decay, Accent Sweep adds to the accent peak, Filter FM is the note-start raise,
 * Sweep Speed the frames the sweep rises over (only once it was chosen, see DevilFishConfig.sweepRise).
 */
export function sid303LiveEnvelope(cfg: Sid303Config, fps = 50, engine = 0): Sid303LiveEnvelope | null {
  if (!cfg.flat || engine === 2 || (cfg.acid && cfg.acid.envelope !== 'fall')) return null;
  const df = cfg.devilFish;
  const frames = (ms: number) => Math.max(1, Math.round((ms * fps) / 1000));
  return {
    depth: sid303DepthRegisters(cfg.envMod),
    accentDepth: sid303DepthRegisters(cfg.accent) + (df ? sid303DepthRegisters(df.accentSweep) : 0),
    decayFrames: frames(sid303DecayMs(cfg.decay)),
    accentDecayFrames: df ? frames(sid303DecayMs(df.accentDecay)) : 0,
    fm: df ? devilFishFmRegisters(df.filterFm) : 0,
    sweepDepth: df?.sweepRise ? sid303DepthRegisters(df.accentSweep) : 0,
    sweepFrames: df?.sweepRise && df.accentSweep > 0 ? frames(DEVILFISH_SWEEP_MS[df.sweepSpeed]) : 0,
  };
}

export type DevilsidFilterType = 0 | 1 | 2 | 3;
/** Owner decision O4 (plan 2026-12-15-devilsid.md): every SID 303 set on DevilSID plays through the diode ladder. */
export const DEVILSID_DEFAULT_FILTER_TYPE: DevilsidFilterType = 3;

/**
 * Defaults compile on the 6581 (model 0) to LMan's "Acid" / "Acid Accent" instruments byte for byte ($3LMan-SID-Chip-Club-Menu.sng;
 * the 8580 keeps the peaks and falls on the steeper sid303EnvOffset8580):
 * base cutoff register 1, resonance 15, envelope depth 25 (peak 26), accent +16 (peak 42), 6 frames
 * of decay at 50 Hz (the tail falls to the base, LMan's stops on a 20 % shelf), slide speed $02A8 (his speed row 02 is $02AA), gate up into the next note.
 */
export const DEFAULT_SID303: Sid303Config = {
  waveform: 'saw', cutoff: 1 / 255, resonance: 1, envMod: 50 / 255, decay: 99 / 255, accent: 32 / 255, slideTime: 49 / 255, gateLength: 1,
};
/** The defaults before the LMan source study. A set still named with these knobs was never tuned, so it upgrades to DEFAULT_SID303. */
export const OLD_DEFAULT_SID303: Sid303Config = {
  waveform: 'saw', cutoff: 4 / 64, resonance: 1, envMod: 0, decay: 0.3, accent: 13 / 32, slideTime: 0.16, gateLength: 0.2,
};

export type SidChipModel = 0 | 1; // 0 = 6581, 1 = 8580

/** Measured: [cutoff register high byte, resonance peak Hz] through reSID, resonance 15. */
const CUTOFF_CURVE: Record<SidChipModel, Array<[reg: number, hz: number]>> = {
  0: [[56, 328], [64, 412], [72, 517], [80, 648], [88, 1020], [96, 1433], [104, 2013], [112, 2829], [120, 3974], [136, 5583], [152, 7844], [176, 11020]],
  1: [[8, 368], [16, 648], [24, 1020], [32, 1433], [40, 2013], [64, 2829], [80, 3548], [96, 4451], [120, 5583], [144, 7003], [176, 8785], [240, 11020]],
};

/** Filter cutoff in Hz to the 8-bit cutoff register value GoatTracker writes ($D416). */
export function hzToCutoffRegister(hz: number, model: SidChipModel): number {
  const c = CUTOFF_CURVE[model];
  if (hz <= c[0][1]) return c[0][0];
  for (let i = 1; i < c.length; i++) {
    if (hz <= c[i][1]) {
      const t = Math.log(hz / c[i - 1][1]) / Math.log(c[i][1] / c[i - 1][1]);
      return Math.round(c[i - 1][0] + t * (c[i][0] - c[i - 1][0]));
    }
  }
  return c[c.length - 1][0];
}

/** `loop`: the closing $FF row jumps back to the first row of the program (the pointer is known at install time). */
export interface Sid303Rows { left: number[]; right: number[]; loop?: boolean }
export interface Sid303Voice { ad: number; sr: number; firstwave: number; wave: Sid303Rows; filter: Sid303Rows }
export interface Sid303Patch {
  /** normal, accent, normal held, accent held */
  voices: [Sid303Voice, Sid303Voice, Sid303Voice, Sid303Voice];
  pulse: Sid303Rows | null;
  /** 16-bit speed table value for tone portamento (frequency register units per frame) */
  slideSpeed: number;
  /** Engine 2 (DevilSID) only: extension-register writes (address, value) for the song patch, .sng block 0x9e, and
   *  the note flags of the four slots. */
  devil?: { writes: Array<[number, number]>; flags: number[] };
}

const PAL_CLOCK = 985248;
const noteHz = (gtNote: number) => 16.3516 * Math.pow(2, gtNote / 12); // GoatTracker note 0 = C-0
const MAX_FILTER_ROWS = 40;
/**
 * DB303 resonance (0..1) to the SID resonance nibble. Measured resonance-peak prominence (C-2 saw,
 * cutoff 866 Hz, max harmonic gain over resonance 0, minus the fundamental's): DB303 reaches 65/85/95
 * percent of its top at 0.25/0.5/0.7; the 8580 reaches the same fractions at 8/12/14 (4.9/6.6/7.3 of
 * 7.6 dB), the 6581 tops out near 8 dB from 11 up. Linear round(r * 15) put 0.7 at 11 (6.2 dB on 8580).
 */
const RES_CURVE: Array<[db303: number, sid: number]> = [[0, 0], [0.25, 8], [0.5, 12], [0.7, 14], [0.9, 15]];
export function resonanceRegister(r: number): number {
  for (let i = 1; i < RES_CURVE.length; i++) {
    const [x0, y0] = RES_CURVE[i - 1], [x1, y1] = RES_CURVE[i];
    if (r <= x1) return Math.round(y0 + (Math.max(r, x0) - x0) / (x1 - x0) * (y1 - y0));
  }
  return 15;
}

/**
 * Base cutoff register: knob 0..1 = the whole $D416 range 0..255 (LMan's Acid base is 1, his HVSC tunes automate it
 * between 3 and 31). Register 0 is the bottom of the chip: about 30 Hz on the 8580, about 200 Hz on the 6581.
 */
export const sid303BaseRegister = (cutoff: number) => Math.round(Math.max(0, Math.min(1, cutoff)) * 255);
/**
 * Envelope depth in cutoff register units ADDED to the base: Envelope Modulation for every note (LMan: +25), plus
 * Accent on accents (LMan: +16). 0..128 each: both at full open the filter from register 0 to the top (the curve clamps at 255).
 */
export const sid303DepthRegisters = (v: number) => Math.round(Math.max(0, Math.min(1, v)) * 128);
/** Envelope decay time: 20 ms .. 2 s. LMan's Acid falls for 6 frames at 50 Hz (120 ms). */
export const sid303DecayMs = (decay: number) => 20 * Math.pow(100, decay);

/**
 * 8580 envelope: 303-like decay, exponential in pitch. The 8580 cutoff register is close to linear in Hz, so an
 * exponential fall in pitch is an exponential fall of the register offset: 12 % of the peak at one third of the decay
 * (LMan's shape, kept for the 6581, is at 52 % there). Q8 table of 0.12^(3x/64), x = 0..64, linear between entries.
 * Integer math only, so gplay.c gtEnvCurve (the live envelope) plays the same offsets: keep the table and law identical there.
 */
const ENV_8580_Q8 = [256, 232, 210, 190, 172, 156, 141, 128, 116, 105, 95, 86, 78, 70, 64, 58, 52, 47, 43, 39, 35, 32, 29, 26, 24, 21, 19, 17, 16, 14, 13, 12, 11, 10, 9, 8, 7, 6, 6, 5, 5, 4, 4, 4, 3, 3, 3, 2, 2, 2, 2, 2, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 0, 0];
/** Offset over the base at frame `f` of a `frames` decay on the 8580: (depth + accent) on the exponential, 0 from the last frame. */
export function sid303EnvOffset8580(depth: number, frames: number, accentDepth: number, f: number): number {
  if (frames < 1) frames = 1;
  if (f >= frames) return 0;
  const pos = f * 64, i = Math.trunc(pos / frames), r = pos % frames;
  const e = ENV_8580_Q8[i] + Math.trunc(((ENV_8580_Q8[i + 1] - ENV_8580_Q8[i]) * r) / frames);
  return ((depth + accentDepth) * e + 128) >> 8;
}

/** Accents in a row that build up (the 303's accent capacitor): the 2nd and 3rd consecutive accent peak higher, then it holds. */
export const SID303_ACCENT_CHAIN = 3;
/** Accent depth of the `level`-th accent in a row (0 = first): +50 % per level. gplay.c gtAccentBuildUp is the same law. */
export const sid303AccentBuildUp = (accentDepth: number, level: number) => accentDepth + ((accentDepth * Math.max(0, Math.min(SID303_ACCENT_CHAIN - 1, level))) >> 1);

/**
 * Cutoff register per player frame, frame 0 = onset. On the 6581 the shape is LMan's Acid filter program
 * (26, 20, 14, 12, 10, 8, 6, then the base 1): a fast fall to 52 % of the depth over the first third
 * of the decay, then a slow fall. His tail stops at 20 % of the depth; ours falls all the way to the
 * base, because at wide depths that shelf keeps the filter open (owner: "make the filters go lower").
 * An accent (accentDepth given) adds its depth to the peak; the boost is gone at the knee
 * (his Acid Accent: 42, 28, 14, ...). On the 8580 (model 1) the fall is the steeper sid303EnvOffset8580.
 * shortcut: the 52 % knee comes from one patch; re-measure if another LMan patch differs.
 */
export function sid303CutoffCurve(base: number, depth: number, decayMs: number, fps: number, accentDepth?: number, model: SidChipModel = 1): number[] {
  const frames = Math.max(1, Math.round((decayMs * fps) / 1000));
  const knee = Math.max(1, Math.round(frames / 3));
  const kneeValue = base + Math.round(depth * 0.52);
  const out: number[] = [];
  for (let f = 0; f <= frames; f++) {
    // The last frame is always the base: a 1-frame decay (knob 0) has no tail and stopped on the knee, filter left open.
    const v = model === 1 ? base + sid303EnvOffset8580(depth, frames, accentDepth ?? 0, f) : f === frames ? base : f <= knee
      ? base + depth + ((kneeValue - base - depth) * f + (accentDepth ?? 0) * (knee - f)) / knee
      : kneeValue + ((base - kneeValue) * (f - knee)) / (frames - knee);
    out.push(Math.max(0, Math.min(255, Math.round(v))));
  }
  while (out.length > 1 && out[out.length - 1] === out[out.length - 2]) out.pop();
  return out;
}

/** Per-frame cutoff values as filter table rows: set the first, then run-length coded modulation; a last step that breaks the run is a set row. */
export function cutoffRows(values: number[], left: number[], right: number[]): void {
  left.push(0x00); right.push(values[0]);
  let runSpeed = 0, runLen = 0;
  const flush = () => { if (runLen) { left.push(runLen); right.push(runSpeed & 0xff); runLen = 0; } };
  for (let f = 1; f < values.length; f++) {
    const speed = values[f] - values[f - 1];
    const last = f === values.length - 1;
    if (last && (speed !== runSpeed || !runLen)) {
      flush();
      left.push(0x00); right.push(values[f]);
    } else if (last || left.length < MAX_FILTER_ROWS) {
      if (speed !== runSpeed || runLen === 0x7f) flush();
      runSpeed = speed; runLen++;
    }
  }
  flush();
  left.push(0xff); right.push(0x00);
}

/** 303 filter envelope as a GoatTracker filter program: low pass + resonance/routing, then the cutoff curve. */
function filterProgram(base: number, depth: number, decayMs: number, resonance: number, voiceMask: number, fps: number, model: SidChipModel, accentDepth?: number): Sid303Rows {
  const left = [0x90], right = [(resonanceRegister(resonance) << 4) | (voiceMask & 7)];
  cutoffRows(sid303CutoffCurve(base, depth, decayMs, fps, accentDepth, model), left, right);
  return { left, right };
}

/** LMan's Acid and Acid Accent share one envelope, AD $00 SR $E4: instant attack, sustain 14. His accent is the filter peak only. */
export const SID303_ADSR = { normal: { ad: 0x00, sr: 0xe4 }, accent: { ad: 0x00, sr: 0xe4 } } as const;
/** DevilSID (engine 2) voice-page offsets, gtultra-wasm/src/devilsid/devilsid.h. */
const DSID_EXT_VOICE_BASE = 0x200, DSID_FILT_TYPE = 0x01, DSID_DRIVE_IN = 0x05, DSID_KEY_TRACK = 0x0d, DSID_ENV_DEPTH = 0x11, DSID_MENV_D = 0x16, DSID_ACCENT_AMOUNT = 0x1a, DSID_ACCENT_DECAY = 0x1b, DSID_ACCENT_SMOOTH = 0x1c, DSID_GLIDE_TIME = 0x1f;
/** DevilSID time register for a time in ms: time(v) = 1 ms * 4000^(v/255). */
export const devilsidTimeRegister = (ms: number) => Math.round(Math.max(0, Math.min(255, (255 * Math.log(Math.max(1, ms))) / Math.log(4000))));
/** DevilSID time register for a SID-engine time that ENDS at `ms` (decay to the base, slide to the note): the chip's
 *  register is an exponential time constant, 95 % done after three of them. Measured: SID3's 8580 decay fits an octave
 *  exponential at 0.28..0.43 of its length for base 1 (0.32 at the defaults); a full-length constant decayed 3x too slow. */
export const devilsidEndTimeRegister = (ms: number) => devilsidTimeRegister(ms / 3);
/** Note flags per slot (+0 normal, +1 accent, +2 normal held, +3 accent held): bit 7 marks a 303 slot, bit 0 accent, bit 1
 *  slide (a held note glides into the tone-portamento note after it). */
export const DEVILSID_SLOT_FLAGS = [0x80, 0x81, 0x82, 0x83] as const;
/** Cutoff register to Hz as the DevilSID host plays it: sid3host.c fcToHz straight line (fc11 = reg << 3, no curve set). */
const devilsidCutoffHz = (reg: number) => 30 + Math.max(0, Math.min(255, reg)) * 8 * 5.8;
/** Sweep from register `from` to `to` in the chip's ENV_DEPTH / ACCENT_AMOUNT units (sixteenths of an octave). */
const devilsidSweep = (from: number, to: number) => Math.min(127, Math.round(Math.log2(devilsidCutoffHz(to) / devilsidCutoffHz(from)) * 16));

/**
 * One compiler for every engine. Engines 0 (reSID) and 1 (SID3) get the GT filter-program envelope. Engine 2 (DevilSID)
 * gets a flat filter program at the base cutoff plus `devil`: the voice-page writes that let the chip's own mod
 * envelope, accent and glide do the work, and the note flags for the four slots.
 */
export function compileSid303(cfg: Sid303Config, model: SidChipModel, voiceMask = 1, fps = 50, engine = 0): Sid303Patch {
  // The law is in register units; the model picks the envelope shape (LMan on the 6581, exponential on the 8580)
  const square = cfg.waveform === 'square';
  const wave = square ? 0x41 : 0x21;
  const firstwave = wave; // no test bit: it silenced the note-init frame (owner: notes sound cut off)
  const base = sid303BaseRegister(cfg.cutoff);
  const decayMs = sid303DecayMs(cfg.decay);
  const hw = engine === 2;
  // Flat set: one row each (the player runs the envelope); the accent slot keeps its own row so command A has a pointer to name
  const live = sid303LiveEnvelope(cfg, fps, engine);
  const normalDepth = hw || live ? 0 : sid303DepthRegisters(cfg.envMod);
  const normalFilter = filterProgram(base, normalDepth, decayMs, cfg.resonance, voiceMask, fps, model);
  const accentFilter = hw ? normalFilter : filterProgram(base, normalDepth, decayMs, cfg.resonance, voiceMask, fps, model, live ? 0 : sid303DepthRegisters(cfg.accent));
  // Gate Length full (LMan): no gate-off row, the gate stays up into the next note. Below full: wave-table delay before a gate-off row.
  const gateFrames = Math.max(1, Math.min(15, Math.round(1 + cfg.gateLength * 14)));
  // Measured by trace (sid303Lman.test.ts): a delay row of N keeps the gate open N + 2 frames.
  const hold = gateFrames > 2 ? [gateFrames - 2] : gateFrames === 2 ? [wave] : [];
  const heldRows: Sid303Rows = { left: [wave, 0xff], right: [0x80, 0x00] };
  // Original mode: the gatetimer drops the gate before each note (and skips that for a slid note), so the wave table only holds it.
  const gated: Sid303Rows = cfg.gateLength >= 1 || cfg.original ? heldRows : { left: [wave, ...hold, wave & 0xfe, 0xff], right: [0x80, ...hold.map(() => 0x80), 0x80, 0x00] };
  const voice = (accent: boolean, held: boolean): Sid303Voice => ({
    ...(accent ? SID303_ADSR.accent : SID303_ADSR.normal), firstwave,
    wave: held ? heldRows : gated,
    filter: accent ? accentFilter : normalFilter,
  });
  // The set's own speed: an octave from C-2 in the slide time (LMan: $02AA for every interval). Pattern slides
  // get one speed row per interval (retimeSid303Slides), so every slide takes the slide time like the 303.
  const slideFrames = sid303SlideFrames(cfg.slideTime, fps);
  const octave = (noteHz(36) - noteHz(24)) * 16777216 / PAL_CLOCK;
  const patch: Sid303Patch = {
    voices: [voice(false, false), voice(true, false), voice(false, true), voice(true, true)],
    pulse: square ? { left: [0x88, 0xff], right: [0x00, 0x00] } : null,
    slideSpeed: Math.min(0x7fff, Math.round(octave / slideFrames)),
  };
  if (hw) {
    // Same sweep as the SID engines' filter program: peak base + env depth, accent adds its depth on top of that peak.
    const peak = base + sid303DepthRegisters(cfg.envMod);
    const envDepth = devilsidSweep(base, peak), accentAmount = devilsidSweep(peak, peak + sid303DepthRegisters(cfg.accent));
    const writes: Array<[number, number]> = [];
    for (let v = 0; v < 3; v++) {
      if (!(voiceMask & (1 << v))) continue;
      const page = DSID_EXT_VOICE_BASE + v * 64;
      writes.push([page + DSID_FILT_TYPE, cfg.filterType ?? DEVILSID_DEFAULT_FILTER_TYPE], [page + DSID_ENV_DEPTH, envDepth],
        [page + DSID_MENV_D, devilsidEndTimeRegister(decayMs)], [page + DSID_ACCENT_AMOUNT, accentAmount],
        [page + DSID_GLIDE_TIME, devilsidEndTimeRegister(2 + 160 * cfg.slideTime)],
        // Devil Fish Accent Decay; 0 = the chip uses MENV_D
        [page + DSID_ACCENT_DECAY, cfg.devilFish ? devilsidEndTimeRegister(sid303DecayMs(cfg.devilFish.accentDecay)) : 0],
        // Devil Fish Accent Soft Attack; 0 = the chip default 15 ms
        [page + DSID_ACCENT_SMOOTH, cfg.devilFish?.accentSoftAttack === undefined ? 0 : Math.max(1, devilsidTimeRegister(devilFishAccentSmoothMs(cfg.devilFish.accentSoftAttack)))],
        [page + DSID_KEY_TRACK, trackingSteps(cfg) * 64 / 15 | 0], [page + DSID_DRIVE_IN, Math.round((cfg.filterInputDrive ?? 0) * 255)]);
    }
    patch.devil = { writes, flags: [...DEVILSID_SLOT_FLAGS] };
  }
  // Flat Devil Fish: the filter knobs live in the player envelope; only Soft Attack stays in the instrument
  const shaped = !cfg.devilFish ? patch : live ? withDevilFishAttack(patch, cfg.devilFish) : applyDevilFish(patch, cfg, cfg.devilFish, fps, model);
  return withAccentVolume(cfg.acid ? applyAcid(shaped, cfg, cfg.acid, fps) : shaped, accentVolumeSteps(cfg));
}

/** Accent Volume knob in SID sustain steps (0 = off, 14 = normal notes sustain at 0). */
export const accentVolumeSteps = (cfg: Sid303Config) => Math.round(Math.max(0, Math.min(1, cfg.accentVolume ?? 0)) * 14);
/** Minimum decay rate with Accent Volume on: AD $xB falls one envelope step per 3906 cycles, so 40 ms after the attack
 *  the counter still sits above sustain E (0xEE) and the accent's F6 row (frame 2) can raise the sustain without
 *  the SID decaying the note to zero (a sustain raised above the counter is never climbed back to). */
const ACCENT_VOLUME_DECAY = 0x0b;
/** Wave rows that carry the accent from pattern command 8: FA sets the accent filter program (its row is patched to
 *  the accent filter pointer at install, unknown before), F6 raises the sustain. Command A only moves the filter
 *  pointer and a row holds one command, so command A cannot carry the volume. */
export const ACCENT_VOLUME_PREFIX = 2;
/**
 * Accent Volume: the amplitude accent. Normal voices sustain `steps` lower; accents keep their SR. Every voice decays
 * at rate B or slower to that level. The accent instrument's wave program starts with FA <accent filter> / F6 <accent SR>, so
 * pattern command 8 pointing at it turns a normal note into the accent (filter and volume), and the accent instrument plays the same rows.
 * The gatetimer goes to $01 (hard restart, sid303Gatetimer) so every unslid note re-attacks: a higher sustain needs a gate edge.
 * shortcut: the two prefix rows move a Gate Length < 1 gate-off two frames later on the accent instrument; and command 8 on a held
 * (slot + 2) note plays the unheld accent rows. Upgrade to a held accent target when the 8 carrier is used on slide-out notes.
 */
function withAccentVolume(patch: Sid303Patch, steps: number): Sid303Patch {
  if (!steps) return patch;
  const voices = patch.voices.map((v, i) => {
    const ad = (v.ad & 0xf0) | Math.max(v.ad & 0x0f, ACCENT_VOLUME_DECAY);
    if (i % 2 === 0) return { ...v, ad, sr: (Math.max(0, (v.sr >> 4) - steps) << 4) | (v.sr & 0x0f) };
    if (i === 3) return { ...v, ad };
    return { ...v, ad, wave: { ...v.wave, left: [0xfa, 0xf6, ...v.wave.left], right: [0x00, v.sr, ...v.wave.right] } };
  }) as Sid303Patch['voices'];
  return { ...patch, voices };
}

/** Pattern cell for one 303 step: which of the four instruments, and the slide command. */
export function sid303Step(firstSlot: number, speedPtr: number, step: { accent?: boolean; slide?: boolean; nextSlides?: boolean }): { instrument: number; command: number; data: number } {
  return {
    instrument: firstSlot + (step.accent ? 1 : 0) + (step.nextSlides ? 2 : 0),
    command: step.slide ? 3 : 0,
    data: step.slide ? speedPtr : 0,
  };
}

/** GoatTracker command B on a flat set: point at a knob snapshot (sid303KnobRows) in the filter table. */
export const SID303_KNOB_COMMAND = 0x0b;

/**
 * Knob snapshot of `cfg` for command B on a flat set (gtultra-wasm/src/gplay.c gtKnobCommand): filter table rows,
 * left = knob code, right = value, ended by $FF. Codes $01 cutoff, $02 resonance, $03 env mod depth, $04 accent depth,
 * $05 decay frames, $06 accent decay frames, $07 filter FM, $08 filter type bits, $09 filtered voices; values in the
 * units the flat set itself plays (its flat filter row and sid303LiveEnvelope). Null when the player has no live law
 * for `cfg` (acid rise / riseFall / wah). Not in the snapshot: Soft Attack, Sweep Speed (it stays the set's own), saw/pulse, tail
 * and accent resonance.
 */
export function sid303KnobRows(cfg: Sid303Config, voiceMask = 1, fps = 50): Sid303Rows | null {
  const flat = { ...cfg, flat: true };
  const live = sid303LiveEnvelope(flat, fps);
  if (!live) return null;
  const f = compileSid303(flat, 1, voiceMask, fps).voices[0].filter;
  if (!f) return null;
  const at = f.left.indexOf(0x00, 1); // the flat row: routing / type / resonance, then the base cutoff
  const byte = (v: number) => Math.max(0, Math.min(255, Math.round(v)));
  const values = [at > 0 ? f.right[at] : sid303BaseRegister(cfg.cutoff), f.right[0] >> 4, live.depth, live.accentDepth, live.decayFrames, live.accentDecayFrames, live.fm, f.left[0] & 0x70, f.right[0] & 0x0f].map(byte);
  return { left: [...values.map((_, i) => i + 1), 0xff], right: [...values, 0] };
}

/**
 * The knobs `cfg` shows while command B holds knob values on its chip (gtKnobCmd, -1 = the set's own knob): the inverse
 * of sid303KnobRows for the panel. Each knob takes the 0..1 value whose register value is nearest the command's;
 * a knob that already plays that value keeps its own. Filter type and filtered voices are not knobs and stay.
 */
export function sid303KnobsFromCommands(cfg: Sid303Config, kc: ArrayLike<number>, fps = 50): Sid303Config {
  const pick = (now: number, f: (v: number) => number, want: number) => {
    if (want < 0 || f(now) === want) return now;
    let best = now, d = Infinity;
    for (let k = 0; k <= 255; k++) { const e = Math.abs(f(k / 255) - want); if (e < d) { d = e; best = k / 255; } }
    return best;
  };
  const frames = (ms: number) => Math.max(1, Math.round((ms * fps) / 1000));
  const df = cfg.devilFish;
  const sweep = df ? sid303DepthRegisters(df.accentSweep) : 0;
  const out: Sid303Config = {
    ...cfg,
    cutoff: pick(cfg.cutoff, sid303BaseRegister, kc[0]),
    resonance: pick(cfg.resonance, resonanceRegister, kc[1]),
    envMod: pick(cfg.envMod, sid303DepthRegisters, kc[2]),
    accent: pick(cfg.accent, (v) => sid303DepthRegisters(v) + sweep, kc[3]),
    decay: pick(cfg.decay, (v) => frames(sid303DecayMs(v)), kc[4]),
  };
  if (df) out.devilFish = {
    ...df,
    accentDecay: pick(df.accentDecay, (v) => frames(sid303DecayMs(v)), kc[5] > 0 ? kc[5] : -1),
    filterFm: pick(df.filterFm, devilFishFmRegisters, kc[6]),
  };
  return out;
}

/** GoatTracker command A: set filter pointer. */
export const SID303_ACCENT_COMMAND = 0x0a;
/** GoatTracker command 8: set wave pointer. The accent carrier with Accent Volume on (withAccentVolume). */
export const SID303_ACCENT_VOLUME_COMMAND = 0x08;

/**
 * Accent as a pattern effect: command A pointing at the accent instrument's filter program, on a note that plays the
 * set's normal instrument (firstSlot, or firstSlot + 2 when held). The player sets the instrument's filter pointer at
 * note start and runs the row command after it, so the accent program replaces the normal one. Stock pattern data.
 * A row holds one command, and the slide wins: on a command 3 row GoatTracker does not restart the filter program,
 * so an accent on a slid-to note is silent with either carrier (command or accent instrument). Returns undefined
 * for a slide step or when the set has no accent filter program.
 */
export function sid303AccentCommand(firstSlot: number, slide = false): { command: number; data: number } | undefined {
  const known = getSid303(firstSlot);
  const accent = useGTUltraStore.getState().instrumentData[firstSlot + 1];
  // Accent Volume on: command 8 to the accent wave program, which sets the accent filter and sustain (withAccentVolume).
  const volume = !!known && accentVolumeSteps(known.cfg) > 0;
  const data = (volume ? accent?.wavePtr : accent?.filterPtr) ?? 0;
  return !slide && known && data ? { command: volume ? SID303_ACCENT_VOLUME_COMMAND : SID303_ACCENT_COMMAND, data } : undefined;
}

/** Point every pattern accent command (`command` + old pointer) at the program's new place. */
function remapAccentCommands(from: number, to: number, command = SID303_ACCENT_COMMAND): void {
  const s = useGTUltraStore.getState();
  for (const [p, { length, data }] of s.patternData) {
    let moved: Uint8Array | undefined;
    for (let r = 0; r < length && r * 4 + 3 < data.length; r++) {
      if (data[r * 4 + 2] !== command || data[r * 4 + 3] !== from) continue;
      (moved ??= data.slice())[r * 4 + 3] = to;
      s.engine?.setPatternCell(p, r, 3, to);
    }
    if (moved) s.updatePatternData(p, length, moved);
  }
}

/**
 * Original mode: a note entered with an empty instrument column slides from the note before it (Zabutom).
 * Returns the command 3 to write on that row when the last instrument above it in the pattern is a SID 303 set in
 * original mode and the row's command is empty; undefined otherwise. Stock pattern data, so stock GoatTracker plays it.
 * shortcut: looks only inside the pattern, so a first-row note does not slide from the previous pattern.
 */
export function sid303LegatoCommand(pattern: { length: number; data: Uint8Array }, row: number): { command: number; data: number } | undefined {
  const d = pattern.data, at = row * 4;
  if (d[at] < 0x60 || d[at] > 0xbc || d[at + 1] !== 0 || d[at + 2] !== 0) return undefined;
  let inst = 0;
  for (let r = row - 1; r >= 0 && !inst; r--) inst = d[r * 4 + 1];
  for (let s = Math.max(1, inst - 3); inst && s <= inst; s++) {
    if (!getSid303(s)?.cfg.original) continue;
    const speedPtr = useGTUltraStore.getState().instrumentData[s]?.speedPtr ?? 0;
    return speedPtr ? { command: 3, data: speedPtr } : undefined;
  }
  return undefined;
}

/** Filter Tracking in the one hex digit the 303L name has room for (0..15). */
const trackingSteps = (cfg: Sid303Config) => Math.round(Math.max(0, Math.min(1, cfg.filterTracking ?? 0)) * 15);

const KNOB_KEYS = ['cutoff', 'resonance', 'envMod', 'decay', 'accent', 'slideTime', 'gateLength'] as const;
const hex2 = (v: number) => Math.round(Math.max(0, Math.min(1, v)) * 255).toString(16).toUpperCase().padStart(2, '0');
/**
 * The knob values ride in the four instrument names, the only free-text field a .sng keeps,
 * so a saved song reopens with its knobs: "303L ccrreedd" (cutoff, resonance, envelope
 * modulation, decay), "303M aassggw" (accent, slide, gate, waveform*4 + filter channel).
 * Sets named "303 " / "303A " come from the compiler before the LMan law (Hz cutoff, exponential
 * decay, envelope on every note); getSid303 converts their knobs.
 */
export function sid303Names(cfg: Sid303Config, voice: number): [string, string, string, string] {
  const k = KNOB_KEYS.map(key => hex2(cfg[key]));
  // bit 3: original gate and slide; off leaves the names as they were before the toggle existed
  const wv = ((cfg.original ? 8 : 0) | (cfg.waveform === 'square' ? 4 : 0) | (voice & 3)).toString(16).toUpperCase();
  // Accent Volume: one trailing hex digit (sustain steps) on name 1, left off when 0 so older names stay as they were.
  const av = accentVolumeSteps(cfg);
  // DevilSID filter type: one trailing digit on name 2, left off for the default so older names stay as they were.
  const ft = cfg.filterType !== undefined && cfg.filterType !== DEVILSID_DEFAULT_FILTER_TYPE ? String(cfg.filterType) : '';
  // DevilSID Filter Tracking: a second trailing digit on name 1 (Accent Volume written as 0 then); Filter Drive: two
  // trailing hex digits on name 2. Both left off at 0. Names hold at most 15 characters (writeGTInstrumentName).
  const kt = trackingSteps(cfg), drive = cfg.filterInputDrive ? hex2(cfg.filterInputDrive) : '';
  const tail1 = kt ? av.toString(16).toUpperCase() + kt.toString(16).toUpperCase() : av ? av.toString(16).toUpperCase() : '';
  return [`${cfg.flat ? '303F' : '303L'} ${k.slice(0, 4).join('')}${tail1}`, `303M ${k.slice(4).join('')}${wv}${ft}${drive}`, cfg.devilFish ? devilFishName(cfg.devilFish) : '303L Slide', cfg.acid ? acidName(cfg.acid) : '303M Slide'];
}

/** Knobs of a pre-LMan set in the LMan law: same base cutoff and decay time, default envelope and accent depths. */
function fromLegacyKnobs(old: Sid303Config, model: SidChipModel): Sid303Config {
  const oldBaseHz = 314 * Math.pow(2394 / 314, old.cutoff) * Math.pow(2, -1.5);
  const oldDecayMs = 100 * Math.pow(10, old.decay);
  return {
    ...old,
    cutoff: hzToCutoffRegister(oldBaseHz, model) / 255,
    decay: Math.max(0, Math.min(1, Math.log(oldDecayMs / 20) / Math.log(100))),
    envMod: DEFAULT_SID303.envMod,
    accent: DEFAULT_SID303.accent,
  };
}

/** Knob values of the SID 303 whose first instrument is `firstSlot`, read back from the instrument names; undefined if it is not one. */
export function getSid303(firstSlot: number): { cfg: Sid303Config; voice: number; legacy: boolean } | undefined {
  const { instrumentData: data, sidModel } = useGTUltraStore.getState();
  const a = /^303([LF]?) ([0-9A-F]{8})([0-9A-E]?)([0-9A-F]?)$/.exec(data[firstSlot]?.name ?? '');
  const b = /^303([AM]) ([0-9A-F]{6})([0-9A-F])([0-2]?)([0-9A-F]{2})?$/.exec(data[firstSlot + 1]?.name ?? '');
  const legacy = a?.[1] === '' && b?.[1] === 'A';
  if (!a || !b || (!legacy && !((a[1] === 'L' || a[1] === 'F') && b[1] === 'M'))) return undefined;
  const bytes = (a[2] + b[2]).match(/../g)!.map(h => parseInt(h, 16) / 255);
  const cfg: Sid303Config = { ...DEFAULT_SID303, devilFish: parseDevilFishName(data[firstSlot + 2]?.name), acid: parseAcidName(data[firstSlot + 3]?.name) };
  KNOB_KEYS.forEach((key, i) => { cfg[key] = bytes[i]; });
  const wv = parseInt(b[3], 16);
  cfg.waveform = wv & 4 ? 'square' : 'saw';
  if (wv & 8) cfg.original = true;
  if (a[1] === 'F') cfg.flat = true;
  if (a[3] && a[3] !== '0') cfg.accentVolume = parseInt(a[3], 16) / 14;
  if (a[4]) cfg.filterTracking = parseInt(a[4], 16) / 15;
  if (b[5]) cfg.filterInputDrive = parseInt(b[5], 16) / 255;
  if (b[4]) cfg.filterType = Number(b[4]) as DevilsidFilterType;
  return { cfg: legacy ? fromLegacyKnobs(cfg, sidModel as SidChipModel) : cfg, voice: Math.min(2, wv & 3), legacy };
}

/** First slot of the SID 303 set that GT instrument `slot` belongs to (any of its four slots); undefined if none. */
export function sid303FirstSlot(slot: number): number | undefined {
  for (let s = slot; s >= Math.max(1, slot - 3); s--) if (getSid303(s)) return s;
  return undefined;
}

/** True when the loaded song holds at least one SID 303 set (the voice panel is per SID chip, not per instrument). */
export function songHasSid303(): boolean {
  for (let s = 1; s + 3 <= 63; s++) if (getSid303(s)) return true;
  return false;
}

/** Instruments and speed-table rows that pattern cells play (commands 1-4 take a speed-table pointer); all patterns by default. */
export function patternRefs(patterns: Iterable<{ length: number; data: Uint8Array }> = useGTUltraStore.getState().patternData.values()): { instruments: Set<number>; speedRows: Set<number> } {
  const instruments = new Set<number>(), speedRows = new Set<number>();
  for (const { length, data } of patterns) {
    for (let r = 0; r < length && r * 4 + 3 < data.length; r++) {
      instruments.add(data[r * 4 + 1]);
      const cmd = data[r * 4 + 2];
      if (cmd >= 1 && cmd <= 4 && data[r * 4 + 3]) speedRows.add(data[r * 4 + 3]);
    }
  }
  return { instruments, speedRows };
}

/**
 * First slots of the SID 303 sets that SID chip `sid` plays: sets with an instrument in a pattern its order lists
 * (channels sid*3..sid*3+2) reach. With one SID chip every set in the song belongs to it, played or not.
 * With `voice` (SID3 per-voice filters) only the sets whose filter program routes that voice (getSid303().voice).
 */
export function sid303SetsOnChip(sid: number, voice?: number): number[] {
  const { orderData, patternData, sidCount } = useGTUltraStore.getState();
  const sets: number[] = [];
  for (let s = 1; s + 3 <= 63; s++) { const set = getSid303(s); if (set && (voice === undefined || set.voice === voice)) sets.push(s); }
  if (sidCount <= 1) return sets;
  const patterns = new Set<number>();
  for (let ch = sid * 3; ch < sid * 3 + 3; ch++) {
    const o = orderData[ch];
    for (let i = 0; o && i < o.length && o[i] !== 0xff; i++) if (o[i] < 0xd0) patterns.add(o[i]); // 0xd0.. = repeat / transpose
  }
  const played = patternRefs([...patterns].flatMap((p) => patternData.get(p) ?? [])).instruments;
  return sets.filter((s) => [0, 1, 2, 3].some((n) => played.has(s + n)));
}

/** First slot of `count` consecutive empty, unplayed GoatTracker instruments (1..63) outside `taken`, or 0 when the song has no such run. */
export function findFreeSid303Slot(count = 4, taken?: ReadonlySet<number>): number {
  const data = useGTUltraStore.getState().instrumentData;
  const played = patternRefs().instruments;
  const free = (i: number) => !!data[i] && isGTInstrumentEmpty(data[i]) && !played.has(i) && !taken?.has(i);
  for (let s = 1; s + count - 1 <= 63; s++) {
    let n = 0;
    while (n < count && free(s + n)) n++;
    if (n === count) return s;
  }
  return 0;
}

/** Create a SID 303 in the first free run of four instruments; never overwrites. Null when there is no free run. */
export function createSid303(cfg: Sid303Config, voice = 0): { slot: number; speedPtr: number } | null {
  const slot = findFreeSid303Slot();
  if (!slot) return null;
  if (!songHasSid303()) startOn8580();
  const speedPtr = installSid303(slot, cfg, voice);
  // Filter owner rule, kit made first: its filtered drums let go of the filter (rows stay in the table, unused).
  const filtered = new Set(compileSidDrumKit().filter(v => v.filter).map(v => v.name.slice(0, 15)));
  useGTUltraStore.getState().instrumentData.forEach((x, i) => {
    if (x.filterPtr && x.gatetimer === sidDrumGatetimer() && filtered.has(x.name)) createGoatTrackerAdapter(i).setTablePointer('filter', 0);
  });
  return { slot, speedPtr };
}

/** The song's first SID 303 starts it on the 8580 (unless SID Settings force a chip), tagged "8580" in the
 *  copyright string so a saved .sng reloads on it (sngChipTag). Songs that already hold a SID 303 keep their chip. */
function startOn8580(): void {
  const st = useGTUltraStore.getState();
  const model = sidModelIndexFor(useSettingsStore.getState().sidChipModel, 1);
  if (model !== st.sidModel) st.setSidModel(model);
  if (model !== 1 || /\b8580\b/.test(`${st.songAuthor} ${st.songCopyright}`)) return;
  const copyright = (st.songCopyright ? `${st.songCopyright.slice(0, 27)} 8580` : '8580');
  st.engine?.setCopyright(copyright);
  st.setSongCopyright(copyright);
}

/** Instrument gatetimer $41: no early gate-off and no hard restart ($40), row fetched one frame ahead ($01).
 *  LMan's $02 dropped the gate two frames before every note: at tempo 6 the note was silent for 2 of 6
 *  frames (~40 ms), so notes sounded cut off. ADSR $00/$E4 sits at sustain E, so a retrigger adds nothing
 *  audible; the filter envelope restarts from its table on every note, and gate length < 1 drops the gate
 *  from the wave table, so the next note still retriggers. */
export const SID303_GATETIMER = 0x41;
/** Original 303 gate: $80 = no hard restart; $40 clear = gate off 3 frames before the next note, half a step at
 *  tempo 6, like the 303's half-step gate. The player skips that gate-off when the next note has command 3, so a slid
 *  note is legato (gate held, no retrigger). Stock GoatTracker plays it the same. Tempo below 3 stops the song. */
export const SID303_ORIGINAL_GATETIMER = 0x83;
/** Accent Volume gatetimer: $01 = hard restart (ADSR $0F00, gate off) one frame before every unslid note, so each note
 *  re-attacks and an accent's higher sustain is reached (a sustain raised during a held gate decays the note to zero).
 *  Release rate 0 then attack 0 also avoids the SID ADSR delay bug. Command 3 rows skip it: slides stay legato. */
export const SID303_ACCENT_VOLUME_GATETIMER = 0x01;
/** The gatetimer's frame count (low 6 bits) scales with the speed multiplier, so the gate-off / hard restart keeps its time. */
const scaleGatetimer = (g: number, multiplier: number) => (g & 0xc0) | Math.min(0x3f, (g & 0x3f) * Math.max(1, multiplier));
export const sid303Gatetimer = (cfg: Sid303Config, multiplier = 1) =>
  scaleGatetimer(cfg.original ? SID303_ORIGINAL_GATETIMER : accentVolumeSteps(cfg) ? SID303_ACCENT_VOLUME_GATETIMER : SID303_GATETIMER, multiplier);
/** Player calls per second of the song: 50 Hz PAL frame x speed multiplier (0 = 25 Hz). SID 303 programs step at this rate. */
export const sid303Fps = (multiplier = useGTUltraStore.getState().multiplier) => (multiplier ? 50 * multiplier : 25);
/** Gatetimer of drum kits saved before the hard restart (no gate-off, no hard restart). */
const OLD_GATETIMER = 0x41;
/** Drum kit gatetimer: hard restart (ADSR $0F00, gate off) two frames before every hit. Without it each hit starts
 *  from the envelope level and ADSR rate-counter phase the previous hit left, so the same drum sounds different. */
export const SID_DRUM_GATETIMER = 0x02;
/** The kit's hard restart at a speed multiplier: the same 40 ms before every hit. */
export const sidDrumGatetimer = (multiplier = useGTUltraStore.getState().multiplier) => scaleGatetimer(SID_DRUM_GATETIMER, multiplier);

/**
 * Write the patch into GoatTracker instrument slots firstSlot..firstSlot+3, which must be empty
 * or already this SID 303 (createSid303 finds them). Table rows go only where no other instrument
 * or loose data sits. Returns the speed pointer for slides (0 = tables full).
 */
export function installSid303(firstSlot: number, cfg: Sid303Config, voice = 0): number {
  const voiceMask = 1 << voice;
  const names = sid303Names(cfg, voice);
  const { sidModel, chipEngine, engine, multiplier } = useGTUltraStore.getState();
  const patch = compileSid303(cfg, sidModel as SidChipModel, voiceMask, sid303Fps(), chipEngine === 'devilsid' ? 2 : 0);
  let speedPtr = useGTUltraStore.getState().instrumentData[firstSlot]?.speedPtr ?? 0;
  const before = getSid303(firstSlot) ? useGTUltraStore.getState().instrumentData[firstSlot + 1] : undefined;
  const accentPtr = before?.filterPtr ?? 0, accentWavePtr = before?.wavePtr ?? 0;
  patch.voices.forEach((v, i) => {
    const a = writeGTVoice(firstSlot + i, v, patch.pulse, names[i], sid303Gatetimer(cfg, multiplier));
    if (i === 0) {
      if (!speedPtr) {
        const t = a.readTable('speed');
        const taken = patternRefs().speedRows;
        useGTUltraStore.getState().instrumentData.forEach(d => taken.add(d.speedPtr));
        speedPtr = Array.from(t.left).findIndex((l, r) => l === 0 && t.right[r] === 0 && !taken.has(r + 1)) + 1;
      }
      if (speedPtr) {
        a.writeTableByte('speed', 'left', speedPtr - 1, patch.slideSpeed >> 8);
        a.writeTableByte('speed', 'right', speedPtr - 1, patch.slideSpeed & 0xff);
      }
    }
    a.setTablePointer('speed', speedPtr);
  });
  // A longer or shorter program (Decay knob) can move in the filter table: pattern accent commands follow it.
  const accent = useGTUltraStore.getState().instrumentData[firstSlot + 1];
  const movedTo = accent?.filterPtr ?? 0;
  if (accentPtr && movedTo && movedTo !== accentPtr) remapAccentCommands(accentPtr, movedTo);
  // DevilSID: the voice-page writes go into the song patch (saved in .sng block 0x9e), the slot flags mark the 303 notes.
  // shortcut: leaving DevilSID clears the slot flags but keeps the voice-page writes; the chip ignores them on other engines.
  if (engine) {
    pushSid303LiveEnvelope(firstSlot, cfg);
    for (const [addr, value] of patch.devil?.writes ?? []) engine.devilsidPatchSet(addr, value);
    for (let i = 0; i < 4; i++) engine.devilsidSetInstrFlags(firstSlot + i, patch.devil?.flags[i] ?? 0);
  }
  if (accentVolumeSteps(cfg) && accent?.wavePtr) {
    createGoatTrackerAdapter(firstSlot + 1).writeTableByte('wave', 'right', accent.wavePtr - 1, movedTo); // the FA row
    if (accentWavePtr && accent.wavePtr !== accentWavePtr) remapAccentCommands(accentWavePtr, accent.wavePtr, SID303_ACCENT_VOLUME_COMMAND);
  }
  retimeSid303Slides();
  // A standalone SID 303 (synth browser pick) keeps its knobs in the instrument, so the song saves them.
  const owner = useInstrumentStore.getState().instruments.find(i => i.id === firstSlot && i.gtUltra?.sid303);
  if (owner?.gtUltra) useInstrumentStore.getState().updateInstrument(firstSlot, { gtUltra: { ...owner.gtUltra, sid303: cfg } });
  return speedPtr;
}

/**
 * Install each standalone SID 303 instrument (picked from the synth browser: GTUltraSynth with gtUltra.sid303)
 * into GoatTracker slots id..id+3 of the running engine. Sets already there are left alone.
 */
export function installStandaloneSid303s(): void {
  const { instrumentData, engine } = useGTUltraStore.getState();
  if (!engine) return;
  for (const inst of useInstrumentStore.getState().instruments) {
    const knobs = inst.synthType === 'GTUltraSynth' ? inst.gtUltra?.sid303 : undefined;
    if (!knobs || inst.id < 1 || inst.id + 3 > 63 || getSid303(inst.id)) continue;
    // shortcut: the set needs GT slots id..id+3 empty; in a GoatTracker song that already uses them it is not installed. Upgrade: allocate a free run and map the instrument to it.
    if (![0, 1, 2, 3].every(n => instrumentData[inst.id + n] && isGTInstrumentEmpty(instrumentData[inst.id + n]))) continue;
    if (!songHasSid303()) startOn8580();
    installSid303(inst.id, { ...DEFAULT_SID303, ...knobs }, 0);
  }
}

/** Hand the player the knob envelope of the set at `firstSlot` (off for a baked set), slot parity = accent. Knob turns land mid-note. */
export function pushSid303LiveEnvelope(firstSlot: number, cfg: Sid303Config): void {
  const { chipEngine, engine } = useGTUltraStore.getState();
  if (!engine) return;
  const live = sid303LiveEnvelope(cfg, sid303Fps(), chipEngine === 'devilsid' ? 2 : 0);
  for (let i = 0; i < 4; i++) {
    engine.setLiveEnvelope(firstSlot + i, live
      ? { on: true, accent: (i & 1) === 1, ...live }
      : { on: false, accent: false, depth: 0, accentDepth: 0, decayFrames: 1, accentDecayFrames: 0, fm: 0, sweepDepth: 0, sweepFrames: 0 });
  }
}

/** After a song load or engine change: every flat set in the song hands the player its knob envelope. */
export function syncSid303LiveEnvelopes(): void {
  for (let s = 1; s + 3 <= 63; s++) {
    const set = getSid303(s);
    if (set) { pushSid303LiveEnvelope(s, set.cfg); s += 3; }
  }
  slideRows.clear(); // a loaded song: the retime takes over the rows its slide cells point at
  retimeSid303Slides();
}

/** Engine echo of pattern data. An edited pattern (store refreshPatternData: keyboard, block ops, MCP) retimes the
 *  SID 303 slides at once, so a typed slide takes the Slide Time; a song load's echoes (refreshAllPatterns) do not. */
export function receiveGTPatternData(pattern: number, length: number, data: Uint8Array): void {
  useGTUltraStore.getState().updatePatternData(pattern, length, data);
  if (takePatternEdit(pattern)) retimeSid303Slides();
}

/** 1-based speed rows the slide retime gave to slide cells; an edited-away cell's row is freed through this. */
const slideRows = new Set<number>();

/** Give every SID 303 slide (command 3) a speed row for its interval, so all slides take the set's slide time
 *  (sid303Slides.ts). Runs after a song load, a knob change and before export; songs without slides stay as they are. */
export function retimeSid303Slides(): void {
  const st = useGTUltraStore.getState();
  const slideFrames = new Map<number, number>();
  for (let s = 1; s + 3 <= 63; s++) {
    const set = getSid303(s);
    if (!set) continue;
    for (let n = 0; n < 4; n++) slideFrames.set(s + n, sid303SlideFrames(set.cfg.slideTime, sid303Fps()));
    s += 3;
  }
  if (!slideFrames.size) return;
  const plan = planSid303Slides({
    orders: st.orderData, patterns: st.patternData, speedLeft: st.tableData.speed.left, speedRight: st.tableData.speed.right,
    speedPtrs: st.instrumentData.map((i) => i?.speedPtr ?? 0), slideFrames, owned: slideRows,
  });
  slideRows.clear();
  for (const row of plan.owned) slideRows.add(row);
  if (plan.rows.length) writeTableRows(3, plan.rows);
  if (plan.cells.length) writePatternCells(plan.cells);
}

/** Tempo command F data at another speed multiplier: ticks per row scale with the player rate, so rows keep their time.
 *  Data 0..2 is funktempo / stop (no tick count), $80 = this channel only. */
export function scaleGTTempo(data: number, from: number, to: number): number {
  const ticks = data & 0x7f;
  if (ticks < 3) return data;
  const was = from ? from * 2 : 1, now = to ? to * 2 : 1; // half-steps: multiplier 0 = 25 Hz
  return (data & 0x80) | Math.max(3, Math.min(0x7f, Math.round((ticks * now) / was)));
}

/** GoatTracker command F: set tempo. */
const GT_SET_TEMPO = 0x0f;

/**
 * Set the song's speed multiplier (player calls per frame). Every tempo command is rescaled so the song keeps its
 * speed, and every SID 303 set recompiles at the new rate: finer filter envelope and slide steps at 2x / 4x.
 * The engine keeps a running song's tempo (gt_set_multiplier); the .sng and the .sid export carry the multiplier.
 * shortcut: funktempo rows in the speed table (command E) and knob commands B typed before the change keep their tick counts.
 */
export function setGTSpeedMultiplier(multiplier: number): void {
  const st = useGTUltraStore.getState();
  const from = st.multiplier;
  if (multiplier === from) return;
  st.engine?.setMultiplier(multiplier);
  useGTUltraStore.setState({ multiplier });
  const cells: KnobBakeCell[] = [];
  for (const [p, { length, data }] of st.patternData) for (let r = 0; r < length; r++) {
    if (data[r * 4 + 2] !== GT_SET_TEMPO) continue;
    const d = scaleGTTempo(data[r * 4 + 3], from, multiplier);
    if (d !== data[r * 4 + 3]) cells.push({ pattern: p, row: r, command: GT_SET_TEMPO, data: d });
  }
  if (cells.length) writePatternCells(cells);
  for (let s = 1; s + 3 <= 63; s++) {
    const set = getSid303(s);
    if (set) { installSid303(s, set.cfg, set.voice); s += 3; }
  }
  retimeSidDrumKit(from, multiplier);
}

/** True when the song's `kind` table holds exactly `want` from `ptr` (null: no program, ptr 0). */
function tableRowsAt() {
  const tables = useGTUltraStore.getState().tableData;
  return (kind: 'wave' | 'pulse' | 'filter', ptr: number, want: Sid303Rows | null) => {
    if (!want) return ptr === 0;
    const t = tables[kind];
    return ptr > 0 && !!t && want.left.every((l, i) => t.left[ptr - 1 + i] === l && t.right[ptr - 1 + i] === want.right[i]);
  };
}

/**
 * Rewrite every SID drum kit instrument compiled at speed `from` for speed `to`: the kit's table steps and hard
 * restart are 50 Hz frames, so at 4x they must span 4 player calls each or the kick's pitch drop is over in 20 ms.
 * A kit instrument the user changed (any row, envelope or gatetimer) is left alone.
 */
function retimeSidDrumKit(from: number, to: number): void {
  const kit = new Map(compileSidDrumKit(from).map(v => [v.name.slice(0, 15), v]));
  const next = new Map(compileSidDrumKit(to).map(v => [v.name.slice(0, 15), v]));
  const data = useGTUltraStore.getState().instrumentData;
  const rowsAt = tableRowsAt();
  for (let s = 1; s <= 63; s++) {
    const x = data[s];
    const v = x && kit.get(x.name);
    if (!x || !v || x.gatetimer !== sidDrumGatetimer(from) || x.ad !== v.ad || x.sr !== v.sr || x.firstwave !== v.firstwave
      || !rowsAt('wave', x.wavePtr, v.wave) || !rowsAt('pulse', x.pulsePtr, v.pulse)
      || !(x.filterPtr === 0 || rowsAt('filter', x.filterPtr, v.filter))) continue;
    const w = next.get(x.name)!;
    writeGTVoice(s, x.filterPtr ? w : { ...w, filter: null }, w.pulse, w.name, sidDrumGatetimer(to));
  }
}

/**
 * Run `build` with every flat set baked back into table programs, then flat again: stock players (.sid/.prg/.bin
 * export) have no live envelope. installSid303 moves the pattern accent commands to the baked accent program and back.
 */
export async function withSid303Baked<T>(build: () => Promise<T>): Promise<T> {
  const flat: Array<{ slot: number; cfg: Sid303Config; voice: number }> = [];
  for (let s = 1; s + 3 <= 63; s++) {
    const set = getSid303(s);
    if (!set) continue;
    if (set.cfg.flat) flat.push({ slot: s, cfg: set.cfg, voice: set.voice });
    s += 3;
  }
  // Knob commands (B on a flat set) become command A to baked programs: a stock player reads B as filter control.
  const st = useGTUltraStore.getState();
  const plan = flat.length ? planKnobBake({
    orders: st.orderData, patterns: st.patternData, filterLeft: st.tableData.filter.left, filterRight: st.tableData.filter.right,
    filterPtrs: st.instrumentData.map((i) => i?.filterPtr ?? 0), flatSets: flat, model: st.sidModel, fps: sid303Fps(),
  }) : null;
  for (const f of flat) installSid303(f.slot, { ...f.cfg, flat: false }, f.voice);
  let undo: (() => void) | undefined;
  try { undo = plan?.cells.length ? applyKnobBake(plan) : undefined; return await build(); } finally { undo?.(); for (const f of flat) installSid303(f.slot, f.cfg, f.voice); }
}

/** Write the knob bake (planKnobBake) into the song; returns the undo. Throws when the filter table has no room. */
function applyKnobBake(plan: KnobBakePlan): () => void {
  const s = useGTUltraStore.getState();
  const { left, right } = s.tableData.filter;
  // Pointers that stay: instrument filter programs and the A/B data of every pattern row the plan does not rewrite.
  const rewritten = new Set(plan.cells.map((c) => `${c.pattern}:${c.row}`));
  const keepPtrs = s.instrumentData.map((i) => i?.filterPtr ?? 0);
  for (const [p, { length, data }] of s.patternData) for (let r = 0; r < length; r++) {
    const cmd = data[r * 4 + 2];
    if ((cmd === SID303_ACCENT_COMMAND || cmd === SID303_KNOB_COMMAND) && !rewritten.has(`${p}:${r}`)) keepPtrs.push(data[r * 4 + 3]);
  }
  const placed = placeKnobPrograms(plan, left, right, keepPtrs);
  if (!placed) throw new Error(`The SID 303 knob commands (command B) need ${plan.programs.length} filter programs and the filter table has no room for them in the export. Use fewer different knob settings or free filter table rows, then export again.`);
  const writeTable = (rows: Array<[number, number, number]>) => writeTableRows(2, rows);
  const writeCells = writePatternCells;
  const before = placed.cells.map((c) => { const d = s.patternData.get(c.pattern)!.data; return { ...c, command: d[c.row * 4 + 2], data: d[c.row * 4 + 3] }; });
  const tableBefore = placed.rows.map(([row]) => [row, left[row], right[row]] as [number, number, number]);
  writeTable(placed.rows);
  writeCells(placed.cells);
  return () => { writeCells(before); writeTable(tableBefore); };
}

const TABLE_KEYS = ['wave', 'pulse', 'filter', 'speed'] as const;

/** Write table `table` rows [row, left, right] (0-based) to the engine and the store. */
function writeTableRows(table: 0 | 1 | 2 | 3, rows: Array<[number, number, number]>): void {
  const s = useGTUltraStore.getState();
  const l = s.tableData[TABLE_KEYS[table]].left.slice(), r = s.tableData[TABLE_KEYS[table]].right.slice();
  for (const [row, a, b] of rows) { l[row] = a; r[row] = b; s.engine?.setTableEntry(table, 0, row, a); s.engine?.setTableEntry(table, 1, row, b); }
  s.updateTableData(table, l, r);
}

/** Write command + data of pattern cells to the engine and the store. */
function writePatternCells(cells: KnobBakeCell[]): void {
  const st = useGTUltraStore.getState();
  const byPattern = new Map<number, KnobBakeCell[]>();
  for (const c of cells) byPattern.set(c.pattern, [...(byPattern.get(c.pattern) ?? []), c]);
  for (const [p, list] of byPattern) {
    const pat = st.patternData.get(p);
    if (!pat) continue;
    const data = pat.data.slice();
    for (const c of list) {
      data[c.row * 4 + 2] = c.command; data[c.row * 4 + 3] = c.data;
      st.engine?.setPatternCell(p, c.row, 2, c.command); st.engine?.setPatternCell(p, c.row, 3, c.data);
    }
    st.updatePatternData(p, pat.length, data);
  }
}

/** One GoatTracker instrument from a compiled voice (tables where free), named. */
function writeGTVoice(slot: number, v: Sid303Voice | SidDrumVoice, pulse: Sid303Rows | null, name: string, gatetimer = SID303_GATETIMER) {
  const program = (rows: Sid303Rows) => (ptr: number) => (rows.loop ? { left: rows.left, right: [...rows.right.slice(0, -1), ptr] } : rows);
  const a = createGoatTrackerAdapter(slot);
  a.writeInstrument({ ad: v.ad, sr: v.sr, firstwave: v.firstwave, gatetimer, vibdelay: 0 });
  a.writeProgram('wave', v.wave.left.length, program(v.wave));
  if (v.filter) a.writeProgram('filter', v.filter.left.length, program(v.filter));
  if (pulse) a.writeProgram('pulse', pulse.left.length, program(pulse));
  writeGTInstrumentName(slot, name);
  return a;
}

export interface SidDrumVoice { name: string; ad: number; sr: number; firstwave: number; wave: Sid303Rows; filter: Sid303Rows | null; pulse: Sid303Rows | null }

/** GoatTracker wave-table absolute note (right byte $80 + note, C-0 = 0). */
const absNote = (name: string) => {
  const m = /^([A-G])(#?)(\d)$/.exec(name)!;
  return 0x80 + 'C D EF G A B'.indexOf(m[1]) + (m[2] ? 1 : 0) + 12 * Number(m[3]);
};

/**
 * The SID drum kit: LMan's drum techniques (thoughts/shared/research/2026-12-14-lman-drums-technique.md) with our own
 * values; no table data is taken from his tunes. Every drum starts from the test bit (first wave $08) so each hit
 * is identical, and every delay and gate-off row keeps the pitch ($80; a $00 note byte jumps back to the played note). Pitch and decay targets come from the per-frame
 * measurement of his digi drums; the digis themselves cannot play here (GoatTracker writes the SID once per frame).
 */
function authoredSidDrumKit(): SidDrumVoice[] {
  const rows = (pairs: Array<[number, number]>): Sid303Rows => ({ left: pairs.map(p => p[0]), right: pairs.map(p => p[1]) });
  const KEEP = 0x80; // wave-table note byte: no pitch change
  return [
    // Kick: noise click, then a triangle drop B-2, G-2, D-2 to G-1 (his digi kicks: about 125 -> 50 Hz in 4-5 frames),
    // then the G-1 (49 Hz) body held at sustain E (decay 6: 0.167 hit, 0.146 body) for 12 frames from the hit, gate off,
    // release 8: the body stays above -20 dB of the hit for 300 ms and is down to -26 dB 420 ms after the hit, before the
    // next kick at the acid song's speed 6 (4 rows = 480 ms). Was decay 9 from the hit, sustain 0: the body started at
    // 0.10 and was below -6 dB after 40 ms, so the kick sounded high. Low pass, resonance 2,
    // voices 1+2, cutoff 48 falling 8 per frame to 8 (only when the song keeps the kit's filter rows).
    {
      name: 'SID Kick', ad: 0x06, sr: 0xe8, firstwave: 0x08,
      wave: rows([[0x81, absNote('G7')], [0x11, absNote('B2')], [0x11, absNote('G2')], [0x11, absNote('D2')], [0x11, absNote('G1')], [0x06, KEEP], [0x10, KEEP], [0xff, 0x00]]),
      filter: rows([[0x90, 0x23], [0x00, 48], [0x05, 0xf8], [0xff, 0x00]]), pulse: null,
    },
    // Hats: high noise, one short gate, unfiltered. Closed (release 2), Tick (release 0), Open (gate 3 frames, release 6).
    { name: 'SID Hat', ad: 0x00, sr: 0x82, firstwave: 0x08, wave: rows([[0x81, absNote('G#7')], [0x80, KEEP], [0xff, 0x00]]), filter: null, pulse: null },
    { name: 'SID Hat Tick', ad: 0x00, sr: 0x60, firstwave: 0x08, wave: rows([[0x81, absNote('A7')], [0x80, KEEP], [0xff, 0x00]]), filter: null, pulse: null },
    { name: 'SID Hat Soft', ad: 0x00, sr: 0xa6, firstwave: 0x08, wave: rows([[0x81, absNote('G7')], [0x01, KEEP], [0x80, KEEP], [0xff, 0x00]]), filter: null, pulse: null },
    // Snare: two instruments on two channels, same row. Tone: triangle G-5 then C-5 (his digi snare tail sits near
    // 530 Hz). Noise: one loud frame then a lower noise frame (digi: a 1-frame burst near 2 kHz zero-crossing rate).
    { name: 'SID Snare Tone', ad: 0x26, sr: 0x01, firstwave: 0x08, wave: rows([[0x11, absNote('G5')], [0x11, absNote('C5')], [0x11, absNote('C5')], [0x10, KEEP], [0xff, 0x00]]), filter: null, pulse: null },
    { name: 'SID Snare Noise', ad: 0x05, sr: 0x05, firstwave: 0x08, wave: rows([[0x81, absNote('D7')], [0x81, absNote('A6')], [0x80, KEEP], [0xff, 0x00]]), filter: null, pulse: null },
    // Clap: noise burst, test-bit gap, burst, then the release tail through a resonant high pass on voice 1 (put it on
    // channel 1). Decay 9, release 9: decay 3 / release 5 left a 2-frame click. After the tail the program takes voice 1 out of the filter so a later dry drum on channel 1 stays dry.
    {
      name: 'SID Clap', ad: 0x09, sr: 0x09, firstwave: 0x08,
      wave: rows([[0x81, absNote('A6')], [0x89, absNote('A6')], [0x81, absNote('F6')], [0x80, KEEP], [0xff, 0x00]]),
      filter: rows([[0xc0, 0xd1], [0x00, 20], [0x02, 0xfe], [0x0a, 0x00], [0xc0, 0x00], [0xff, 0x00]]), pulse: null,
    },
    // Cowbell: two instruments on two channels, same row; pulse then saw with a one-semitone toggle, PW $600, gate 2 frames.
    { name: 'SID Cowbell Low', ad: 0x23, sr: 0x00, firstwave: 0x08, wave: rows([[0x41, absNote('D5')], [0x21, absNote('C#5')], [0x20, KEEP], [0xff, 0x00]]), filter: null, pulse: rows([[0x86, 0x00], [0xff, 0x00]]) },
    { name: 'SID Cowbell High', ad: 0x23, sr: 0x00, firstwave: 0x08, wave: rows([[0x41, absNote('A5')], [0x21, absNote('G#5')], [0x20, KEEP], [0xff, 0x00]]), filter: null, pulse: rows([[0x86, 0x00], [0xff, 0x00]]) },
    // Toms: pulse click, then a triangle drop from a fifth above to the tom pitch, unfiltered.
    ...([['Low', 'A2', 'E3'], ['Mid', 'D3', 'A3'], ['High', 'G3', 'D4']] as const).map(([n, note, start]): SidDrumVoice => ({
      name: `SID Tom ${n}`, ad: 0x25, sr: 0x01, firstwave: 0x08,
      wave: rows([[0x41, absNote('D5')], [0x11, absNote(start)], [0x11, absNote(note)], [0x11, absNote(note)], [0x11, absNote(note)], [0x10, KEEP], [0xff, 0x00]]),
      filter: null, pulse: rows([[0x84, 0x00], [0xff, 0x00]]),
    })),
  ];
}

/**
 * A kit voice as played: release nibble 0 in the instrument, the release back in the wave table before the gate-off.
 * The instrument SR is written on the note-init frame, while the gate is off, so its release rate runs for that frame;
 * when the first wave row then opens the gate, the ADSR rate counter is past the attack-0 period and wraps (32768
 * cycles), and the hit sounded 0.7 to 1.7 frames late, a different amount per drum and per hit. Release 0 has the
 * attack-0 period, so the gate-on attacks at once: every drum sounds one frame after the note, on the 303's first
 * filter frame. The release comes back without changing the gate length where the kit allows it:
 * sustain 0 with decay = release keeps the gate on (the decay ends the drum the same way), a delay row gives up one
 * frame to the $F6 command, a repeated wave row becomes the $F6 command. Otherwise $F6 adds one gate frame (closed hat).
 */
function releaseInTable(v: SidDrumVoice): SidDrumVoice {
  const release = v.sr & 0x0f;
  if (!release) return v;
  const left = [...v.wave.left], right = [...v.wave.right];
  const off = left.findIndex(l => l >= 0x10 && l < 0xe0 && !(l & 1)); // first gate-off row
  const prev = off - 1;
  if ((v.sr & 0xf0) === 0 && (v.ad & 0x0f) === release) left[off] |= 1;
  else if (left[prev] >= 0x01 && left[prev] <= 0x0f) { left[prev]--; left.splice(off, 0, 0xf6); right.splice(off, 0, v.sr); }
  else if (prev > 0 && left[prev] === left[prev - 1] && right[prev] === right[prev - 1]) { left[prev] = 0xf6; right[prev] = v.sr; }
  else { left.splice(off, 0, 0xf6); right.splice(off, 0, v.sr); }
  return { ...v, sr: v.sr & 0xf0, wave: { left, right } };
}

/** Table rows of at most `max` frames each covering `frames` frames; only the last row carries `right`. */
function frameRows(frames: number, max: number, left: (n: number) => number, right: number, keep: number): Array<[number, number]> {
  const out: Array<[number, number]> = [];
  while (frames > 0) { const n = Math.min(max, frames); frames -= n; out.push([left(n), frames ? keep : right]); }
  return out;
}

/**
 * A wave program at `k` player calls per 50 Hz frame, with the same timing: every row (one frame each, a delay row
 * $0N holds N frames and applies its note on the next) now spans k calls. Delay rows hold the pitch ($80 note).
 */
export function scaleSidWaveRows(rows: Sid303Rows, k: number): Sid303Rows {
  if (k <= 1) return rows;
  const out: Array<[number, number]> = [];
  rows.left.forEach((l, i) => {
    const r = rows.right[i];
    if (l === 0xff) { out.push([l, r]); return; } // jump / end
    // A delay row applies its note on its last frame: hold l*k calls first, then the note row.
    if (l <= 0x0f) out.push(...frameRows(l * k + 1, 16, n => n - 1, r, 0x80));
    else out.push([l, r]);
    out.push(...frameRows(k - 1, 16, n => n - 1, 0x80, 0x80));
  });
  return { ...rows, left: out.map(p => p[0]), right: out.map(p => p[1]) };
}

/**
 * A pulse or filter program at `k` calls per frame: set rows stay, modulation rows ($01-$7F frames, signed speed)
 * run k times as many calls with the same change per 50 Hz frame.
 */
export function scaleSidModRows(rows: Sid303Rows, k: number): Sid303Rows {
  if (k <= 1) return rows;
  const out: Array<[number, number]> = [];
  rows.left.forEach((l, i) => {
    const r = rows.right[i];
    if (l === 0xff) { out.push([l, r]); return; }
    if (l < 0x01 || l > 0x7f) {
      out.push([l, r]);
      // A set row (with the cutoff row it absorbs) takes one frame: hold k-1 calls with a speed-0 step.
      if (!(l >= 0x80 && rows.left[i + 1] === 0x00)) out.push(...frameRows(k - 1, 0x7f, n => n, 0, 0));
      return;
    }
    // Each frame's step s becomes k calls summing to s, so the value at every 50 Hz frame edge is unchanged.
    const step = r < 0x80 ? r : r - 0x100, q = Math.trunc(step / k), extra = Math.abs(step - q * k);
    if (!extra) { out.push(...frameRows(l * k, 0x7f, n => n, q & 0xff, q & 0xff)); return; }
    for (let f = 0; f < l; f++) out.push([extra, (q + Math.sign(step)) & 0xff], [k - extra, q & 0xff]);
  });
  return { ...rows, left: out.map(p => p[0]), right: out.map(p => p[1]) };
}

/** The kit as played at a speed multiplier (0 = 25 Hz plays it as 1x): table steps keep their 50 Hz time. */
export function compileSidDrumKit(multiplier = 1): SidDrumVoice[] {
  const k = Math.max(1, multiplier);
  return authoredSidDrumKit().map(releaseInTable).map(v => ({
    ...v, wave: scaleSidWaveRows(v.wave, k),
    filter: v.filter && scaleSidModRows(v.filter, k), pulse: v.pulse && scaleSidModRows(v.pulse, k),
  }));
}

/** Instruments in the SID drum kit. */
export const SID_DRUM_KIT_SIZE = compileSidDrumKit().length;

/** Create the SID drum kit (kick, three hats, two-part snare, clap, two-part cowbell, three toms) in the first free run
 *  of SID_DRUM_KIT_SIZE instruments; never overwrites. Null when there is no free run. */
export function createSidDrumKit(): { slot: number } | null {
  const slot = findFreeSid303Slot(SID_DRUM_KIT_SIZE);
  if (!slot) return null;
  // Filter owner rule: the SID has one filter per chip and the SID 303 sweeps it on every note. A kit drum with its
  // own filter program (kick, clap) would take cutoff, resonance and routing away mid-sweep, so in a song with a
  // SID 303 the kit plays unfiltered (createSid303 does the same for a kit made first).
  // shortcut: one rule per song, also for a kit on another SID chip; scope by chip (sid303SetsOnChip) if a multi-SID song wants a filtered kick.
  const owned = songHasSid303();
  const { multiplier } = useGTUltraStore.getState();
  compileSidDrumKit(multiplier).forEach((v, i) => writeGTVoice(slot + i, owned ? { ...v, filter: null } : v, v.pulse, v.name, sidDrumGatetimer(multiplier)));
  return { slot };
}

export type Sid303KnobKey = typeof KNOB_KEYS[number] | 'accentVolume';
export const SID303_KNOB_KEYS: readonly Sid303KnobKey[] = [...KNOB_KEYS, 'accentVolume'];

/**
 * Set one SID 303 knob (0..1). The one write path for the panel knobs and MIDI (`sid303.<key>`
 * through parameterRouter): reinstalls the four instruments and saves the value in their names.
 * Cutoff and resonance also reach the sounding note on the next frame (gt_live_filter), and in record
 * mode while playing they are written into the pattern as GoatTracker C / B commands.
 * No-op when `firstSlot` is not a SID 303.
 */
export function setSid303Knob(firstSlot: number, key: Sid303KnobKey, value: number): void {
  const known = getSid303(firstSlot);
  if (!known) return;
  const v = Math.max(0, Math.min(1, value));
  installSid303(firstSlot, { ...known.cfg, [key]: v }, known.voice);
  if (key !== 'cutoff' && key !== 'resonance') return;
  const { engine, recordMode, playing } = useGTUltraStore.getState();
  engine?.liveFilter(
    firstSlot,
    key === 'cutoff' ? sid303BaseRegister(v) - sid303BaseRegister(known.cfg.cutoff) : 0,
    key === 'resonance' ? resonanceRegister(v) : -1,
    recordMode && playing,
  );
}

/**
 * Bring SID 303 sets saved by an older compiler up to the current patch (gatetimer other than 0x41, any first wave
 * other than the note's own wave, pre-LMan "303 " names), from the knob values in their names. A set that still
 * carries the old default knobs gets the current defaults (LMan's Acid); a tuned set keeps its knobs.
 * Also gives SID drum kit instruments saved before the hard restart (gatetimer 0x41) gatetimer 0x02.
 * Runs when a song loads. Returns the 303 first slots it reinstalled, then the kit slots it changed.
 */
export function upgradeSid303Instruments(): number[] {
  const data = useGTUltraStore.getState().instrumentData;
  const done: number[] = [];
  for (let s = 1; s + 3 <= 63; s++) {
    const known = getSid303(s);
    if (!known) continue;
    const { sidModel, multiplier } = useGTUltraStore.getState();
    const want = compileSid303(known.cfg, sidModel as SidChipModel, 1, sid303Fps()).voices;
    if (known.legacy || want.some((v, i) => data[s + i]?.gatetimer !== sid303Gatetimer(known.cfg, multiplier) || data[s + i]?.firstwave !== v.firstwave)) {
      const old = sid303Names({ ...OLD_DEFAULT_SID303, waveform: known.cfg.waveform }, known.voice);
      const untouched = data[s].name === old[0] && data[s + 1].name === old[1];
      installSid303(s, untouched ? { ...DEFAULT_SID303, waveform: known.cfg.waveform } : known.cfg, known.voice);
      done.push(s);
    }
    s += 3;
  }
  // Kit instruments saved before 62cdace857 carry gatetimer 0x41 (no hard restart), so their noise drums ring.
  // Only an exact kit instrument (name, envelope, first wave, every table row) gets the hard restart; a user
  // instrument that merely looks like one is left alone.
  // Kits of that age carry the authored rows; the compiled rows are matched too. Names are stored clipped to 15 characters.
  const kits = [authoredSidDrumKit(), compileSidDrumKit()].map(k => new Map(k.map(v => [v.name.slice(0, 15), v])));
  const rowsAt = tableRowsAt();
  for (let s = 1; s <= 63; s++) {
    const x = data[s];
    if (!x || x.gatetimer !== OLD_GATETIMER || x.vibdelay !== 0) continue;
    const same = (v: SidDrumVoice | undefined) => !!v && x.ad === v.ad && x.sr === v.sr && x.firstwave === v.firstwave
      && rowsAt('wave', x.wavePtr, v.wave) && rowsAt('pulse', x.pulsePtr, v.pulse) && rowsAt('filter', x.filterPtr, v.filter);
    if (!kits.some(kit => same(kit.get(x.name)))) continue;
    createGoatTrackerAdapter(s).writeInstrument({ gatetimer: SID_DRUM_GATETIMER });
    done.push(s);
  }
  return done;
}

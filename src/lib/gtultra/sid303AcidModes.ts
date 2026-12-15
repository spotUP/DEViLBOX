/**
 * SID 303 acid modes: squelch and scream shapes the plain 303 law (sid303.ts) cannot express.
 *
 * Measured on the 8580 through the reSID in GTUltra.wasm (thoughts/shared/research/2026-12-14-sid303-screams-results.md):
 *  - Low pass at resonance 15 never lifts a harmonic above the fundamental: the classic reSID 8580 filter has
 *    Q 0.7 .. 1.7, no self-oscillation and no overdrive. A scream cannot come from the resonance knob alone.
 *  - Band pass removes the fundamental (-15 dB) and leaves the cutoff harmonic on top: +5 dB over the fundamental
 *    with a sawtooth, +15 .. +25 dB with a narrow pulse. That moving peak is the SID scream. It costs 6 .. 12 dB of level.
 *  - Low pass + band pass keeps the bass and the level (+1 dB) and adds about 3 dB to the peak: the squelch setting.
 *  - The resonance peak sits in the scream range (1 .. 4 kHz) for cutoff registers 24 .. 96.
 *
 * So an acid mode is: which filter outputs are mixed (pass band), what feeds the filter (pulse width, sawtooth and
 * pulse together), which way the cutoff moves (fall, rise, rise then fall), and a resonance that follows the
 * envelope (4 bit register: full at the peak, lower in the tail).
 * It is a post-pass on the compiled patch, so it also shapes a Devil Fish patch.
 */
import { cutoffRows, resonanceRegister, sid303DecayMs, type Sid303Config, type Sid303Patch, type Sid303Rows } from './sid303';

export type AcidPassBand = 'low' | 'lowBand' | 'band';
export const ACID_PASS_BANDS: readonly AcidPassBand[] = ['low', 'lowBand', 'band'];
/** $D418 filter type bits as the GoatTracker filter table writes them (left byte $80 + bits): low $10, band $20. */
export const ACID_PASS_BAND_BITS: Record<AcidPassBand, number> = { low: 0x10, lowBand: 0x30, band: 0x20 };
export type AcidEnvelope = 'fall' | 'rise' | 'riseFall' | 'wah';
export const ACID_ENVELOPES: readonly AcidEnvelope[] = ['fall', 'rise', 'riseFall', 'wah'];

export interface AcidConfig {
  passBand: AcidPassBand;
  /** fall = the 303 envelope. rise = the cutoff climbs to the peak and stays (scream). riseFall = climbs, then the 303 fall.
   *  wah = the cutoff swings base .. peak .. base in a loop for as long as the note sounds; Rise is the time of one half swing. */
  envelope: AcidEnvelope;
  /** Rise time 0..1, 20 ms .. 2 s (the Decay knob law). */
  rise: number;
  /** Pulse width 0..1: 3 % .. 50 % duty. Used by the square waveform and by sawPulse. */
  pulseWidth: number;
  /** Resonance 0..1 while the cutoff is in the lower half of the envelope. The Resonance knob rules the upper half. */
  tailResonance: number;
  /** Resonance register steps (0..1 = 0..15) added on accented notes, so an accent is more than a wider sweep. */
  accentResonance: number;
  /** Sawtooth and pulse on together (control $61): the 8580 ANDs them into a thinner, harder wave. */
  sawPulse: boolean;
  /** The rising envelope on accented notes only; normal notes keep the fall. */
  accentOnly: boolean;
}
export type AcidKnobKey = 'rise' | 'pulseWidth' | 'tailResonance' | 'accentResonance';
export const ACID_KNOB_KEYS: readonly AcidKnobKey[] = ['rise', 'pulseWidth', 'tailResonance', 'accentResonance'];
/** Changes nothing audible on a sawtooth patch: low pass, fall, tail resonance at full follows the knob's own maximum. */
export const DEFAULT_ACID: AcidConfig = { passBand: 'low', envelope: 'fall', rise: 0.3, pulseWidth: 1, tailResonance: 1, accentResonance: 0, sawPulse: false, accentOnly: false };

const clamp01 = (v: number) => Math.max(0, Math.min(1, v));
/** 12 bit pulse width register: $080 (3 %) .. $800 (50 %). Below 3 % the 8580 voice is nearly silent (measured -25 dB). */
export const acidPulseRegister = (pulseWidth: number) => Math.round(0x080 + clamp01(pulseWidth) * (0x800 - 0x080));

/** Per-frame cutoff values of a filter program (frame 0 = onset), skipping filter-type rows. */
export function filterProgramValues(rows: Sid303Rows): number[] {
  const out: number[] = [];
  let cutoff = 0;
  for (let i = 0; i < rows.left.length && rows.left[i] !== 0xff; i++) {
    const l = rows.left[i], r = rows.right[i];
    if (l >= 0x80) continue;
    if (l === 0) { cutoff = r; out.push(cutoff); continue; }
    for (let n = 0; n < l; n++) { cutoff = (cutoff + (r > 127 ? r - 256 : r)) & 0xff; out.push(cutoff); }
  }
  return out;
}

/** Whole-register steps from `from` to `to` in `frames` frames; the last frame lands on `to`. Whole steps keep the table short. */
function ramp(from: number, to: number, frames: number): number[] {
  const step = Math.trunc((to - from) / Math.max(1, frames));
  return Array.from({ length: frames }, (_, f) => (f === frames - 1 ? to : from + step * (f + 1)));
}

/**
 * Rising cutoff: a slow first half over the lowest quarter of the depth, then a fast second half to the peak.
 * The 8580 cutoff is linear in Hz per register, so a straight ramp sounds like it stalls at the top; this bend
 * keeps the pitch of the peak moving to the end.
 */
export function acidRiseCurve(base: number, peak: number, riseMs: number, fps: number): number[] {
  const frames = Math.max(2, Math.round((riseMs * fps) / 1000));
  const half = Math.floor(frames / 2), mid = Math.round(base + (peak - base) * 0.25);
  return [base, ...ramp(base, mid, half), ...ramp(mid, peak, frames - half)];
}

/**
 * Filter program with the resonance following the envelope: `peakRes` while the cutoff is in the upper half
 * of its range, `tailRes` below. A filter-type row and the cutoff-set row after it run in the same frame
 * (gplay.c), so a resonance step costs two rows and no time.
 */
export function acidFilterRows(values: number[], typeBits: number, peakRes: number, tailRes: number, voiceMask: number): Sid303Rows {
  const low = Math.min(...values), high = Math.max(...values);
  const resAt = (v: number) => (peakRes === tailRes || v * 2 >= low + high ? peakRes : tailRes);
  const left: number[] = [], right: number[] = [];
  let start = 0;
  for (let f = 1; f <= values.length; f++) {
    if (f < values.length && resAt(values[f]) === resAt(values[start])) continue;
    if (left.length) { left.pop(); right.pop(); } // the segment before ended with the jump row
    left.push(0x80 | typeBits); right.push((resAt(values[start]) << 4) | (voiceMask & 7));
    cutoffRows(values.slice(start, f), left, right);
    start = f;
  }
  return { left, right };
}

/** Apply the acid mode to a compiled patch: voices 0 and 2 are normal notes, 1 and 3 accents. */
export function applyAcid(patch: Sid303Patch, cfg: Sid303Config, acid: AcidConfig, fps: number): Sid303Patch {
  const voiceMask = patch.voices[0].filter.right[0] & 7;
  const res = resonanceRegister(cfg.resonance);
  const tail = Math.min(res, resonanceRegister(acid.tailResonance));
  const boost = Math.round(clamp01(acid.accentResonance) * 15);
  const riseMs = sid303DecayMs(acid.rise);
  const mixed = acid.sawPulse && cfg.waveform === 'saw';
  const program = (rows: Sid303Rows, accent: boolean): Sid303Rows => {
    const fall = filterProgramValues(rows);
    const peak = fall[0], base = fall[fall.length - 1];
    const rising = acid.envelope !== 'fall' && (accent || !acid.accentOnly) && peak > base;
    const peakRes = Math.min(15, res + (accent ? boost : 0));
    if (rising && acid.envelope === 'wah') {
      // One resonance for the whole loop keeps it a single segment, so the jump to the first row restarts the swing.
      const half = Math.max(1, Math.round((riseMs * fps) / 1000));
      const swing = [base, ...ramp(base, peak, half), ...ramp(peak, base, half).slice(0, -1)];
      return { ...acidFilterRows(swing, ACID_PASS_BAND_BITS[acid.passBand], peakRes, peakRes, voiceMask), loop: true };
    }
    const rise = rising ? acidRiseCurve(base, peak, riseMs, fps) : [];
    const values = !rising ? fall : acid.envelope === 'rise' ? rise : [...rise, ...fall.slice(1)];
    return acidFilterRows(values, ACID_PASS_BAND_BITS[acid.passBand], peakRes, Math.min(peakRes, tail + (accent ? boost : 0)), voiceMask);
  };
  // Wave table: left $10..$DF is a waveform row; keep its gate bit, switch sawtooth and pulse on together.
  const wave = (rows: Sid303Rows): Sid303Rows => (mixed ? { left: rows.left.map(l => (l >= 0x10 && l <= 0xdf ? 0x60 | (l & 0x0f) : l)), right: rows.right } : rows);
  const pw = acidPulseRegister(acid.pulseWidth);
  const voices = patch.voices.map((v, i) => ({ ...v, wave: wave(v.wave), filter: program(v.filter, i % 2 === 1) })) as Sid303Patch['voices'];
  return { ...patch, voices, pulse: patch.pulse || mixed ? { left: [0x80 | (pw >> 8), 0xff], right: [pw & 0xff, 0x00] } : null };
}

const hex2 = (v: number) => Math.round(clamp01(v) * 255).toString(16).toUpperCase().padStart(2, '0');
/** Acid mode as the name of the fourth instrument: "303S rrppttaaXY" (four knobs, X = pass band + 3 * envelope as one hex digit, Y = sawPulse + 2 * accentOnly). */
export const acidName = (a: AcidConfig) =>
  `303S ${ACID_KNOB_KEYS.map(k => hex2(a[k])).join('')}${(ACID_PASS_BANDS.indexOf(a.passBand) + 3 * ACID_ENVELOPES.indexOf(a.envelope)).toString(16).toUpperCase()}${(a.sawPulse ? 1 : 0) + (a.accentOnly ? 2 : 0)}`;
export function parseAcidName(name: string | undefined): AcidConfig | undefined {
  const m = /^303S ([0-9A-F]{8})([0-9AB])([0-3])$/.exec(name ?? '');
  if (!m) return undefined;
  const [rise, pulseWidth, tailResonance, accentResonance] = m[1].match(/../g)!.map(h => parseInt(h, 16) / 255);
  const x = parseInt(m[2], 16), y = Number(m[3]);
  return { rise, pulseWidth, tailResonance, accentResonance, passBand: ACID_PASS_BANDS[x % 3], envelope: ACID_ENVELOPES[Math.floor(x / 3)], sawPulse: (y & 1) === 1, accentOnly: (y & 2) === 2 };
}

export interface AcidMode { name: string; group: 'Sound' | 'Squelch' | 'Scream'; knobs: Partial<Omit<Sid303Config, 'acid' | 'devilFish'>>; acid: AcidConfig }
const reg = (r: number) => r / 255; // cutoff knob value of a cutoff register
const mode = (group: AcidMode['group'], name: string, knobs: AcidMode['knobs'], acid: Partial<AcidConfig>): AcidMode => ({ group, name, knobs, acid: { ...DEFAULT_ACID, ...acid } });
/**
 * Starting points, placed by measurement (results document), not matched to a hardware 303. Every value stays editable.
 * Depths are knob values: Envelope Modulation and Accent 1.0 = 128 cutoff registers.
 */
export const ACID_MODES: readonly AcidMode[] = [
  mode('Sound', 'Classic 303 Acid', { waveform: 'saw', cutoff: reg(6), resonance: 1, envMod: 0.2, decay: 0.39, accent: 0.125 }, {}),
  mode('Sound', 'Deep Bubble', { waveform: 'saw', cutoff: reg(2), resonance: 1, envMod: 0.1, decay: 0.3, accent: 0.1 }, { passBand: 'lowBand', tailResonance: 0.25 }),
  mode('Sound', 'Rubber Squelch', { waveform: 'square', cutoff: reg(4), resonance: 1, envMod: 0.3, decay: 0.25, accent: 0.2 }, { passBand: 'lowBand', pulseWidth: 0.45, accentResonance: 0.2 }),
  mode('Sound', 'Nasal Acid', { waveform: 'square', cutoff: reg(12), resonance: 1, envMod: 0.2, decay: 0.35, accent: 0.15 }, { passBand: 'band', pulseWidth: 0.2 }),
  mode('Sound', 'Resonant Acid', { waveform: 'saw', cutoff: reg(8), resonance: 1, envMod: 0.35, decay: 0.45, accent: 0.25 }, { passBand: 'lowBand', accentResonance: 0.2 }),
  mode('Sound', 'Screaming Acid', { waveform: 'saw', cutoff: reg(16), resonance: 1, envMod: 0.5, decay: 0.5, accent: 0.4 }, { passBand: 'lowBand', envelope: 'riseFall', rise: 0.4, sawPulse: true, pulseWidth: 0.45, accentOnly: true, tailResonance: 0.5 }),
  mode('Sound', 'Rave Acid', { waveform: 'square', cutoff: reg(20), resonance: 1, envMod: 0.45, decay: 0.3, accent: 0.35 }, { passBand: 'lowBand', pulseWidth: 0.45, envelope: 'riseFall', rise: 0.2, accentOnly: true }),
  mode('Sound', 'Hard Acid', { waveform: 'square', cutoff: reg(10), resonance: 1, envMod: 0.4, decay: 0.2, accent: 0.4, gateLength: 0.6 }, { passBand: 'lowBand', pulseWidth: 0.2, accentResonance: 0.3 }),
  mode('Sound', 'Industrial Acid', { waveform: 'saw', cutoff: reg(24), resonance: 1, envMod: 0.5, decay: 0.3, accent: 0.5 }, { passBand: 'band', sawPulse: true, pulseWidth: 0.45 }),
  mode('Sound', 'Experimental SID Acid', { waveform: 'square', cutoff: reg(8), resonance: 1, envMod: 0.6, decay: 0.6, accent: 0.4 }, { passBand: 'band', pulseWidth: 0.05, envelope: 'riseFall', rise: 0.5, tailResonance: 0.25 }),
  // Filter loop of LMan's Rivalry "Wahbass" (cutoff 4 .. 132 .. 4 in 8 frames); waveform and envelope stay the SID 303's.
  mode('Sound', 'Wah Bass', { waveform: 'saw', cutoff: reg(4), resonance: 1, envMod: 1, decay: 0.39, accent: 0.125 }, { envelope: 'wah', rise: 0.3 }),
  mode('Squelch', 'Deep Bubbling Squelch', { waveform: 'saw', cutoff: reg(1), resonance: 1, envMod: 0.08, decay: 0.3, accent: 0.08 }, { passBand: 'lowBand', tailResonance: 0.25 }),
  mode('Squelch', 'Sharp Rubbery Squelch', { waveform: 'square', cutoff: reg(4), resonance: 1, envMod: 0.35, decay: 0.2, accent: 0.2 }, { passBand: 'lowBand', pulseWidth: 0.45 }),
  mode('Squelch', 'Nasal Squelch', { waveform: 'square', cutoff: reg(10), resonance: 1, envMod: 0.15, decay: 0.3, accent: 0.15 }, { passBand: 'band', pulseWidth: 0.2 }),
  mode('Squelch', 'Metallic Squelch', { waveform: 'saw', cutoff: reg(16), resonance: 1, envMod: 0.3, decay: 0.25, accent: 0.3 }, { passBand: 'band', sawPulse: true, pulseWidth: 0.45 }),
  mode('Squelch', 'Aggressive Squelch', { waveform: 'square', cutoff: reg(8), resonance: 1, envMod: 0.5, decay: 0.25, accent: 0.5 }, { passBand: 'lowBand', pulseWidth: 0.2, accentResonance: 0.3 }),
  mode('Squelch', 'Short Chirp', { waveform: 'saw', cutoff: reg(6), resonance: 1, envMod: 0.5, decay: 0.08, accent: 0.3, gateLength: 0.4 }, { passBand: 'lowBand' }),
  mode('Scream', 'Classic Rising Scream', { waveform: 'saw', cutoff: reg(16), resonance: 1, envMod: 0.5, decay: 0.5, accent: 0.3 }, { passBand: 'lowBand', envelope: 'rise', rise: 0.5, sawPulse: true, pulseWidth: 0.45, tailResonance: 0.5 }),
  mode('Scream', 'Fast Rave Scream', { waveform: 'square', cutoff: reg(24), resonance: 1, envMod: 0.5, decay: 0.3, accent: 0.3 }, { passBand: 'band', pulseWidth: 0.2, envelope: 'rise', rise: 0.2 }),
  mode('Scream', 'Descending Scream', { waveform: 'square', cutoff: reg(16), resonance: 1, envMod: 0.6, decay: 0.75, accent: 0.3 }, { passBand: 'band', pulseWidth: 0.2 }),
  mode('Scream', 'Long Evolving Scream', { waveform: 'saw', cutoff: reg(12), resonance: 1, envMod: 0.6, decay: 0.85, accent: 0.3 }, { passBand: 'lowBand', envelope: 'riseFall', rise: 0.85, sawPulse: true, pulseWidth: 0.3, tailResonance: 0.25 }),
  mode('Scream', 'Accented Scream', { waveform: 'saw', cutoff: reg(8), resonance: 1, envMod: 0.25, decay: 0.39, accent: 0.6 }, { passBand: 'lowBand', envelope: 'riseFall', rise: 0.3, accentOnly: true, accentResonance: 0.3, tailResonance: 0.5 }),
];

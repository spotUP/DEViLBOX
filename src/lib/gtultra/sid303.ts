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
 *   - the gate stays up (AD $00 SR $E4) until GoatTracker's hard restart two frames before the
 *     next note, and the note starts from the test bit (first wave $09);
 *   - a slide is tone portamento (command 3) on the slid-to note: GoatTracker then skips the hard
 *     restart and does not restart the filter program, like the 303.
 * "Held" differs from the plain instrument only when Gate Length is below full: it has no
 * gate-off row, for the note before a slide.
 */
import { createGoatTrackerAdapter, writeGTInstrumentName } from './gtDesignerAdapter';
import { useGTUltraStore, isGTInstrumentEmpty } from '@/stores/useGTUltraStore';
import { applyDevilFish, devilFishName, parseDevilFishName, type DevilFishConfig } from './sid303DevilFish';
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
}

/**
 * Defaults compile to LMan's "Acid" / "Acid Accent" instruments byte for byte ($3LMan-SID-Chip-Club-Menu.sng):
 * base cutoff register 1, resonance 15, envelope depth 25 (peak 26), accent +16 (peak 42), 6 frames
 * of decay at 50 Hz (the tail falls to the base, LMan's stops on a 20 % shelf), slide speed $02A8 (his speed row 02 is $02AA), gate up until the hard restart.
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

export interface Sid303Rows { left: number[]; right: number[] }
export interface Sid303Voice { ad: number; sr: number; firstwave: number; wave: Sid303Rows; filter: Sid303Rows }
export interface Sid303Patch {
  /** normal, accent, normal held, accent held */
  voices: [Sid303Voice, Sid303Voice, Sid303Voice, Sid303Voice];
  pulse: Sid303Rows | null;
  /** 16-bit speed table value for tone portamento (frequency register units per frame) */
  slideSpeed: number;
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
 * Cutoff register per player frame, frame 0 = onset. The shape is LMan's Acid filter program
 * (26, 20, 14, 12, 10, 8, 6, then the base 1): a fast fall to 52 % of the depth over the first third
 * of the decay, then a slow fall. His tail stops at 20 % of the depth; ours falls all the way to the
 * base, because at wide depths that shelf keeps the filter open (owner: "make the filters go lower").
 * An accent (accentDepth given) adds its depth to the peak; the boost is gone at the knee
 * (his Acid Accent: 42, 28, 14, ...).
 * shortcut: the 52 % knee comes from one patch; re-measure if another LMan patch differs.
 */
export function sid303CutoffCurve(base: number, depth: number, decayMs: number, fps: number, accentDepth?: number): number[] {
  const frames = Math.max(1, Math.round((decayMs * fps) / 1000));
  const knee = Math.max(1, Math.round(frames / 3));
  const kneeValue = base + Math.round(depth * 0.52);
  const out: number[] = [];
  for (let f = 0; f <= frames; f++) {
    const v = f <= knee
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
function filterProgram(base: number, depth: number, decayMs: number, resonance: number, voiceMask: number, fps: number, accentDepth?: number): Sid303Rows {
  const left = [0x90], right = [(resonanceRegister(resonance) << 4) | (voiceMask & 7)];
  cutoffRows(sid303CutoffCurve(base, depth, decayMs, fps, accentDepth), left, right);
  return { left, right };
}

/** LMan's Acid and Acid Accent share one envelope, AD $00 SR $E4: instant attack, sustain 14. His accent is the filter peak only. */
export const SID303_ADSR = { normal: { ad: 0x00, sr: 0xe4 }, accent: { ad: 0x00, sr: 0xe4 } } as const;
/** First wave $09 (gate + test bit) on the note-init frame, as LMan's Acid: the oscillator restarts at phase 0 on every note. */
export const SID303_FIRSTWAVE = 0x09;

export function compileSid303(cfg: Sid303Config, model: SidChipModel, voiceMask = 1, fps = 50): Sid303Patch {
  void model; // the LMan law is in register units, measured on the 8580; the 6581 plays the same registers
  const square = cfg.waveform === 'square';
  const wave = square ? 0x41 : 0x21;
  const firstwave = SID303_FIRSTWAVE;
  const base = sid303BaseRegister(cfg.cutoff);
  const decayMs = sid303DecayMs(cfg.decay);
  const normalDepth = sid303DepthRegisters(cfg.envMod);
  const normalFilter = filterProgram(base, normalDepth, decayMs, cfg.resonance, voiceMask, fps);
  const accentFilter = filterProgram(base, normalDepth, decayMs, cfg.resonance, voiceMask, fps, sid303DepthRegisters(cfg.accent));
  // Gate Length full (LMan): no gate-off row, the hard restart ends the note. Below full: wave-table delay before a gate-off row.
  const gateFrames = Math.max(1, Math.min(15, Math.round(1 + cfg.gateLength * 14)));
  // Measured by trace (sid303Lman.test.ts): a delay row of N keeps the gate open N + 2 frames.
  const hold = gateFrames > 2 ? [gateFrames - 2] : gateFrames === 2 ? [wave] : [];
  const heldRows: Sid303Rows = { left: [wave, 0xff], right: [0x80, 0x00] };
  const gated: Sid303Rows = cfg.gateLength >= 1 ? heldRows : { left: [wave, ...hold, wave & 0xfe, 0xff], right: [0x80, ...hold.map(() => 0x80), 0x80, 0x00] };
  const voice = (accent: boolean, held: boolean): Sid303Voice => ({
    ...(accent ? SID303_ADSR.accent : SID303_ADSR.normal), firstwave,
    wave: held ? heldRows : gated,
    filter: accent ? accentFilter : normalFilter,
  });
  // shortcut: one constant-rate speed, sized so an octave from C-2 takes the slide time (LMan does
  // the same: speed $02AA for every interval); the 303 is constant-time. Upgrade to one speed entry
  // per interval if slides sound uneven.
  const slideFrames = Math.max(1, ((2 + 160 * cfg.slideTime) / 1000) * fps);
  const octave = (noteHz(36) - noteHz(24)) * 16777216 / PAL_CLOCK;
  const patch: Sid303Patch = {
    voices: [voice(false, false), voice(true, false), voice(false, true), voice(true, true)],
    pulse: square ? { left: [0x88, 0xff], right: [0x00, 0x00] } : null,
    slideSpeed: Math.min(0x7fff, Math.round(octave / slideFrames)),
  };
  const shaped = cfg.devilFish ? applyDevilFish(patch, cfg, cfg.devilFish, fps) : patch;
  return cfg.acid ? applyAcid(shaped, cfg, cfg.acid, fps) : shaped;
}

/** Pattern cell for one 303 step: which of the four instruments, and the slide command. */
export function sid303Step(firstSlot: number, speedPtr: number, step: { accent?: boolean; slide?: boolean; nextSlides?: boolean }): { instrument: number; command: number; data: number } {
  return {
    instrument: firstSlot + (step.accent ? 1 : 0) + (step.nextSlides ? 2 : 0),
    command: step.slide ? 3 : 0,
    data: step.slide ? speedPtr : 0,
  };
}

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
  const wv = ((cfg.waveform === 'square' ? 4 : 0) | (voice & 3)).toString(16).toUpperCase();
  return [`303L ${k.slice(0, 4).join('')}`, `303M ${k.slice(4).join('')}${wv}`, cfg.devilFish ? devilFishName(cfg.devilFish) : '303L Slide', cfg.acid ? acidName(cfg.acid) : '303M Slide'];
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
  const a = /^303(L?) ([0-9A-F]{8})$/.exec(data[firstSlot]?.name ?? '');
  const b = /^303([AM]) ([0-9A-F]{6})([0-7])$/.exec(data[firstSlot + 1]?.name ?? '');
  const legacy = a?.[1] === '' && b?.[1] === 'A';
  if (!a || !b || (!legacy && !(a[1] === 'L' && b[1] === 'M'))) return undefined;
  const bytes = (a[2] + b[2]).match(/../g)!.map(h => parseInt(h, 16) / 255);
  const cfg: Sid303Config = { ...DEFAULT_SID303, devilFish: parseDevilFishName(data[firstSlot + 2]?.name), acid: parseAcidName(data[firstSlot + 3]?.name) };
  KNOB_KEYS.forEach((key, i) => { cfg[key] = bytes[i]; });
  const wv = parseInt(b[3], 16);
  cfg.waveform = wv & 4 ? 'square' : 'saw';
  return { cfg: legacy ? fromLegacyKnobs(cfg, sidModel as SidChipModel) : cfg, voice: Math.min(2, wv & 3), legacy };
}

/** Instruments and speed-table rows that pattern cells play (commands 1-4 take a speed-table pointer). */
function patternRefs(): { instruments: Set<number>; speedRows: Set<number> } {
  const instruments = new Set<number>(), speedRows = new Set<number>();
  for (const { length, data } of useGTUltraStore.getState().patternData.values()) {
    for (let r = 0; r < length && r * 4 + 3 < data.length; r++) {
      instruments.add(data[r * 4 + 1]);
      const cmd = data[r * 4 + 2];
      if (cmd >= 1 && cmd <= 4 && data[r * 4 + 3]) speedRows.add(data[r * 4 + 3]);
    }
  }
  return { instruments, speedRows };
}

/** First slot of `count` consecutive empty, unplayed GoatTracker instruments (1..63), or 0 when the song has no such run. */
export function findFreeSid303Slot(count = 4): number {
  const data = useGTUltraStore.getState().instrumentData;
  const played = patternRefs().instruments;
  const free = (i: number) => !!data[i] && isGTInstrumentEmpty(data[i]) && !played.has(i);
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
  return slot ? { slot, speedPtr: installSid303(slot, cfg, voice) } : null;
}

/** Instrument gatetimer $02, as LMan's Acid: hard restart (gate off, ADSR $0F00) two frames before the
 *  next note, so every note starts from the same envelope state. Needs tempo 3 or more. A note with
 *  tone portamento (command 3) gets no hard restart: the slide keeps the gate. */
export const SID303_GATETIMER = 0x02;
/** Gatetimer of 303 sets and drum kits saved before the hard restart (no gate-off, no hard restart). */
const OLD_GATETIMER = 0x41;
/** Drum kit gatetimer: hard restart (ADSR $0F00, gate off) two frames before every hit. Without it each hit starts
 *  from the envelope level and ADSR rate-counter phase the previous hit left, so the same drum sounds different. */
export const SID_DRUM_GATETIMER = 0x02;

/**
 * Write the patch into GoatTracker instrument slots firstSlot..firstSlot+3, which must be empty
 * or already this SID 303 (createSid303 finds them). Table rows go only where no other instrument
 * or loose data sits. Returns the speed pointer for slides (0 = tables full).
 */
export function installSid303(firstSlot: number, cfg: Sid303Config, voice = 0): number {
  const voiceMask = 1 << voice;
  const names = sid303Names(cfg, voice);
  const model = useGTUltraStore.getState().sidModel as SidChipModel;
  const patch = compileSid303(cfg, model, voiceMask);
  let speedPtr = useGTUltraStore.getState().instrumentData[firstSlot]?.speedPtr ?? 0;
  patch.voices.forEach((v, i) => {
    const a = writeGTVoice(firstSlot + i, v, patch.pulse, names[i]);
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
  return speedPtr;
}

/** One GoatTracker instrument from a compiled voice (tables where free), named. */
function writeGTVoice(slot: number, v: Sid303Voice | SidDrumVoice, pulse: Sid303Rows | null, name: string, gatetimer = SID303_GATETIMER) {
  const program = (rows: Sid303Rows) => () => rows;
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
 * LMan's SID drums (study section "Drums") at 50 Hz, one 200 Hz frame group per GoatTracker frame.
 * Kick: test-bit reset with the gate off on the init frame, noise click at A#7, pulse drop A-3 to
 * D#2, sawtooth tail at A-1, gate off at 80 ms; filter 32 resonance 0 on voices 1+2, then 16 with
 * resonance 8 falling to 2 (LMan routes $03: the kick on voice 2 shares the 303's filter on voice 1).
 * Hats: noise at F#7/A#7, unfiltered, one short gate; Tick starts from the test bit; Soft swells.
 */
export function compileSidDrumKit(): SidDrumVoice[] {
  const rows = (pairs: Array<[number, number]>): Sid303Rows => ({ left: pairs.map(p => p[0]), right: pairs.map(p => p[1]) });
  return [
    {
      name: 'SID Kick', ad: 0x1f, sr: 0xf0, firstwave: 0x08,
      wave: rows([[0x81, absNote('A#7')], [0x41, absNote('A3')], [0x41, absNote('D#2')], [0x21, absNote('A1')], [0x20, 0x80], [0xff, 0x00]]),
      filter: rows([[0x90, 0x03], [0x00, 32], [0x90, 0x83], [0x00, 16], [0x03, 0xfc], [0x01, 0xfe], [0xff, 0x00]]),
      pulse: rows([[0x88, 0x00], [0xff, 0x00]]),
    },
    { name: 'SID Hat', ad: 0xa1, sr: 0x10, firstwave: 0x80, wave: rows([[0x81, absNote('F#7')], [0x80, 0x80], [0xff, 0x00]]), filter: null, pulse: null },
    { name: 'SID Hat Tick', ad: 0x00, sr: 0x50, firstwave: 0x08, wave: rows([[0x81, absNote('A#7')], [0x80, 0x80], [0xff, 0x00]]), filter: null, pulse: null },
    { name: 'SID Hat Soft', ad: 0xd1, sr: 0x1f, firstwave: 0x80, wave: rows([[0x81, absNote('F#7')], [0x01, 0x80], [0x80, 0x80], [0xff, 0x00]]), filter: null, pulse: null },
    // 808_Love (study "808_Love drum instruments"): one 200 Hz table row per call, 4 calls per GoatTracker frame.
    // Snare = two instruments on two channels on the same row: triangle body F-4, E-4 -> F-3 (unfiltered), and noise at
    // $FD2E (A#7). LMan's gate 17 calls = 4 pregate + 13 sounding; GoatTracker's init frame is gate-off, so 3 sounding frames.
    { name: 'SID Snare Tone', ad: 0x33, sr: 0x18, firstwave: 0x08, wave: rows([[0x11, absNote('F4')], [0x11, absNote('F3')], [0x11, absNote('F3')], [0x10, 0x80], [0xff, 0x00]]), filter: null, pulse: null },
    { name: 'SID Snare Noise', ad: 0x32, sr: 0x35, firstwave: 0x08, wave: rows([[0x81, absNote('A#7')], [0x81, absNote('A#7')], [0x80, 0x80], [0xff, 0x00]]), filter: null, pulse: null },
    // Clap: test bit ($89) held, noise windows at calls 6-7 and 10-13 -> burst, test-bit gap, burst at 20 ms each; the
    // release (SR $46) carries the tail. Resonant high pass ($D418 $4F, $D417 $F1 on voice 1), cutoff $078 -> $06A
    // ($D416 15 -> 13). Routing is fixed to voice 1 as in 808_Love: put the clap on channel 1. After the release tail
    // (10 frames) the program takes voice 1 out of the filter, so a later unfiltered drum on channel 1 stays dry.
    {
      name: 'SID Clap', ad: 0x24, sr: 0x46, firstwave: 0x08,
      wave: rows([[0x81, absNote('G6')], [0x89, absNote('G#6')], [0x81, absNote('A#6')], [0x80, absNote('G#5')], [0xff, 0x00]]),
      filter: rows([[0xc0, 0xf1], [0x00, 15], [0x02, 0xff], [0x0a, 0x00], [0xc0, 0x00], [0xff, 0x00]]), pulse: null,
    },
    // Cowbell = two instruments on channels 2 and 3 on the same row: pulse/saw alternating with a pitch toggle
    // (V2 C#5/C-5 = $24DD/$22D1, V3 G#5/G-5 = $3744/$3428), PW $700, unfiltered, gate 40 ms, release 0. LMan
    // alternates every 5 ms call; here every 20 ms frame.
    { name: 'SID Cowbell Low', ad: 0x22, sr: 0x00, firstwave: 0x08, wave: rows([[0x41, absNote('C#5')], [0x21, absNote('C5')], [0x20, 0x80], [0xff, 0x00]]), filter: null, pulse: rows([[0x87, 0x00], [0xff, 0x00]]) },
    { name: 'SID Cowbell High', ad: 0x22, sr: 0x00, firstwave: 0x08, wave: rows([[0x41, absNote('G#5')], [0x21, absNote('G5')], [0x20, 0x80], [0xff, 0x00]]), filter: null, pulse: rows([[0x87, 0x00], [0xff, 0x00]]) },
    // Toms: 808_Love's click + sub voice (AD $13 SR $00, pulse click at $189C = F#4, then triangle, gate 24 calls) with
    // the 808_Love kick's triangle pitch drop (falls to the note in 7 calls) at tom pitches. Unfiltered, so they do
    // not take the shared filter from the 303.
    ...([['Low', 'G2', 'D3'], ['Mid', 'C3', 'G3'], ['High', 'F3', 'C4']] as const).map(([n, note, start]): SidDrumVoice => ({
      name: `SID Tom ${n}`, ad: 0x13, sr: 0x00, firstwave: 0x08,
      wave: rows([[0x41, absNote('F#4')], [0x11, absNote(start)], [0x11, absNote(note)], [0x11, absNote(note)], [0x11, absNote(note)], [0x10, 0x80], [0xff, 0x00]]),
      filter: null, pulse: rows([[0x88, 0x00], [0xff, 0x00]]),
    })),
  ];
}

/** Instruments in the SID drum kit. */
export const SID_DRUM_KIT_SIZE = compileSidDrumKit().length;

/** Create the SID drum kit (kick, three hats, two-part snare, clap, two-part cowbell, three toms) in the first free run
 *  of SID_DRUM_KIT_SIZE instruments; never overwrites. Null when there is no free run. */
export function createSidDrumKit(): { slot: number } | null {
  const slot = findFreeSid303Slot(SID_DRUM_KIT_SIZE);
  if (!slot) return null;
  compileSidDrumKit().forEach((v, i) => writeGTVoice(slot + i, v, v.pulse, v.name, SID_DRUM_GATETIMER));
  return { slot };
}

export type Sid303KnobKey = typeof KNOB_KEYS[number];
export const SID303_KNOB_KEYS: readonly Sid303KnobKey[] = KNOB_KEYS;

/**
 * Set one SID 303 knob (0..1). The one write path for the panel knobs and MIDI (`sid303.<key>`
 * through parameterRouter): reinstalls the four instruments and saves the value in their names.
 * No-op when `firstSlot` is not a SID 303.
 * Cutoff and resonance also reach the sounding note on the next frame (gt_live_filter), and in record
 * mode while playing they are written into the pattern as GoatTracker C / B commands.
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
 * Bring SID 303 sets saved by an older compiler up to the current patch (gatetimer 0x40 / 0x41, first wave
 * without the test bit, pre-LMan "303 " names), from the knob values in their names. A set that still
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
    const want = compileSid303(known.cfg, useGTUltraStore.getState().sidModel as SidChipModel).voices;
    if (known.legacy || want.some((v, i) => data[s + i]?.gatetimer !== SID303_GATETIMER || data[s + i]?.firstwave !== v.firstwave)) {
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
  const kit = new Map(compileSidDrumKit().map(v => [v.name.slice(0, 15), v])); // names are stored clipped to 15 characters
  const tables = useGTUltraStore.getState().tableData;
  const rowsAt = (kind: 'wave' | 'pulse' | 'filter', ptr: number, want: Sid303Rows | null) => {
    if (!want) return ptr === 0;
    const t = tables[kind];
    return ptr > 0 && !!t && want.left.every((l, i) => t.left[ptr - 1 + i] === l && t.right[ptr - 1 + i] === want.right[i]);
  };
  for (let s = 1; s <= 63; s++) {
    const x = data[s];
    const v = x && kit.get(x.name);
    if (!v || x.gatetimer !== OLD_GATETIMER || x.vibdelay !== 0 || x.ad !== v.ad || x.sr !== v.sr || x.firstwave !== v.firstwave) continue;
    if (!rowsAt('wave', x.wavePtr, v.wave) || !rowsAt('pulse', x.pulsePtr, v.pulse) || !rowsAt('filter', x.filterPtr, v.filter)) continue;
    createGoatTrackerAdapter(s).writeInstrument({ gatetimer: SID_DRUM_GATETIMER });
    done.push(s);
  }
  return done;
}
